import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState, useEffect } from "react";
import { PageWrapper } from "@/components/layout/page-wrapper";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useTemplates, useTemplate } from "@/hooks/use-templates";
import { useParticipants } from "@/hooks/use-participants";
import { useCreateSession } from "@/hooks/use-sessions";
import { useCreateInvitation } from "@/hooks/use-invitations";
import { useAuth } from "@/hooks/use-auth";
import { useMyOrgs } from "@/hooks/use-orgs";
import {
  recruitingAllowed,
  sessionWouldBePilot,
  type OrgRole,
} from "@/lib/review-gate";
import { CANNOT_RUN_TEMPLATE, mayRunTemplate } from "@/lib/template-access";
import { AlertTriangle } from "lucide-react";
import { NoParticipantsHint } from "@/components/sessions/no-participants-hint";
import { TaskSelector } from "@/components/sessions/task-selector";
import { Checkbox } from "@/components/ui/checkbox";
import { LimitInput, ScreeningEditor } from "@/components/sessions/screening-editor";
import {
  ScreeningSaveError,
  screeningProblems,
  totalError,
  type ScreeningDraft,
} from "@/lib/screening";
import { toast } from "sonner";
import { Play, PenLine, Link2, Copy, Check, ExternalLink, Users } from "lucide-react";
import type { TemplateTask } from "@/types";
import {
  TASK_ORDER_STRATEGIES,
  TASK_ORDER_LABELS,
  type TaskOrderStrategy,
} from "@/lib/task-order";

const PARTICIPANT_FIELDS = [
  { key: "name", label: "Name" },
  { key: "email", label: "Email" },
  { key: "age", label: "Age" },
  { key: "gender", label: "Gender" },
  { key: "occupation", label: "Occupation" },
  { key: "tech_proficiency", label: "Tech Proficiency" },
  { key: "notes", label: "Notes" },
] as const;

export const Route = createFileRoute("/sessions/new")({
  component: NewSessionPage,
  validateSearch: (search: Record<string, unknown>): { templateId?: string; participantId?: string } => ({
    templateId: (search.templateId as string) || undefined,
    participantId: (search.participantId as string) || undefined,
  }),
});

/** A link is refused by the instructor gate too, with the same code. */
const LINK_REFUSED =
  "The database refused this link. Either you cannot run this template, or it needs your instructor's approval first.";

/** The database refuses with 42501 what the person may not create. */
const failure = (error: unknown, refused: string, otherwise: string) =>
  (error as { code?: string } | null)?.code === "42501" ? refused : otherwise;

