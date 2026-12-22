import { useEffect, useMemo, useRef, useState } from "react";
import { HelpButton } from "@/components/help/help-button";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ChevronDown, Lock, MessageSquareQuote, Send } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { useSaveReflection, useSubmitReflection } from "@/hooks/use-reflections";
import {
  MIN_ANSWER_LENGTH,
  REFLECTION_PROMPTS,
  describeReflections,
  reflectionComplete,
  reflectionEvidence,
  type ReflectionAnswers,
  type ReflectionStanding,
} from "@/lib/reflection";
import type { ModerationEvent } from "@/lib/moderation";
import type {
  ObserverNote,
  SessionReflection,
  TaskResultWithRelations,
} from "@/types";

const EMPTY: ReflectionAnswers = { surprised: "", protocol_change: "", may_have_led: "" };

/**
 * Reflection after a completed session. Shown to anyone who can open the
 * session, but only opened as a form for people who took part in it: the
 * moderator, an observer who took notes, or a co-rater.
 *
 * It keeps one place on the page and changes only how it is presented. While a
 * reflection is owed, or being written, it is open with no way to fold it.
 * Otherwise it is one line that opens: open from the start for a reader with no
 * reflection of their own who can read submitted ones (an organization owner),
 * and still open after you submit, until you leave.
 *
 * The header is one child slot and `CollapsibleContent` the next, in every
 * state, so the form never changes place in the tree: a refetch of the
 * reflections never remounts it and never loses what is being typed. A newer
 * stored draft fills only the fields with no unsaved edit, and none while a
 * submission is on its way, when the fields are locked. A form that was shown
 * stays after a submission, to show text that did not get into it.
 */
export function ReflectionCard({
  sessionId,
  sessionOwnerId,
  inOrganization,
  standing,
  taskResults,
  observerNotes,
  moderationEvents = [],
}: {
  sessionId: string;
  sessionOwnerId: string | null;
  /** Without one there is no instructor, so nothing here speaks of one. */
  inOrganization: boolean;
  standing: ReflectionStanding;
  taskResults: TaskResultWithRelations[];
  observerNotes: ObserverNote[];
  moderationEvents?: ModerationEvent[];
}) {
  const { user } = useAuth();
  const { mine, others } = standing;

  const [open, setOpen] = useState(
    standing.owed || (!standing.mine && standing.others.length > 0),
  );
  const [writing, setWriting] = useState(false);
  // Writing holds the card open only until the reflection is submitted; from
  // then on it folds to its line like the owner's, and stays open (`open` was
  // set when writing began) until the reader leaves.
  const mineSubmitted = !!mine?.submitted_at;
  const forced = standing.owed || (writing && !mineSubmitted);
  const showForm = forced && !mineSubmitted;
  // Whatever forces the card open also leaves it open, so that it does not fold
  // the moment `forced` drops, on submit. A reflection can become owed after the
  // card mounted (a draft started elsewhere), when `open` was decided false.
  // Set during render rather than in an effect: React redraws at once, before
  // anything is shown, and no frame is drawn with the two out of step.
  if (forced && !open) setOpen(true);
  // Another tab can submit while this one holds unsaved text.
  const [formShown, setFormShown] = useState(false);
  if (showForm && !formShown) setFormShown(true);

  return (
    <Card>
      <Collapsible open={forced || open} onOpenChange={setOpen}>
        {forced ? (
          <CardHeader>
            <CardTitle className="flex flex-wrap items-center gap-2 text-base">
              <MessageSquareQuote className="h-4 w-4 text-muted-foreground" />
              <h2>Reflection</h2>
              <HelpButton section="reflection" />
              {mine && !mine.submitted_at && <Badge variant="outline">Draft</Badge>}
            </CardTitle>
          </CardHeader>
        ) : (
          <CardHeader className="flex items-center gap-1">
            {/* The heading goes around the button: inside one, it would be lost. */}
            <h2 className="flex min-w-0 flex-1">
              <CollapsibleTrigger className="group flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-md text-left text-base outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background">
                <MessageSquareQuote className="h-4 w-4 shrink-0 text-muted-foreground" />
                <span className="shrink-0 leading-none font-semibold">Reflection</span>{" "}
                <span className="min-w-0 flex-1 text-sm text-muted-foreground">
                  {describeReflections(standing)}
                </span>
                <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-data-[state=open]:rotate-180" />
              </CollapsibleTrigger>
            </h2>
            <HelpButton section="reflection" />
          </CardHeader>
        )}
        <CollapsibleContent>
          {/* pb-1 leaves room for the focus ring of the form's buttons, which
              the content's overflow-hidden would otherwise cut at the bottom. */}
          <CardContent className="space-y-5 pt-4 pb-1 text-sm">
            {(showForm || formShown) && user && (
              <ReflectionForm
                sessionId={sessionId}
                userId={user.id}
                inOrganization={inOrganization}
                existing={mine}
                taskResults={taskResults}
                observerNotes={observerNotes}
                moderationEvents={moderationEvents}
              />
            )}

            {!showForm && !mine && user && (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-muted-foreground">
                  Took part in this session without logging anything? You can still
                  reflect on it.
                </p>
                <Button
                  size="sm"
                  variant="outline"
                  className="cursor-pointer"
                  onClick={() => {
                    setWriting(true);
                    setOpen(true);
                  }}
                >
                  Write a reflection
                </Button>
              </div>
            )}

            {mine?.submitted_at && (
              <ReflectionView reflection={mine} label="You" />
            )}

            {others.length > 0 && (
              <div className="space-y-3 border-t pt-4">
                <p className="font-medium">
                  {others.length === 1 ? "Another reflection" : `${others.length} other reflections`}
                </p>
                {others.map((r, i) => (
                  <ReflectionView
                    key={r.id}
                    reflection={r}
                    label={r.user_id === sessionOwnerId ? "The moderator" : `Reflection ${i + 1}`}
                  />
                ))}
              </div>
            )}

            {!mine?.submitted_at && others.length === 0 && !showForm && (
              <p className="text-xs text-muted-foreground">
                Teammates' reflections appear here once you have submitted your own,
                so that nobody writes theirs after reading someone else's.
              </p>
            )}
          </CardContent>
        </CollapsibleContent>
      </Collapsible>
    </Card>
  );
}

