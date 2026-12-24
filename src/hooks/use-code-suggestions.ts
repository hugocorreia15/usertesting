import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import {
  cameFromElsewhere,
  localModels,
  MAX_ANSWER_CHARS,
  readSuggestion,
  suggestionRequest,
  type OpenAnswer,
  type SuggestableCode,
} from "@/lib/code-suggestions";
import {
  callOllama,
  loadSettings,
  LocalModelError,
  pickModel,
  saveSettings,
  type LocalFailure,
  type LocalModelSettings,
} from "@/lib/local-model";

/** The rule of the session summary, asked of the database (059, 066). */
async function participantAgreed(sessionId: string): Promise<boolean> {
  const { data, error } = await supabase.rpc("session_participant_text_allowed", { sid: sessionId });
  if (error) throw error;
  return data === true;
}

export interface SuggestionGate {
  loading: boolean;
  /** Why the button cannot be pressed, or null when it can. */
  blocked: "no-codes" | "unknown" | "no-consent" | "none-by-hand" | null;
}

/** Whether codes may be suggested for this session, and if not, why. */
export function useSuggestionGate(
  sessionId: string,
  templateId: string,
  hasCodes: boolean,
  hasOpenAnswers: boolean,
): SuggestionGate {
  const enabled = hasCodes && hasOpenAnswers;
  const agreed = useQuery({
    queryKey: ["participant-text-allowed", sessionId],
    enabled,
    queryFn: () => participantAgreed(sessionId),
  });
  // Under the matrix's key, so that coding an answer or removing a code asks again.
  const byHand = useQuery({
    queryKey: ["templates", templateId, "coded-by-hand"],
    enabled,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("answer_codes")
        .select("id, template_codes!inner(template_id)")
        .eq("template_codes.template_id", templateId)
        .is("suggested_by", null)
        .limit(1);
      if (error) throw error;
      return (data ?? []).length > 0;
    },
  });
  if (!hasCodes) return { loading: false, blocked: "no-codes" };
  if (agreed.isError || byHand.isError) return { loading: false, blocked: "unknown" };
  if (agreed.data === undefined || byHand.data === undefined) return { loading: enabled, blocked: null };
  return {
    loading: false,
    blocked: !agreed.data ? "no-consent" : !byHand.data ? "none-by-hand" : null,
  };
}

export interface Proposal {
  codeId: string;
  /** The model that made it, kept with the code if a person accepts it. */
  model: string;
  /** The code as the model read it. */
  meaning: string;
}

/** What a run made of one answer. */
interface Entry {
  /** The question and answer as the model read them: an edited answer is a new one. */
  text: string;
  outcome: "read" | "unreadable" | "too-long";
  proposals: Proposal[];
  /** Codes a person decided on, by either button. They are not proposed again. */
  decided: string[];
  /** Waiting to be read again. Its proposals stay until then. */
  stale: boolean;
}

const textOf = (a: OpenAnswer) => JSON.stringify([a.question, a.answer]);
const meaningOf = (c: SuggestableCode) => JSON.stringify([c.code, c.description]);
const NONE: ReadonlySet<string> = new Set();

/** The codes each answer has, by answer id. */
export type AppliedCodes = ReadonlyMap<string, ReadonlySet<string>>;

/**
 * Asks the model about each answer, one at a time, and keeps what it proposes.
 * All of it lives in the page and nowhere else.
 */
