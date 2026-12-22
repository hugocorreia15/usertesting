import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  useInvitationByCode,
  useJoinSession,
  useScreenInvitation,
} from "@/hooks/use-invitations";
import { useSessionByJoinCode } from "@/hooks/use-participant-sessions";
import { ParticipantLiveView } from "@/components/participant/participant-live-view";
import { Loader2 } from "lucide-react";
import { useLang, format } from "@/lib/i18n";
import { LangToggle } from "@/components/participant/lang-toggle";
import {
  ScreeningOutcomeCard,
  ScreeningStep,
  STEP_TITLE,
  STEP_TITLE_RING,
} from "@/components/participant/screening-step";
import { ParticipantFieldInput } from "@/components/participants/participant-field-input";
import { toast } from "sonner";
import { setParticipantCodes } from "@/lib/supabase";
import { ConsentTextChangedError, hasConsentText } from "@/lib/consent-record";
import {
  fieldsAfterScreening,
  joinStep,
  ScreeningCheckFailedError,
  ScreeningRefusedError,
  takesPlaceFirst,
  type RefusalOutcome,
} from "@/lib/screening";
import { newUuid } from "@/lib/uuid";

export const Route = createFileRoute("/join/$code")({
  // Runs before any query on this route. Participant-facing RLS is
  // possession-based (migration 048), so the code from the URL has to be
  // attached to requests before the first one goes out. It may be an
  // invitation code or a session join code; both headers are sent and each
  // policy checks the one for its own table.
  beforeLoad: ({ params }) => {
    setParticipantCodes({ invite: params.code, join: params.code });
  },
  component: JoinPage,
});

const joinSchema = z.object({
  name: z.string().optional(),
  email: z.string().email("Please enter a valid email").or(z.literal("")).optional(),
  age: z.string().optional(),
  gender: z.string().optional(),
  occupation: z.string().optional(),
  tech_proficiency: z.string().optional(),
  notes: z.string().optional(),
});

type JoinFormValues = z.infer<typeof joinSchema>;