function ReflectionForm({
  sessionId,
  userId,
  inOrganization,
  existing,
  taskResults,
  observerNotes,
  moderationEvents,
}: {
  sessionId: string;
  userId: string;
  inOrganization: boolean;
  existing: SessionReflection | null;
  taskResults: TaskResultWithRelations[];
  observerNotes: ObserverNote[];
  moderationEvents: ModerationEvent[];
}) {
  const save = useSaveReflection();
  const submit = useSubmitReflection();
  const [answers, setAnswers] = useState<ReflectionAnswers>(EMPTY);
  const [confirm, setConfirm] = useState(false);
  // From confirming until the submission fails or the form goes away: what is
  // submitted is what is on screen, so nothing may be typed in between.
  const [submitting, setSubmitting] = useState(false);

  // Load the stored draft only when the stored version changes. Keying on the
  // object itself would reset the form on every background refetch, such as
  // the one that runs when the window regains focus, and throw away whatever
  // the student had typed but not yet saved. A new version also arrives after
  // your own save, by when you may have typed on, so it only fills the fields
  // with no unsaved edit: those that still hold what was last loaded or saved
  // and, while a save is on its way, also what it is sending.
  const loadedVersion = useRef<string | null>(null);
  const synced = useRef<ReflectionAnswers>(EMPTY);
  const sent = useRef<ReflectionAnswers | null>(null);
  useEffect(() => {
    // What is being submitted stays as it is. If that fails, this runs again.
    if (submitting) return;
    if (!existing || loadedVersion.current === existing.updated_at) return;
    loadedVersion.current = existing.updated_at;
    const before = synced.current;
    const sending = sent.current;
    const stored: ReflectionAnswers = {
      surprised: existing.surprised,
      protocol_change: existing.protocol_change,
      may_have_led: existing.may_have_led,
    };
    synced.current = stored;
    setAnswers((current) => {
      const next = { ...current };
      for (const { key } of REFLECTION_PROMPTS) {
        const untouched =
          current[key] === before[key] && (!sending || current[key] === sending[key]);
        if (untouched) next[key] = stored[key];
      }
      return next;
    });
  }, [existing, submitting]);

  const evidence = useMemo(
    () =>
      reflectionEvidence({
        results: taskResults,
        tasks: taskResults.map((tr) => ({
          id: tr.task_id,
          name: tr.template_tasks.name,
          optimal_time_seconds: tr.template_tasks.optimal_time_seconds,
          is_practice: tr.template_tasks.is_practice,
        })),
        notes: observerNotes,
        viewerId: userId,
        events: moderationEvents,
      }),
    [taskResults, observerNotes, userId, moderationEvents],
  );

  const complete = reflectionComplete(answers);
  const dirty =
    !existing ||
    existing.surprised !== answers.surprised ||
    existing.protocol_change !== answers.protocol_change ||
    existing.may_have_led !== answers.may_have_led;

  const saveDraft = (then?: () => void) => {
    const before = synced.current;
    sent.current = answers;
    save.mutate(
      { sessionId, userId, existingId: existing?.id ?? null, answers },
      {
        onSuccess: () => {
          sent.current = null;
          // Unless the refetch after the save has already loaded something.
          if (synced.current === before) synced.current = answers;
          if (then) then();
          else toast.success("Draft saved. Only you can see it.");
        },
        onError: (e: unknown) => {
          // Nothing was stored, so what was sent is still unsaved.
          sent.current = null;
          setSubmitting(false);
          toast.error(e instanceof Error ? e.message : "Could not save");
        },
      },
    );
  };

  const doSubmit = () => {
    setSubmitting(true);
    const send = () =>
      submit.mutate(sessionId, {
        onSuccess: () => toast.success("Reflection submitted"),
        onError: (e: unknown) => {
          setSubmitting(false);
          toast.error(e instanceof Error ? e.message : "Could not submit");
        },
      });
    // Submission reads what is stored and is final, so what is on screen is
    // saved first even when it looks unchanged: another tab may have written.
    saveDraft(send);
  };

  if (existing?.submitted_at) {
    const unsaved = REFLECTION_PROMPTS.filter(
      ({ key }) => answers[key].trim() !== "" && answers[key] !== existing[key],
    );
    if (unsaved.length === 0) return null;
    return (
      <div className="space-y-3 rounded-md border p-3">
        <p role="status">
          This reflection was already submitted, so the text below was not saved.
        </p>
        {unsaved.map((p) => (
          <div key={p.key} className="space-y-1.5">
            <Label htmlFor={`unsaved-${p.key}`}>{p.question}</Label>
            <Textarea id={`unsaved-${p.key}`} rows={3} value={answers[p.key]} readOnly />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_18rem]">
      <div className="space-y-4">
        <p className="flex items-start gap-2 text-xs text-muted-foreground">
          <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          Write this before reading anyone else's. It stays a private draft until
          you submit it, and submitting is final.
        </p>

        {REFLECTION_PROMPTS.map((p) => {
          const len = answers[p.key].trim().length;
          return (
            <div key={p.key} className="space-y-1.5">
              <Label htmlFor={`reflect-${p.key}`}>{p.question}</Label>
              <p className="text-xs text-muted-foreground">{p.guidance}</p>
              <Textarea
                id={`reflect-${p.key}`}
                rows={3}
                value={answers[p.key]}
                readOnly={submitting}
                className={submitting ? "opacity-60" : undefined}
                onChange={(e) =>
                  setAnswers((a) => ({ ...a, [p.key]: e.target.value }))
                }
              />
              {len > 0 && len < MIN_ANSWER_LENGTH && (
                <p className="text-xs text-amber-700 dark:text-amber-400">
                  A little more: say which task, and what happened.
                </p>
              )}
            </div>
          );
        })}

        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            className="cursor-pointer"
            tooltip={dirty ? "Keep your answers as a private draft" : "Nothing has changed since you last saved"}
            disabled={!dirty || save.isPending || submitting}
            onClick={() => saveDraft()}
          >
            Save draft
          </Button>
          <Button
            size="sm"
            tooltip={
              complete
                ? `Freeze your reflection and share it with your ${inOrganization ? "instructor" : "team"}`
                : "Answer each question with at least a sentence first"
            }
            disabled={!complete || save.isPending || submitting}
            onClick={() => setConfirm(true)}
          >
            <Send className="mr-2 h-4 w-4" />
            Submit reflection
          </Button>
        </div>

        {/* Always there, so that a screen reader hears the text arrive. */}
        <p role="status" className="text-xs text-muted-foreground empty:sr-only">
          {submitting &&
            (submit.isSuccess
              ? "Submitted. Reload the page to see it."
              : "Submitting your reflection. The fields are locked until it is done.")}
        </p>

        <ConfirmDialog
          open={confirm}
          onOpenChange={setConfirm}
          title="Submit your reflection?"
          description={
            inOrganization
              ? "It will be frozen and your instructor will be able to read it. You will then be able to read your instructor's review of this session, and what teammates wrote once they have submitted theirs."
              : "It will be frozen. You will then be able to read what teammates wrote once they have submitted theirs."
          }
          confirmLabel="Submit"
          onConfirm={doSubmit}
        />
      </div>

      <aside className="space-y-3 rounded-md border bg-muted/30 p-3 text-xs">
        <p className="font-medium">What the session recorded</p>
        {evidence.quiet ? (
          <p className="text-muted-foreground">
            Nothing stood out: every task succeeded without hesitations or
            errors, and nobody else took notes. That can be true. It is also what
            a session looks like when a moderator quietly helped.
          </p>
        ) : (
          <>
            {evidence.moments.length > 0 && (
              <ul className="space-y-2">
                {evidence.moments.map((m) => (
                  <li key={m.taskId}>
                    <span className="font-medium">{m.taskName}</span>
                    <span className="block text-muted-foreground">{m.reason}</span>
                  </li>
                ))}
              </ul>
            )}
            {evidence.peerNotes.length > 0 && (
              <div className="space-y-1.5 border-t pt-2">
                <p className="font-medium">Noted by someone watching</p>
                <ul className="space-y-1.5">
                  {evidence.peerNotes.slice(0, 6).map((n) => (
                    <li key={n.id} className="text-muted-foreground">
                      {n.task_index !== null ? `Task ${n.task_index + 1}: ` : ""}
                      {n.note}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </aside>
    </div>
  );
}

function ReflectionView({
  reflection,
  label,
}: {
  reflection: SessionReflection;
  label: string;
}) {
  return (
    <div className="space-y-2 rounded-md border p-3">
      <p className="text-xs text-muted-foreground">
        {label}
        {reflection.submitted_at
          ? `, submitted ${new Date(reflection.submitted_at).toLocaleString()}`
          : ""}
      </p>
      {REFLECTION_PROMPTS.map((p) => (
        <div key={p.key}>
          <p className="text-xs font-medium">{p.question}</p>
          <p className="whitespace-pre-wrap">{reflection[p.key]}</p>
        </div>
      ))}
    </div>
  );
}
