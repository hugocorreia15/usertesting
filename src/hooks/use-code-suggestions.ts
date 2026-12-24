import { useCallback, useEffect, useRef, useState } from "react";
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
}

/** Everything a run has done, by answer id. Lives in the page and nowhere else. */
interface Progress {
  proposals: Record<string, Proposal[]>;
  read: string[];
  tooLong: number;
  unreadable: number;
}

const NOTHING: Progress = { proposals: {}, read: [], tooLong: 0, unreadable: 0 };

export function useCodeSuggestions({
  sessionId,
  answers,
  codes,
  appliedTo,
}: {
  sessionId: string;
  answers: OpenAnswer[];
  codes: SuggestableCode[];
  /** The codes an answer has now. */
  appliedTo: (answerId: string) => ReadonlySet<string>;
}) {
  const [settings, setSettings] = useState(loadSettings);
  const [models, setModels] = useState<string[]>([]);
  const [running, setRunning] = useState(false);
  /** Ollama has replied in this run. Until then the browser may be asking for permission. */
  const [connected, setConnected] = useState(false);
  const [failure, setFailure] = useState<LocalFailure | "consent" | null>(null);
  const [progress, setProgress] = useState<Progress>(NOTHING);
  const stopper = useRef<AbortController | null>(null);

  // Leaving the page stops the model too.
  useEffect(() => () => stopper.current?.abort(), []);

  const unread = answers.filter((a) => !progress.read.includes(a.id));

  const start = async () => {
    if (stopper.current && !stopper.current.signal.aborted) return;
    const controller = new AbortController();
    stopper.current = controller;
    const { signal } = controller;
    // Everything was read: start over. Otherwise go on where it stopped.
    const again = unread.length === 0;
    const queue = again ? answers : unread;
    if (again) setProgress(NOTHING);
    setFailure(null);
    setConnected(false);
    setRunning(true);
    try {
      // Asked again here: the study may have changed since the page was opened.
      const agreed = await participantAgreed(sessionId).catch(() => false);
      if (signal.aborted) return;
      if (!agreed) return setFailure("consent");
      const local = localModels(await callOllama(settings.port, "/api/tags", signal));
      setModels(local);
      const model = pickModel(local, settings.model);
      if (!model) throw new LocalModelError("no-model");
      setConnected(true);

      for (const answer of queue) {
        const mark = (change: (p: Progress) => Partial<Progress>) =>
          setProgress((p) => ({ ...p, ...change(p), read: [...p.read, answer.id] }));
        if (answer.answer.length > MAX_ANSWER_CHARS) {
          mark((p) => ({ tooLong: p.tooLong + 1 }));
          continue;
        }
        const reply = await callOllama(settings.port, "/api/chat", signal, suggestionRequest(model, codes, answer));
        if (signal.aborted) return;
        if (cameFromElsewhere(reply)) throw new LocalModelError("no-model");
        const content = (reply as { message?: { content?: unknown } } | null)?.message?.content;
        const ids = readSuggestion(content, codes, appliedTo(answer.id));
        mark((p) =>
          ids
            ? { proposals: { ...p.proposals, [answer.id]: ids.map((codeId) => ({ codeId, model })) } }
            : { unreadable: p.unreadable + 1 },
        );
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

  const drop = useCallback(
    (answerId: string, codeId: string) =>
      setProgress((p) => ({
        ...p,
        proposals: {
          ...p.proposals,
          [answerId]: (p.proposals[answerId] ?? []).filter((s) => s.codeId !== codeId),
        },
      })),
    [],
  );

  const changeSettings = (next: LocalModelSettings) => {
    setSettings(next);
    saveSettings(next);
  };

  /** The proposals still to be decided: a code applied meanwhile is not one. */
  const proposalsFor = (answerId: string): Proposal[] => {
    const applied = appliedTo(answerId);
    const known = new Set(codes.map((c) => c.id));
    return (progress.proposals[answerId] ?? []).filter((p) => known.has(p.codeId) && !applied.has(p.codeId));
  };

  return {
    start,
    stop,
    running,
    connected,
    failure,
    total: answers.length,
    done: answers.length - unread.length,
    tooLong: progress.tooLong,
    unreadable: progress.unreadable,
    pending: answers.reduce((n, a) => n + proposalsFor(a.id).length, 0),
    proposalsFor,
    drop,
    settings,
    changeSettings,
    models,
    model: pickModel(models, settings.model),
  };
}

export type CodeSuggestions = ReturnType<typeof useCodeSuggestions>;