function NewSessionPage() {
  const navigate = useNavigate();
  const { templateId: preselectedTemplateId, participantId: preselectedParticipantId } = Route.useSearch();
  const { user } = useAuth();
  const { data: templates } = useTemplates();
  const { data: participants, isFetching: participantsFetching } = useParticipants();
  const createSession = useCreateSession();
  const createInvitation = useCreateInvitation();

  const meta = user?.user_metadata;
  const evaluatorName = meta?.first_name
    ? `${meta.first_name} ${meta.last_name || ""}`.trim()
    : (user?.email ?? "");

  const [templateId, setTemplateId] = useState(preselectedTemplateId ?? "");
  const [pickedParticipantId, setParticipantId] = useState(preselectedParticipantId ?? "");
  // An id from the URL counts only once it is in the list, which may still be
  // on its way right after the participant was added.
  const participantId = participants?.some((p) => p.id === pickedParticipantId) ? pickedParticipantId : "";
  // Someone just added may be missing from the cached list until it is read again.
  const nobodyToPick = participants?.length === 0 && !(preselectedParticipantId && participantsFetching);
  const [selectedTaskIds, setSelectedTaskIds] = useState<string[]>([]);
  const [orderedTasks, setOrderedTasks] = useState<TemplateTask[]>([]);
  const [collectedFields, setCollectedFields] = useState<string[]>(
    PARTICIPANT_FIELDS.map((f) => f.key),
  );
  const [taskOrderStrategy, setTaskOrderStrategy] =
    useState<TaskOrderStrategy>("fixed");
  const [generatedLink, setGeneratedLink] = useState("");
  const [sharedLink, setSharedLink] = useState("");
  const [copied, setCopied] = useState(false);
  const [sharedCopied, setSharedCopied] = useState(false);
  // What the shared link asks before joining, and how many it takes.
  const [screening, setScreening] = useState<ScreeningDraft>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [sharedTotal, setSharedTotal] = useState<number | null>(null);
  // Nothing on the page can be changed meanwhile, so that the link shown is
  // never set beside choices it was not made with.
  const [makingShared, setMakingShared] = useState(false);

  const { data: selectedTemplate } = useTemplate(templateId || undefined);

  // When template changes, reset task selection to all tasks. Its tasks, not the
  // template: reading it again for a new answer option keeps the selection.
  useEffect(() => {
    if (selectedTemplate) {
      const tasks = selectedTemplate.template_tasks;
      setOrderedTasks(tasks);
      setSelectedTaskIds(tasks.map((t) => t.id));
      setGeneratedLink("");
    } else {
      setOrderedTasks([]);
      setSelectedTaskIds([]);
      setGeneratedLink("");
      setSharedLink("");
    }
  }, [selectedTemplate?.template_tasks]);

  // Questions and total belong to one template. Cleared together with the
  // choice, so that the boxes that start again never see the old values.
  const changeTemplate = (id: string) => {
    setTemplateId(id);
    setScreening([]);
    setTotal(null);
    setSharedLink("");
  };

  // Instructor gate: recruiting waits for approval, rehearsal does not.
  // The database enforces both (migration 050); this only explains it first.
  const { data: myOrgs } = useMyOrgs();
  const gateOrgRole: OrgRole = selectedTemplate?.org_id
    ? ((myOrgs
        ?.find((o) => o.id === selectedTemplate.org_id)
        ?.organization_members.find((m) => m.user_id === user?.id)
        ?.role as OrgRole | undefined) ?? "none")
    : "none";
  const linksAllowed =
    !selectedTemplate || recruitingAllowed(selectedTemplate, gateOrgRole);
  const willBePilot =
    !!selectedTemplate && sessionWouldBePilot(selectedTemplate, gateOrgRole);

  const mayRun = !selectedTemplate || mayRunTemplate(selectedTemplate, user?.id);
  // The chosen one stays in the list, so that a link to it still shows its name.
  const offered = templates?.filter((t) => t.id === templateId || mayRunTemplate(t, user?.id));

  const canCreateDirect = templateId && participantId && selectedTaskIds.length > 0 && mayRun;
  const canGenerateLink =
    templateId && selectedTaskIds.length > 0 && linksAllowed && mayRun;

  const participantFields = selectedTemplate?.template_participant_fields ?? [];
  const totalProblem = totalError(total);
  // What keeps a shared link from being made, said beside its button.
  // A bad limit of an answer and a bad total word it the same way.
  const missing = [
    ...new Set([
      ...screeningProblems(screening, participantFields).errors,
      ...(totalProblem ? [totalProblem] : []),
    ]),
  ];
  const canGenerateShared = canGenerateLink && missing.length === 0;

  const getOrderedSelectedIds = () => {
    return orderedTasks.filter((t) => selectedTaskIds.includes(t.id)).map((t) => t.id);
  };

  const handleCreate = async (startLive: boolean) => {
    if (!canCreateDirect) return;
    try {
      const session = await createSession.mutateAsync({
        template_id: templateId,
        participant_id: participantId,
        evaluator_name: evaluatorName,
        status: startLive ? "in_progress" : "planned",
        selected_task_ids: getOrderedSelectedIds(),
        task_order_strategy: taskOrderStrategy,
      });
      toast.success("Session created");
      if (startLive) {
        navigate({
          to: "/sessions/$sessionId/live",
          params: { sessionId: session.id },
        });
      } else {
        navigate({
          to: "/sessions/$sessionId",
          params: { sessionId: session.id },
        });
      }
    } catch (error) {
      toast.error(failure(error, CANNOT_RUN_TEMPLATE, "Failed to create session"));
    }
  };

  const handleGenerateLink = async () => {
    if (!canGenerateLink) return;
    try {
      const invitation = await createInvitation.mutateAsync({
        template_id: templateId,
        evaluator_name: evaluatorName,
        selected_task_ids: getOrderedSelectedIds(),
        collected_fields: collectedFields,
        task_order_strategy: taskOrderStrategy,
        max_responses: 1,
      });
      const url = `${window.location.origin}/join/${invitation.code}`;
      setGeneratedLink(url);
      toast.success("Personal link generated");
    } catch (error) {
      toast.error(failure(error, LINK_REFUSED, "Failed to generate link"));
    }
  };

  const handleGenerateSharedLink = async () => {
    if (!canGenerateShared) return;
    setMakingShared(true);
    try {
      const invitation = await createInvitation.mutateAsync({
        template_id: templateId,
        evaluator_name: evaluatorName,
        selected_task_ids: getOrderedSelectedIds(),
        collected_fields: collectedFields,
        task_order_strategy: taskOrderStrategy,
        max_responses: total ?? undefined,
        screening,
      });
      const url = `${window.location.origin}/join/${invitation.code}`;
      setSharedTotal(total);
      setSharedLink(url);
      toast.success("Shared link generated");
    } catch (error) {
      toast.error(
        error instanceof ScreeningSaveError
          ? error.message
          : failure(error, LINK_REFUSED, "Failed to generate link"),
      );
    } finally {
      setMakingShared(false);
    }
  };

  const handleCopyLink = async (link: string, setFn: (v: boolean) => void) => {
    await navigator.clipboard.writeText(link);
    setFn(true);
    setTimeout(() => setFn(false), 2000);
  };

  return (
    <PageWrapper help="sessions" title="New Session" description="Set up a usability test session">
      <Card>
        <CardContent className="space-y-4 pt-6" inert={makingShared}>
          <div className="space-y-2">
            <Label>Template</Label>
            <Select value={templateId} onValueChange={changeTemplate}>
              <SelectTrigger>
                <SelectValue placeholder="Select a template" />
              </SelectTrigger>
              <SelectContent>
                {offered?.map((t) => (
                  <SelectItem key={t.id} value={t.id}>
                    {t.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {!mayRun && <p className="text-sm text-destructive">{CANNOT_RUN_TEMPLATE}</p>}
          </div>

          {selectedTemplate && orderedTasks.length > 0 && (
            <TaskSelector
              tasks={selectedTemplate.template_tasks}
              groups={selectedTemplate.task_groups ?? []}
              selectedIds={selectedTaskIds}
              onSelectedIdsChange={setSelectedTaskIds}
              orderedTasks={orderedTasks}
              onOrderChange={setOrderedTasks}
            />
          )}

          {selectedTemplate && selectedTaskIds.length > 1 && (
            <div className="space-y-2">
              <Label>Task order</Label>
              <Select
                value={taskOrderStrategy}
                onValueChange={(v) =>
                  setTaskOrderStrategy(v as TaskOrderStrategy)
                }
              >
                <SelectTrigger className="w-full sm:w-72">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TASK_ORDER_STRATEGIES.map((s) => (
                    <SelectItem key={s} value={s}>
                      {TASK_ORDER_LABELS[s]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                {taskOrderStrategy === "fixed" &&
                  "Every session presents tasks in the order above."}
                {taskOrderStrategy === "shuffled" &&
                  "Each session gets an independent random order."}
                {taskOrderStrategy === "latin_square" &&
                  "Consecutive sessions rotate the starting task, so every task appears at every position equally often."}
              </p>
            </div>
          )}

          <Tabs defaultValue="direct" className="pt-2">
            <TabsList className="!h-auto w-full flex-wrap justify-start gap-1 p-1.5 sm:w-fit">
              <TabsTrigger value="direct">Direct</TabsTrigger>
              <TabsTrigger value="personal">Personal Link</TabsTrigger>
              <TabsTrigger value="shared">Shared Link</TabsTrigger>
            </TabsList>

            <TabsContent value="direct" className="space-y-4">
              <div className="space-y-2">
                <Label>Participant</Label>
                <Select value={participantId} onValueChange={setParticipantId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select a participant" />
                  </SelectTrigger>
                  <SelectContent>
                    {participants?.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {nobodyToPick && <NoParticipantsHint templateId={templateId || undefined} linksAllowed={linksAllowed} />}
              </div>

              {willBePilot && (
                <p className="mb-3 flex items-start gap-2 rounded-md border bg-muted/40 p-3 text-xs leading-relaxed">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
                  <span>
                    Awaiting instructor approval, so this session will be
                    recorded as a pilot and excluded from the template's
                    analytics.
                  </span>
                </p>
              )}
              <div className="flex gap-3">
                <Button
                  disabled={!canCreateDirect || createSession.isPending}
                  onClick={() => handleCreate(true)}
                >
                  <Play className="mr-2 h-4 w-4" />
                  Start Live Session
                </Button>
                <Button
                  variant="outline"
                  disabled={!canCreateDirect || createSession.isPending}
                  onClick={() => handleCreate(false)}
                >
                  <PenLine className="mr-2 h-4 w-4" />
                  Enter Data Later
                </Button>
              </div>
            </TabsContent>

            <TabsContent value="personal" className="space-y-4">
              <p className="text-sm text-muted-foreground">
                Generate a unique link for a single participant. Once they join, a session is created for them.
              </p>

              <div className="space-y-2">
                <Label>Evaluator</Label>
                <Input value={evaluatorName} readOnly className="bg-muted" />
              </div>

              <CollectedFieldsPicker
                collectedFields={collectedFields}
                onChange={(fields) => {
                  setCollectedFields(fields);
                  setGeneratedLink("");
                }}
              />

              {!linksAllowed && (
                <p className="flex items-start gap-2 rounded-md border bg-muted/40 p-3 text-xs leading-relaxed">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
                  <span>
                    This protocol is awaiting instructor approval, so join
                    links cannot be created yet. You can still run a session
                    directly to rehearse it; it will be recorded as a pilot and
                    left out of the template's analytics.
                  </span>
                </p>
              )}
              {!generatedLink ? (
                <Button
                  disabled={!canGenerateLink || createInvitation.isPending}
                  onClick={handleGenerateLink}
                >
                  <Link2 className="mr-2 h-4 w-4" />
                  {createInvitation.isPending && !makingShared
                    ? "Generating..."
                    : "Generate Personal Link"}
                </Button>
              ) : (
                <div className="space-y-3">
                  <div className="space-y-2">
                    <Label>Shareable Link</Label>
                    <div className="flex gap-2">
                      <Input value={generatedLink} readOnly className="bg-muted font-mono text-sm" />
                      <Button tooltip="Copy personal link" variant="outline" size="icon" onClick={() => handleCopyLink(generatedLink, setCopied)}>
                        {copied ? (
                          <Check className="h-4 w-4 text-green-500" />
                        ) : (
                          <Copy className="h-4 w-4" />
                        )}
                      </Button>
                    </div>
                  </div>
                  <Button
                    variant="outline"
                    onClick={() => navigate({ to: "/templates/$templateId", params: { templateId }, search: { tab: "sessions" } })}
                  >
                    <ExternalLink className="mr-2 h-4 w-4" />
                    View Sessions
                  </Button>
                </div>
              )}
            </TabsContent>

            {/* Kept mounted, so that text still being corrected survives a change of tab. */}
            <TabsContent value="shared" forceMount className="space-y-4 data-[state=inactive]:hidden">
              <p className="text-sm text-muted-foreground">
                Generate a link that multiple participants can use. Each person who opens it gets their own session.
              </p>

              <div className="space-y-2">
                <Label>Evaluator</Label>
                <Input value={evaluatorName} readOnly className="bg-muted" />
              </div>

              <CollectedFieldsPicker
                collectedFields={collectedFields}
                onChange={(fields) => {
                  setCollectedFields(fields);
                  setSharedLink("");
                }}
              />

              {selectedTemplate && (
                <ScreeningEditor
                  key={templateId}
                  fields={participantFields}
                  value={screening}
                  onChange={(next) => {
                    setScreening(next);
                    setSharedLink("");
                  }}
                />
              )}

              <div className="space-y-2">
                <Label htmlFor="stop-after">Stop after</Label>
                <div className="flex items-center gap-2 text-sm">
                  <LimitInput
                    key={templateId}
                    id="stop-after"
                    className="w-28"
                    cap={total}
                    onCap={(cap) => {
                      setTotal(cap);
                      setSharedLink("");
                    }}
                    aria-invalid={totalProblem ? true : undefined}
                    aria-describedby={totalProblem ? "stop-after-hint stop-after-error" : "stop-after-hint"}
                  />
                  people
                </div>
                <p id="stop-after-hint" className="text-xs text-muted-foreground">
                  The link stops accepting people once this many have joined.
                </p>
                {totalProblem && (
                  <p id="stop-after-error" className="text-sm text-destructive">
                    {totalProblem}
                  </p>
                )}
              </div>

              {!sharedLink ? (
                <div className="space-y-2">
                  <Button
                    disabled={!canGenerateShared || createInvitation.isPending}
                    aria-describedby={missing.length > 0 ? "shared-link-missing" : undefined}
                    onClick={handleGenerateSharedLink}
                  >
                    <Users className="mr-2 h-4 w-4" />
                    {makingShared ? "Generating..." : "Generate Shared Link"}
                  </Button>
                  {missing.length > 0 && (
                    <ul id="shared-link-missing" className="space-y-1 text-sm text-muted-foreground">
                      {missing.map((reason) => (
                        <li key={reason}>{reason}</li>
                      ))}
                    </ul>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="space-y-2">
                    <Label>
                      {sharedTotal === null
                        ? "Shareable Link (unlimited participants)"
                        : `Shareable Link (up to ${sharedTotal} people)`}
                    </Label>
                    <div className="flex gap-2">
                      <Input value={sharedLink} readOnly className="bg-muted font-mono text-sm" />
                      <Button tooltip="Copy shared link" variant="outline" size="icon" onClick={() => handleCopyLink(sharedLink, setSharedCopied)}>
                        {sharedCopied ? (
                          <Check className="h-4 w-4 text-green-500" />
                        ) : (
                          <Copy className="h-4 w-4" />
                        )}
                      </Button>
                    </div>
                  </div>
                  <Button
                    variant="outline"
                    onClick={() => navigate({ to: "/templates/$templateId", params: { templateId }, search: { tab: "sessions" } })}
                  >
                    <ExternalLink className="mr-2 h-4 w-4" />
                    View Sessions
                  </Button>
                </div>
              )}
            </TabsContent>
          </Tabs>
        </CardContent>
        {/* Outside the part that is inert meanwhile, where nothing is announced.
            Offline, React Query holds the request until the connection is back. */}
        <p
          role="status"
          className={createInvitation.isPaused ? "px-6 text-sm text-muted-foreground" : "sr-only"}
        >
          {createInvitation.isPaused && "Waiting for the connection."}
        </p>
      </Card>
    </PageWrapper>
  );
}

function CollectedFieldsPicker({
  collectedFields,
  onChange,
}: {
  collectedFields: string[];
  onChange: (fields: string[]) => void;
}) {
  return (
    <div className="space-y-2">
      <Label>Collect from participant</Label>
      <p className="text-xs text-muted-foreground">
        Unchecked fields won't be shown. If "Name" is unchecked, a random ID is
        assigned and the participant won't appear in your participants list.
      </p>
      <div className="flex flex-wrap gap-4 pt-1">
        {PARTICIPANT_FIELDS.map((field) => (
          <label key={field.key} className="flex items-center gap-2 text-sm">
            <Checkbox
              checked={collectedFields.includes(field.key)}
              onCheckedChange={(checked) => {
                onChange(
                  checked
                    ? [...collectedFields, field.key]
                    : collectedFields.filter((f) => f !== field.key),
                );
              }}
            />
            {field.label}
          </label>
        ))}
      </div>
    </div>
  );
}
