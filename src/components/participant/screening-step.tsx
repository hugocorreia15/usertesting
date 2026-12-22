import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { ParticipantFieldInput } from "@/components/participants/participant-field-input";
import { useLang } from "@/lib/i18n";
import type { RefusalOutcome } from "@/lib/screening";
import type { TemplateParticipantField } from "@/types/database";

/**
 * A title the join page moves the keyboard to when the step changes: it looks
 * for data-step-title, so only one is on screen at a time.
 */
export const STEP_TITLE = {
  tabIndex: -1,
  "data-step-title": true,
} as const;

export const STEP_TITLE_RING =
  "rounded-sm outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

/** The questions asked before any of the participant's details. */
export function ScreeningStep({
  questions,
  answers,
  onAnswersChange,
  onContinue,
  checking,
}: {
  /** In the order of the link's screening_field_ids. */
  questions: TemplateParticipantField[];
  answers: Record<string, string>;
  onAnswersChange: (next: Record<string, string>) => void;
  onContinue: () => void;
  checking: boolean;
}) {
  const { dict } = useLang();
  // An answer the question no longer offers shows as unpicked, so it is one.
  const complete = questions.every((q) => q.options?.includes(answers[q.id]));

  // A browser drops the focus of a button that is disabled. When a check ends
  // with the questions still here, it failed: give the keyboard back, unless
  // it has since been taken somewhere else.
  const button = useRef<HTMLButtonElement>(null);
  const wasChecking = useRef(false);
  useEffect(() => {
    if (wasChecking.current && !checking && document.activeElement === document.body) {
      button.current?.focus();
    }
    wasChecking.current = checking;
  }, [checking]);

  return (
    <Card>
      <CardHeader>
        <h2 {...STEP_TITLE} className={`text-lg font-semibold ${STEP_TITLE_RING}`}>
          {dict.screening.title}
        </h2>
        <p className="text-sm text-muted-foreground">{dict.screening.hint}</p>
      </CardHeader>
      <CardContent className="space-y-4">
        <fieldset disabled={checking} className="space-y-4">
          {questions.map((field) => (
            <div key={field.id} className="space-y-2">
              <Label id={`pf-${field.id}-label`} htmlFor={`pf-${field.id}`}>
                {field.label}
              </Label>
              <ParticipantFieldInput
                // The select throws on an empty option, and joinStep lets a
                // question that has one be asked.
                field={{ ...field, options: field.options?.filter((o) => o !== "") }}
                value={answers[field.id] ?? ""}
                onChange={(next) => onAnswersChange({ ...answers, [field.id]: next })}
                selectPlaceholder={dict.join.selectOption}
              />
            </div>
          ))}
        </fieldset>
        <div className="flex flex-wrap items-center justify-end gap-3">
          {!complete && (
            <p id="screening-answer-all" className="text-sm text-muted-foreground">
              {dict.screening.answerAll}
            </p>
          )}
          <Button
            ref={button}
            type="button"
            onClick={onContinue}
            disabled={checking || !complete}
            aria-describedby={complete ? undefined : "screening-answer-all"}
          >
            {checking ? dict.screening.checking : dict.common.continue}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

/**
 * What somebody who cannot take part is told. It never names a question or an
 * answer.
 */
export function ScreeningOutcomeCard({
  outcome,
  afterAnswers,
}: {
  outcome: RefusalOutcome | "full";
  /** They had typed something by then, so say that none of it was kept. */
  afterAnswers: boolean;
}) {
  const { dict } = useLang();
  const t = dict.screening;
  const invalid = outcome === "closed";
  const full = outcome === "full" || outcome === "link_full";

  const title = invalid ? dict.join.invalidLink : full ? t.studyFullTitle : t.thanksTitle;
  const reason = invalid
    ? dict.join.invalidLinkHint
    : full
      ? t.studyFull
      : outcome === "group_full"
        ? t.groupFull
        : t.notEligible;

  return (
    <Card>
      <CardContent className="space-y-2 text-center">
        <h1
          {...STEP_TITLE}
          className={`text-balance text-lg font-medium ${invalid ? "text-destructive" : ""} ${STEP_TITLE_RING}`}
        >
          {title}
        </h1>
        <div role="alert" className="space-y-2 text-sm text-muted-foreground">
          <p>{reason}</p>
          {afterAnswers && <p>{t.nothingKept}</p>}
          {!invalid && <p>{t.closePage}</p>}
        </div>
      </CardContent>
    </Card>
  );
}