function JoinPage() {
  const { code } = Route.useParams();
  const navigate = useNavigate();
  const { dict } = useLang();

  // 1. Check if this code belongs to an existing session (resume)
  const {
    data: existingSession,
    isLoading: sessionLoading,
  } = useSessionByJoinCode(code);

  // 2. Check if this is an invitation code (new participant)
  const shouldFetchInvitation = !sessionLoading && !existingSession;
  const {
    data: invitation,
    isLoading: invitationLoading,
    error: invitationError,
  } = useInvitationByCode(shouldFetchInvitation ? code : undefined);

  const joinSession = useJoinSession();
  const qc = useQueryClient();
  const [saving, setSaving] = useState(false);
  const [customValues, setCustomValues] = useState<Record<string, string>>({});
  // The consent text that was on screen when the box was ticked. A tick
  // counts only for that text: if the text is read again and has changed
  // (after a refusal, or on a refetch), the box is no longer ticked.
  const [tickedText, setTickedText] = useState<string | null>(null);
  const [consentChanged, setConsentChanged] = useState(false);
  const [fieldsShown, setFieldsShown] = useState(false);

  // Screening questions and limits (migration 071). The attempt id names one
  // try at a place: it stays the same for every retry, and is made again only
  // when a screening answer changes.
  const screenInvitation = useScreenInvitation();
  const [attempt, setAttempt] = useState(newUuid);
  const [screeningAnswers, setScreeningAnswers] = useState<Record<string, string>>({});
  const [admitted, setAdmitted] = useState(false);
  const [refusal, setRefusal] = useState<RefusalOutcome | null>(null);
  const [refusedAfterAnswers, setRefusedAfterAnswers] = useState(false);
  // A Join got as far as writing about them, so it can no longer be said that
  // nothing they entered was kept.
  const [mayHaveKept, setMayHaveKept] = useState(false);
  // True once a Join may have taken their place: it was sent, whether or not
  // an answer came back. A refusal is shown whatever this says.
  const [holdsPlace, setHoldsPlace] = useState(false);
  // The count before their place was taken, which orders their tasks. A later
  // read of the link may include them.
  const countBeforePlace = useRef<number | null>(null);

  const step = invitation
    ? joinStep({
        invitation,
        templateFields: invitation.templates.template_participant_fields ?? [],
        admitted,
        refusal,
        holdsPlace,
      })
    : null;

  // When one step replaces another, the keyboard goes to the new title. The
  // first one shown is left alone.
  const page = useRef<HTMLDivElement>(null);
  const shownStep = useRef<string | null>(null);
  useEffect(() => {
    if (!step) return;
    if (shownStep.current && shownStep.current !== step.kind) {
      page.current?.querySelector<HTMLElement>("[data-step-title]")?.focus();
    }
    shownStep.current = step.kind;
  }, [step?.kind]);

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    getValues,
    formState: { errors },
  } = useForm<JoinFormValues>({
    resolver: zodResolver(joinSchema),
    defaultValues: {
      name: "",
      email: "",
      age: "",
      gender: "",
      occupation: "",
      tech_proficiency: "",
      notes: "",
    },
    mode: "onBlur",
  });

  // ── Loading state ──
  if (sessionLoading || (shouldFetchInvitation && invitationLoading)) {
    return (
      <div className="flex items-center justify-center gap-2 pt-12">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        <p className="text-muted-foreground">{dict.common.loading}</p>
      </div>
    );
  }

  // ── Existing session found by join code → show participant live view ──
  if (existingSession) {
    // While the number fields are shown the page is a fixed-height workspace:
    // the keypad must stay in view, so nothing may push it past the screen.
    // The same elements stay in the same places, so the view is not remounted
    // when the fields open or close. --cookie-banner-h is set by the banner
    // while it sits at the top.
    return (
      <div
        className={
          fieldsShown
            ? "mx-auto flex h-[calc(100dvh-2rem-var(--cookie-banner-h,0px))] max-w-5xl flex-col gap-2 md:h-[calc(100dvh-3rem-var(--cookie-banner-h,0px))] mt-[var(--cookie-banner-h,0px)]"
            : "mx-auto max-w-2xl space-y-6 pt-12"
        }
      >
        <div className="space-y-2">
          <div className={fieldsShown ? "flex justify-start" : "flex justify-end"}>
            <LangToggle />
          </div>
          <h1
            className={
              fieldsShown
                ? "sr-only"
                : "text-balance text-center text-2xl font-bold"
            }
          >
            {existingSession.templates?.name ?? dict.join.usabilityTest}
          </h1>
        </div>
        <div className={fieldsShown ? "min-h-0 flex-1" : undefined}>
          <ParticipantLiveView
            sessionId={existingSession.id}
            onDuringFieldsShown={setFieldsShown}
          />
        </div>
      </div>
    );
  }

  // ── No invitation found ──
  // Once their place may be taken, a later read that fails must not replace
  // the form they are about to send again. Nor does it replace a refusal they
  // have been told.
  if (!invitation || !step || (invitationError && !holdsPlace && !refusal)) {
    return (
      <div className="mx-auto max-w-2xl pt-12">
        <Card>
          <CardContent className="pt-6 text-center">
            <p className="text-lg font-medium text-destructive">
              {dict.join.invalidLink}
            </p>
            <p className="mt-2 text-sm text-muted-foreground">
              {dict.join.invalidLinkHint}
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  // ── Invitation found → show join form ──
  const template = invitation.templates;
  const selectedTasks = template.template_tasks.filter((t) =>
    invitation.selected_task_ids.includes(t.id),
  );
  const fields = invitation.collected_fields;
  const has = (f: string) => fields.includes(f);
  const screeningFieldIds = invitation.screening_field_ids ?? [];

  if (step.kind === "refused" || step.kind === "full" || step.kind === "unavailable") {
    const entered =
      tickedText !== null ||
      [screeningAnswers, customValues, getValues()].some((group) =>
        Object.values(group).some(Boolean),
      );
    return (
      <div ref={page} className="mx-auto max-w-2xl space-y-2 pt-12">
        <div className="flex justify-end">
          <LangToggle />
        </div>
        <ScreeningOutcomeCard
          outcome={
            step.kind === "refused" ? step.outcome : step.kind === "full" ? "full" : "closed"
          }
          afterAnswers={!mayHaveKept && (refusedAfterAnswers || entered)}
        />
      </div>
    );
  }

  const changeAnswers = (next: Record<string, string>) => {
    setScreeningAnswers(next);
    setAttempt(newUuid());
  };

  const onContinue = async () => {
    try {
      const outcome = await screenInvitation.mutateAsync({
        code: invitation.code,
        answers: screeningAnswers,
        attempt,
      });
      if (outcome === "admitted") {
        setAdmitted(true);
      } else {
        setRefusedAfterAnswers(true);
        setRefusal(outcome);
      }
    } catch (err) {
      console.error("Screening check failed:", err);
      toast.error(dict.screening.checkFailed);
    }
  };

  const onSubmit = async (data: JoinFormValues) => {
    if (has("name") && !data.name?.trim()) return;
    // Consent is required before any of the participant's data is written.
    if (needsConsent && !consentGiven) {
      toast.error(dict.join.consentRequired);
      return;
    }
    setSaving(true);
    const placeFirst = takesPlaceFirst(invitation);
    if (placeFirst) {
      countBeforePlace.current ??= invitation.response_count;
      setHoldsPlace(true);
    }
    try {
      const session = await joinSession.mutateAsync({
        invitation: {
          ...invitation,
          response_count: countBeforePlace.current ?? invitation.response_count,
        },
        place: placeFirst ? { attempt, answers: screeningAnswers } : undefined,
        onWriting: () => setMayHaveKept(true),
        participant: {
          name: data.name || "placeholder",
          email: data.email || undefined,
          age: data.age ? parseInt(data.age) : undefined,
          gender: data.gender || undefined,
          occupation: data.occupation || undefined,
          tech_proficiency:
            (data.tech_proficiency as "low" | "medium" | "high") || undefined,
          notes: data.notes || undefined,
        },
        custom_field_values: Object.entries(customValues).map(
          ([field_id, value]) => ({ field_id, value }),
        ),
        consent_text_shown:
          needsConsent && consentGiven ? template.consent_text : null,
      });
      navigate({
        to: "/join/$code",
        params: { code: session.join_code! },
        replace: true,
      });
    } catch (err: any) {
      if (err instanceof ScreeningRefusedError) {
        setRefusedAfterAnswers(true);
        setRefusal(err.outcome);
        return;
      }
      if (err instanceof ConsentTextChangedError) {
        // Show the study's text as it is now and ask for the tick again.
        setTickedText(null);
        setConsentChanged(true);
        qc.invalidateQueries({ queryKey: ["invitations", "code", code] });
        toast.error(dict.join.consentChanged);
        return;
      }
      console.error("Join session failed:", err);
      if (err instanceof ScreeningCheckFailedError) {
        // With no questions there were no answers to speak of.
        toast.error(
          screeningFieldIds.length > 0 ? dict.screening.checkFailed : dict.join.joinFailed,
        );
        return;
      }
      toast.error(err?.message || dict.join.joinFailed);
    } finally {
      setSaving(false);
    }
  };

  const consentText = template.consent_text?.trim() ?? "";
  const needsConsent = hasConsentText(template.consent_text);
  const consentGiven =
    tickedText !== null && tickedText === (template.consent_text ?? "");
  const showConsentChanged =
    consentChanged || (tickedText !== null && !consentGiven);
  const hasAnyField = fields.length > 0;
  const templateFields = template.template_participant_fields ?? [];
  const customFields = fieldsAfterScreening(templateFields, screeningFieldIds).sort(
    (a, b) => a.sort_order - b.sort_order,
  );
  const questions = screeningFieldIds.flatMap((id) =>
    templateFields.filter((f) => f.id === id),
  );
  // The first title under the page's own on the details step.
  const firstTitle = needsConsent
    ? "consent"
    : hasAnyField
      ? "info"
      : customFields.length > 0
        ? "more"
        : "page";
  const titleProps = (which: typeof firstTitle) =>
    step.kind === "details" && firstTitle === which ? STEP_TITLE : {};

  return (
    <div ref={page} className="mx-auto max-w-2xl space-y-6 pt-12">
      <div className="space-y-2">
        <div className="flex justify-end">
          <LangToggle />
        </div>
        <div className="text-center">
          <h1
            {...titleProps("page")}
            className={`text-balance text-2xl font-bold ${STEP_TITLE_RING}`}
          >
            {dict.join.title}
          </h1>
          <p className="mt-1 text-muted-foreground">
            {dict.join.evaluator}: {invitation.evaluator_name}
          </p>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{template.name}</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="mb-3 text-sm text-muted-foreground">
            {format(dict.join.tasksToComplete, { n: selectedTasks.length })}
          </p>
          <div className="flex flex-wrap gap-2">
            {selectedTasks.map((task) => (
              <Badge key={task.id} variant="secondary">
                {task.name}
              </Badge>
            ))}
          </div>
        </CardContent>
      </Card>

      {step.kind === "screening" ? (
        <ScreeningStep
          questions={questions}
          answers={screeningAnswers}
          onAnswersChange={changeAnswers}
          onContinue={onContinue}
          checking={screenInvitation.isPending}
        />
      ) : (
        <form onSubmit={handleSubmit(onSubmit)}>
          {needsConsent && (
            <Card className="mb-4">
              <CardHeader>
                <CardTitle
                  {...titleProps("consent")}
                  className={`text-lg ${STEP_TITLE_RING}`}
                >
                  {dict.join.consentTitle}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground">
                  {consentText}
                </p>
                {showConsentChanged && (
                  <p role="alert" className="text-sm font-medium text-destructive">
                    {dict.join.consentChanged}
                  </p>
                )}
                <label className="flex items-start gap-2 text-sm">
                  <Checkbox
                    checked={consentGiven}
                    onCheckedChange={(c) => {
                      setTickedText(c === true ? (template.consent_text ?? "") : null);
                      if (c === true) setConsentChanged(false);
                    }}
                    aria-describedby="consent-text"
                  />
                  <span id="consent-text">{dict.join.consentAgree}</span>
                </label>
              </CardContent>
            </Card>
          )}
          {hasAnyField && (
            <Card>
              <CardHeader>
                <CardTitle
                  {...titleProps("info")}
                  className={`text-lg ${STEP_TITLE_RING}`}
                >
                  {dict.join.yourInfo}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  {has("name") && (
                    <div className="space-y-2">
                      <Label htmlFor="name">{dict.join.name}</Label>
                      <Input
                        id="name"
                        placeholder={dict.join.namePlaceholder}
                        {...register("name")}
                      />
                    </div>
                  )}
                  {has("email") && (
                    <div className="space-y-2">
                      <Label htmlFor="email">{dict.join.email}</Label>
                      <Input
                        id="email"
                        type="email"
                        placeholder="email@example.com"
                        {...register("email")}
                      />
                      {errors.email && (
                        <p className="text-xs text-destructive">{dict.join.emailInvalid}</p>
                      )}
                    </div>
                  )}
                  {has("age") && (
                    <div className="space-y-2">
                      <Label htmlFor="age">{dict.join.age}</Label>
                      <Input
                        id="age"
                        type="number"
                        {...register("age")}
                      />
                    </div>
                  )}
                  {has("gender") && (
                    <div className="space-y-2">
                      <Label id="gender-label">{dict.join.gender}</Label>
                      <Select
                        value={watch("gender")}
                        onValueChange={(v) => setValue("gender", v)}
                      >
                        <SelectTrigger
                          className={"w-full"}
                          aria-labelledby="gender-label"
                        >
                          <SelectValue placeholder={dict.join.selectGender} />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="male">{dict.join.male}</SelectItem>
                          <SelectItem value="female">{dict.join.female}</SelectItem>
                          <SelectItem value="other">{dict.join.other}</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  )}
                  {has("occupation") && (
                    <div className="space-y-2">
                      <Label htmlFor="occupation">{dict.join.occupation}</Label>
                      <Input
                        id="occupation"
                        {...register("occupation")}
                      />
                    </div>
                  )}
                  {has("tech_proficiency") && (
                    <div className="space-y-2">
                      <Label id="tech-label">{dict.join.techProficiency}</Label>
                      <Select
                        value={watch("tech_proficiency")}
                        onValueChange={(v) => setValue("tech_proficiency", v)}
                      >
                        <SelectTrigger
                          className={"w-full"}
                          aria-labelledby="tech-label"
                        >
                          <SelectValue placeholder={dict.join.selectLevel} />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="low">{dict.join.low}</SelectItem>
                          <SelectItem value="medium">{dict.join.medium}</SelectItem>
                          <SelectItem value="high">{dict.join.high}</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  )}
                </div>
                {has("notes") && (
                  <div className="space-y-2">
                    <Label htmlFor="notes">{dict.join.notes}</Label>
                    <Textarea
                      id="notes"
                      rows={3}
                      {...register("notes")}
                    />
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {customFields.length > 0 && (
            <Card className="mt-4">
              <CardHeader>
                <CardTitle
                  {...titleProps("more")}
                  className={`text-lg ${STEP_TITLE_RING}`}
                >
                  {dict.join.additionalInfo}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  {customFields.map((field) => (
                    <div key={field.id} className="space-y-2">
                      <Label id={`pf-${field.id}-label`} htmlFor={`pf-${field.id}`}>
                        {field.label}
                      </Label>
                      <ParticipantFieldInput
                        field={field}
                        value={customValues[field.id] ?? ""}
                        onChange={(next) =>
                          setCustomValues((v) => ({ ...v, [field.id]: next }))
                        }
                        selectPlaceholder={dict.join.selectOption}
                      />
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}

          <div className="flex justify-end pt-4">
            <Button
              type="submit"
              disabled={saving || (needsConsent && !consentGiven)}
            >
              {saving ? dict.join.joining : dict.join.join}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
