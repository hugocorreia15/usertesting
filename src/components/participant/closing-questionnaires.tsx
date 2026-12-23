// What the participant answers after the tasks: each step at its title, locked
// while its answers are on their way, and the questionnaires after SUS in turn.

import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { InstrumentForm } from "@/components/live/instrument-form";
import type { useSubmitInstrumentAnswers } from "@/hooks/use-participant-sessions";
import type { InstrumentAnswerRow, InstrumentDef } from "@/lib/instruments";
import { nextDef, submitFailure } from "@/lib/questionnaires";
import { useLang } from "@/lib/i18n";
import { toast } from "sonner";

/** The longest a removed questionnaire waits for the definitions to be read. */
const RELOAD_LIMIT_MS = 8000;

/**
 * A screen after the tasks. When it replaces another, the page goes to its title
 * and a screen reader starts there. The first one the page shows is left alone.
 */
export function ClosingStep({
  id,
  lastScreen,
  children,
}: {
  /** Another id is another screen, also in the same place. */
  id: string;
  lastScreen: RefObject<string | null>;
  children: ReactNode;
}) {
  const step = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = lastScreen.current;
    lastScreen.current = id;
    if (!before || before === id) return;
    const title = step.current?.querySelector("h2");
    if (!title) return;
    title.tabIndex = -1;
    title.focus({ preventScroll: true });
    title.scrollIntoView({ block: "start" });
  }, [id, lastScreen]);

  // The margin keeps the title clear of a message at the top and of the button
  // fixed to the corner.
  return (
    <div ref={step} className="[&_h2]:scroll-mt-28 [&_h2]:outline-hidden">
      {children}
    </div>
  );
}

/**
 * A questionnaire whose answers may be on their way. One changed meanwhile would
 * show on the screen and not be saved, so the form is locked.
 */
export function LockedWhile({
  sending,
  waiting,
  children,
}: {
  sending: boolean;
  /** Held back by the connection, or on its way for long. */
  waiting: boolean;
  children: ReactNode;
}) {
  const { dict } = useLang();
  const form = useRef<HTMLFieldSetElement>(null);
  const notice = useRef<HTMLParagraphElement>(null);
  // It comes in under the button that was just pressed, often below the screen.
  useEffect(() => {
    if (waiting) notice.current?.scrollIntoView({ block: "nearest" });
  }, [waiting]);
  // The browser takes the focus from Submit when the form is locked. If the same
  // form is open again after that, Submit, its last button, gets it back.
  const wasSending = useRef(false);
  useEffect(() => {
    if (wasSending.current && !sending && document.activeElement === document.body) {
      const buttons = form.current?.querySelectorAll("button");
      buttons?.[buttons.length - 1]?.focus({ preventScroll: true });
    }
    wasSending.current = sending;
  }, [sending]);

  return (
    <fieldset ref={form} disabled={sending} className="min-w-0">
      {children}
      <div role="status">
        {waiting && (
          <p
            ref={notice}
            className="mx-auto mt-3 max-w-2xl scroll-mb-[calc(0.75rem+var(--cookie-banner-h,0px))] rounded-md border border-amber-500/50 bg-amber-50 px-3 py-2 text-sm text-amber-950 dark:bg-amber-950 dark:text-amber-50"
          >
            {dict.live.stepsUnsent}
          </p>
        )}
      </div>
    </fieldset>
  );
}

/** A form starts empty when this changes, so no tap is sent under other wording. */
export const formKey = (def: InstrumentDef) => `${def.key}:${def.revision ?? 0}`;

export function ClosingQuestionnaires({
  sessionId,
  defs,
  rows,
  submitted,
  save,
  waiting,
  sending,
  onSending,
  lastScreen,
  onDone,
  onRemoved,
  refresh,
  reloadDefinitions,
}: {
  sessionId: string;
  defs: InstrumentDef[];
  rows: InstrumentAnswerRow[];
  submitted: ReadonlySet<string>;
  save: ReturnType<typeof useSubmitInstrumentAnswers>["mutateAsync"];
  waiting: boolean;
  /** The questionnaire whose answers are on their way. It stays on the screen. */
  sending: InstrumentDef | null;
  onSending: (def: InstrumentDef | null) => void;
  lastScreen: RefObject<string | null>;
  /** The server has the answers. */
  onDone: (def: InstrumentDef) => void;
  /** The server no longer has the questionnaire. */
  onRemoved: (def: InstrumentDef) => void;
  refresh: () => Promise<void>;
  reloadDefinitions: () => Promise<void>;
}) {
  const { dict } = useLang();
  /** The last form somebody answered something in. */
  const [touched, setTouched] = useState<{ key: string; form: string } | null>(null);

  // The definitions can be read again at any moment. One that is being answered
  // stays ahead of others, itself or as the version that replaced it.
  const isTouched = (def: InstrumentDef) =>
    !!touched && (def.key === touched.key || !!def.earlierKeys?.includes(touched.key));
  const def =
    sending ??
    nextDef(defs.filter(isTouched), rows, submitted) ??
    nextDef(defs, rows, submitted);

  // One at a time: a repeat takes the place of the one before.
  const tellChanged = () =>
    toast.error(dict.instruments.changedAnswerAgain, { id: "questionnaire-changed" });

  // Their answers have just gone from the screen, whatever read brought this.
  const emptied = def && isTouched(def) && formKey(def) !== touched?.form ? formKey(def) : null;
  useEffect(() => {
    if (emptied) tellChanged();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [emptied]);

  if (!def) return null;

  const submit = async (answers: { item_number: number; score: number }[]) => {
    onSending(def);
    try {
      await save({
        session_id: sessionId,
        instrument: def.key,
        revision: def.revision,
        answers,
      });
      onDone(def);
    } catch (e) {
      switch (submitFailure(e)) {
        case "already-answered":
          onDone(def);
          // A completed session is no longer polled, so this tab would keep an
          // old picture of what is answered.
          refresh().catch(() => {});
          break;
        case "changed":
          void reloadDefinitions();
          tellChanged();
          break;
        case "gone":
          // What comes next is only known after that read. It holds nobody if
          // it fails or takes too long.
          await Promise.race([
            reloadDefinitions(),
            new Promise((resolve) => setTimeout(resolve, RELOAD_LIMIT_MS)),
          ]);
          onRemoved(def);
          break;
        case "failed":
          toast.error(dict.live.answersFailed);
      }
    } finally {
      onSending(null);
    }
  };

  return (
    <ClosingStep id={formKey(def)} lastScreen={lastScreen}>
      <LockedWhile sending={!!sending} waiting={waiting}>
        <InstrumentForm
          key={formKey(def)}
          def={def}
          submitting={!!sending}
          onSubmit={submit}
          onValuesChange={() => setTouched({ key: def.key, form: formKey(def) })}
        />
      </LockedWhile>
    </ClosingStep>
  );
}