export function useCodeSuggestions({
  sessionId,
  answers,
  codes,
  applied,
}: {
  sessionId: string;
  answers: OpenAnswer[];
  /** Undefined until they are known, as for `applied`. */
  codes: SuggestableCode[] | undefined;
  applied: AppliedCodes | undefined;
}) {
  const [settings, setSettings] = useState(loadSettings);
  const [models, setModels] = useState<string[]>([]);
  const [running, setRunning] = useState(false);
  /** Ollama has replied in this run. Until then the browser may be asking for permission. */
  const [connected, setConnected] = useState(false);
  const [failure, setFailure] = useState<LocalFailure | "consent" | null>(null);
  const [entries, setEntries] = useState<Record<string, Entry>>({});
  const stopper = useRef<AbortController | null>(null);
  // A run outlives the render that started it, and codes are applied meanwhile.
  const appliedNow = useRef(applied);

  useEffect(() => {
    appliedNow.current = applied;
    // A code that is on the answer, however it got there, is decided. Were its
    // proposal only hidden, it would come back when the code is removed, and
    // mark as suggested a code that is then applied by hand.
    if (!applied) return;
    setEntries((all) => {
      let next = all;
      for (const [id, entry] of Object.entries(all)) {
        const has = applied.get(id) ?? NONE;
        const now = entry.proposals.filter((p) => has.has(p.codeId)).map((p) => p.codeId);
        if (now.length > 0) next = { ...next, [id]: decide(entry, now) };
      }
      return next;
    });
  }, [applied, entries]);

  // Leaving the page stops the model too.
  useEffect(() => () => stopper.current?.abort(), []);

  /** What is known of an answer, as long as it still says what the model read. */
  const entryOf = (a: OpenAnswer): Entry | undefined => {
    const entry = entries[a.id];
    return entry?.text === textOf(a) ? entry : undefined;
  };
  const unread = answers.filter((a) => entryOf(a)?.stale !== false);

  const start = async () => {
    if (!codes || !applied) return;
    if (stopper.current && !stopper.current.signal.aborted) return;
    const controller = new AbortController();
    stopper.current = controller;
    const { signal } = controller;
    // Everything was read: read it all again. Otherwise go on where it stopped.
    const again = unread.length === 0;
    const queue = again ? answers : unread;
    setFailure(null);
    setConnected(false);
    setRunning(true);
    try {
      const agreed = async () => {
        const yes = await participantAgreed(sessionId).catch(() => false);
        if (!yes && !signal.aborted) setFailure("consent");
        return yes && !signal.aborted;
      };
      if (!(await agreed())) return;
      const local = localModels(await callOllama(settings.port, "/api/tags", signal));
      setModels(local);
      const model = pickModel(local, settings.model);
      if (!model) throw new LocalModelError("no-model");
      setConnected(true);
      if (again)
        setEntries((all) =>
          Object.fromEntries(Object.entries(all).map(([id, e]) => [id, { ...e, stale: true }])),
        );

      for (const [i, answer] of queue.entries()) {
        const keep = (outcome: Entry["outcome"], codeIds: string[]) =>
          setEntries((all) => {
            const text = textOf(answer);
            const before = all[answer.id]?.text === text ? all[answer.id] : undefined;
            const decided = before?.decided ?? [];
            const proposals = codeIds
              .filter((id) => !decided.includes(id))
              .map((codeId) => ({ codeId, model, meaning: meaningOf(codes.find((c) => c.id === codeId)!) }));
            return { ...all, [answer.id]: { text, outcome, proposals, decided, stale: false } };
          });
        if (answer.question.length + answer.answer.length > MAX_ANSWER_CHARS) {
          keep("too-long", []);
          continue;
        }
        // Asked before every answer: the study can take it back during a long run.
        if (i > 0 && !(await agreed())) return;
        const reply = await callOllama(settings.port, "/api/chat", signal, suggestionRequest(model, codes, answer));
        if (signal.aborted) return;
        if (cameFromElsewhere(reply)) throw new LocalModelError("elsewhere");
        const content = (reply as { message?: { content?: unknown } } | null)?.message?.content;
        const ids = readSuggestion(content, codes, appliedNow.current?.get(answer.id) ?? NONE);
        keep(ids ? "read" : "unreadable", ids ?? []);
      }
    } catch (e) {
      if (!signal.aborted) setFailure(e instanceof LocalModelError ? e.kind : "failed");
    } finally {
      if (stopper.current === controller) {
        stopper.current = null;
        setRunning(false);
      }
    }
  };

  const stop = () => stopper.current?.abort();

  const drop = (answerId: string, codeId: string) =>
    setEntries((all) => (all[answerId] ? { ...all, [answerId]: decide(all[answerId], [codeId]) } : all));

  const changeSettings = (next: LocalModelSettings) => {
    setSettings(next);
    saveSettings(next);
  };

  /** The proposals of an answer still to be decided, for a code that still means the same. */
  const proposalsFor = (answerId: string): Proposal[] => {
    const answer = answers.find((a) => a.id === answerId);
    const entry = answer && entryOf(answer);
    if (!entry || !codes || !applied) return [];
    const has = applied.get(answerId) ?? NONE;
    return entry.proposals.filter(
      (p) => !has.has(p.codeId) && codes.some((c) => c.id === p.codeId && meaningOf(c) === p.meaning),
    );
  };

  const count = (outcome: Entry["outcome"]) => answers.filter((a) => entryOf(a)?.outcome === outcome).length;

  return {
    start,
    stop,
    ready: codes !== undefined && applied !== undefined,
    running,
    connected,
    failure,
    total: answers.length,
    done: answers.length - unread.length,
    tooLong: count("too-long"),
    unreadable: count("unreadable"),
    pending: answers.reduce((n, a) => n + proposalsFor(a.id).length, 0),
    proposalsFor,
    drop,
    settings,
    changeSettings,
    models,
    model: pickModel(models, settings.model),
  };
}

function decide(entry: Entry, codeIds: string[]): Entry {
  return {
    ...entry,
    proposals: entry.proposals.filter((p) => !codeIds.includes(p.codeId)),
    decided: [...new Set([...entry.decided, ...codeIds])],
  };
}

export type CodeSuggestions = ReturnType<typeof useCodeSuggestions>;
