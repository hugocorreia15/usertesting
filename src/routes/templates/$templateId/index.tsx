import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { UnsavedChangesDialog, useUnsavedChanges } from "@/hooks/use-unsaved-changes";
import { PageWrapper } from "@/components/layout/page-wrapper";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useTemplate, useDeleteTemplate, useDuplicateTemplate, duplicateFailure } from "@/hooks/use-templates";
import { useSessionsByTemplateWithRelations, useSessionsRealtime } from "@/hooks/use-sessions";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { TemplateOverviewTab } from "@/components/templates/template-overview-tab";
import type { OrgRole } from "@/lib/review-gate";
import { exportFailure, loadExport } from "@/lib/load-export";
import { TemplateSessionsTab } from "@/components/templates/template-sessions-tab";
import { SharedLinksCard } from "@/components/templates/shared-links-card";
import { SessionSummaryCard } from "@/components/sessions/session-summary-card";
import { ParticipantTextAiCard } from "@/components/templates/participant-text-ai-card";
import { useSynthesis } from "@/hooks/use-synthesis";
import { useHeuristicsForTemplate } from "@/hooks/use-session-summary-support";
import { TemplateParticipantsTab } from "@/components/templates/template-participants-tab";
import { TemplateEditTab } from "@/components/templates/template-edit-tab";
import { CodeBookEditor } from "@/components/coding/code-book-editor";
import { CodeMatrix } from "@/components/coding/code-matrix";
import { Download, FileBarChart, Trash2, Plus, Database, Copy, Building2, Check, Github, UserCheck } from "lucide-react";
import { DropdownMenuCheckboxItem, DropdownMenuLabel, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import {
  useMyOrgs,
  useSetTemplateOrg,
  useTemplateMembers,
  useAssignTemplateMember,
  useUnassignTemplateMember,
} from "@/hooks/use-orgs";
import { exportStudyData } from "@/hooks/export-study-data";
import { useAuth } from "@/hooks/use-auth";
import { toast } from "sonner";

export const Route = createFileRoute("/templates/$templateId/")({
  component: TemplateDetailPage,
  // Each template has a page of its own: a copy opened from here, or the way
  // back from it, must not find the tab and the form of the other one.
  remountDeps: ({ params }) => params,
  validateSearch: (search: Record<string, unknown>): { tab?: string } => ({
    tab: (search.tab as string) || undefined,
  }),
});

function TemplateDetailPage() {
  const { templateId } = Route.useParams();
  const { tab } = Route.useSearch();
  const navigate = useNavigate();
  const { data: template, isLoading: templateLoading } =
    useTemplate(templateId);
  const { data: sessions, isLoading: sessionsLoading } =
    useSessionsByTemplateWithRelations(templateId);
  useSessionsRealtime();
  const deleteTemplate = useDeleteTemplate();
  const { user } = useAuth();
  const { data: orgs } = useMyOrgs();
  const setTemplateOrg = useSetTemplateOrg();
  const sharedOrg = orgs?.find((o) => o.id === template?.org_id);
  const amOrgOwner = !!sharedOrg?.organization_members.some(
    (m) => m.user_id === user?.id && m.role === "owner",
  );
  const { data: projectMembers } = useTemplateMembers(
    amOrgOwner ? templateId : undefined,
  );
  const assignMember = useAssignTemplateMember();
  const unassignMember = useUnassignTemplateMember();
  const myMembership = sharedOrg?.organization_members.find(
    (m) => m.user_id === user?.id,
  );
  // Model summaries ride on the organization opt-in, like the inspection ones.
  const aiEnabled = !!orgs?.find((o) => o.id === template?.org_id)?.ai_suggestions_enabled;
  const { data: synthesis } = useSynthesis(templateId);
  const { data: summaryHeuristics } = useHeuristicsForTemplate(templateId, aiEnabled);

  const orgRole: OrgRole = template?.org_id
    ? ((myMembership?.role as OrgRole | undefined) ?? "none")
    : "none";
  const canEditTemplate = user?.id === template?.user_id || orgRole !== "none";
  const orgStudents =
    sharedOrg?.organization_members.filter((m) => m.role === "student") ?? [];
  const duplicateTemplate = useDuplicateTemplate();

  const [exportingSheet, setExportingSheet] = useState(false);
  const [exportingReport, setExportingReport] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [openTab, setOpenTab] = useState<string>(tab || "overview");
  // Another tab takes the edit form away with what was written in it.
  const [unsaved, setUnsaved] = useState(false);
  const [askedTab, setAskedTab] = useState<string | null>(null);
  const leaving = useUnsavedChanges(unsaved);

  // The exports are fetched on the click: what draws a PDF is not part of the page.
  const handleExportSheet = async () => {
    if (!template) return;
    setExportingSheet(true);
    try {
      const { exportTemplatePdf } = await loadExport(() => import("@/lib/export-template-pdf"));
      await exportTemplatePdf(template);
    } catch (e) {
      toast.error(exportFailure(e, "Failed to export PDF"));
    } finally {
      setExportingSheet(false);
    }
  };

  const handleExportReport = async () => {
    if (!template || !sessions || sessions.length === 0) {
      toast.info("No sessions to export");
      return;
    }
    setExportingReport(true);
    try {
      const { exportReportPdf } = await loadExport(() => import("@/lib/export-report-pdf"));
      await exportReportPdf(template, sessions);
    } catch (e) {
      toast.error(exportFailure(e, "Failed to export report"));
    } finally {
      setExportingReport(false);
    }
  };

  const handleExportData = async (format: "csv" | "json") => {
    if (!template || !sessions || sessions.length === 0) {
      toast.info("No sessions to export");
      return;
    }
    await exportStudyData(template, sessions, format);
  };

  if (templateLoading)
    return <p className="p-6 text-muted-foreground">Loading...</p>;
  if (!template)
    return <p className="p-6 text-muted-foreground">Template not found.</p>;

  const sessionCount = sessions?.length ?? 0;
  const uniqueParticipantCount = sessions
    ? new Set(sessions.map((s) => s.participant_id)).size
    : 0;

  return (
    <PageWrapper help="templates"
      title={template.name}
      description={template.description || undefined}
      actions={
        <>
          {template.repo_url && (
            <Button variant="outline" asChild>
              <a href={template.repo_url} target="_blank" rel="noreferrer">
                <Github className="mr-2 h-4 w-4" />
                Repository
              </a>
            </Button>
          )}
          {amOrgOwner && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  tooltip="Choose which students work on this project"
                >
                  <UserCheck className="mr-2 h-4 w-4" />
                  Project members ({projectMembers?.length ?? 0})
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-72">
                <DropdownMenuLabel>
                  Students assigned to this project
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                {orgStudents.length === 0 ? (
                  <p className="px-2 py-1.5 text-xs text-muted-foreground">
                    No students in {sharedOrg?.name} yet — invite them with a
                    student invite code first.
                  </p>
                ) : (
                  orgStudents.map((m) => {
                    const assigned = !!projectMembers?.some(
                      (pm) => pm.user_id === m.user_id,
                    );
                    return (
                      <DropdownMenuCheckboxItem
                        key={m.user_id}
                        checked={assigned}
                        onSelect={(e) => e.preventDefault()}
                        onCheckedChange={() => {
                          const input = {
                            template_id: templateId,
                            user_id: m.user_id,
                          };
                          if (assigned)
                            unassignMember.mutate(input, {
                              onError: () =>
                                toast.error("Failed to unassign"),
                            });
                          else
                            assignMember.mutate(input, {
                              onError: () => toast.error("Failed to assign"),
                            });
                        }}
                      >
                        {m.member_email ?? `${m.user_id.slice(0, 8)}…`}
                      </DropdownMenuCheckboxItem>
                    );
                  })
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          {user?.id === template.user_id && (orgs?.length ?? 0) > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  tooltip="Share this template with an organization. Its sessions follow."
                >
                  <Building2 className="mr-2 h-4 w-4" />
                  {orgs?.find((o) => o.id === template.org_id)?.name ??
                    "Not shared"}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem
                  onClick={() =>
                    setTemplateOrg.mutate(
                      { template_id: templateId, org_id: null },
                      {
                        onSuccess: () => toast.success("Template is private"),
                        onError: (e) => toast.error(e.message),
                      },
                    )
                  }
                >
                  {!template.org_id && <Check className="mr-2 h-4 w-4" />}
                  Not shared (only me)
                </DropdownMenuItem>
                {orgs?.map((o) => (
                  <DropdownMenuItem
                    key={o.id}
                    onClick={() =>
                      setTemplateOrg.mutate(
                        { template_id: templateId, org_id: o.id },
                        {
                          onSuccess: () =>
                            toast.success(`Shared with ${o.name}`),
                          onError: (e) => toast.error(e.message),
                        },
                      )
                    }
                  >
                    {template.org_id === o.id && (
                      <Check className="mr-2 h-4 w-4" />
                    )}
                    {o.name}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <Button
            variant="outline"
            tooltip="Copy this template's protocol into a new template. Sessions are not copied."
            disabled={duplicateTemplate.isPending}
            onClick={() =>
              duplicateTemplate.mutate(templateId, {
                onSuccess: (newId) => {
                  toast.success("Template duplicated");
                  navigate({
                    to: "/templates/$templateId",
                    params: { templateId: newId },
                  });
                },
                onError: (e) => toast.error(duplicateFailure(e)),
              })
            }
          >
            <Copy className="mr-2 h-4 w-4" />
            {duplicateTemplate.isPending ? "Duplicating..." : "Duplicate"}
          </Button>
          <Button
            variant="outline"
            tooltip="A printable recording sheet of this protocol, for logging a session on paper"
            disabled={exportingSheet}
            onClick={handleExportSheet}
          >
            <Download className="mr-2 h-4 w-4" />
            {exportingSheet ? "Exporting..." : "Export PDF"}
          </Button>
          <Button
            variant="outline"
            tooltip="A PDF report of the results across all sessions, leaving out pilot sessions"
            disabled={exportingReport}
            onClick={handleExportReport}
          >
            <FileBarChart className="mr-2 h-4 w-4" />
            {exportingReport ? "Exporting..." : "Export Report"}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                tooltip="Every recorded table as CSV or JSON, for your own analysis"
              >
                <Database className="mr-2 h-4 w-4" />
                Export Data
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => handleExportData("csv")}>
                CSV tables (.zip)
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => handleExportData("json")}>
                JSON (single file)
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </>
      }
    >
      {leaving}
      <UnsavedChangesDialog
        open={askedTab !== null}
        onStay={() => setAskedTab(null)}
        onLeave={() => setOpenTab(askedTab ?? openTab)}
      />
      <Tabs
        value={openTab}
        onValueChange={(next) => (unsaved ? setAskedTab(next) : setOpenTab(next))}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-4">
          <TabsList className="!h-auto w-full flex-wrap justify-start gap-1 p-1.5 sm:w-fit">
            <TabsTrigger value="overview">Overview</TabsTrigger>
            <TabsTrigger value="sessions">
              Sessions ({sessionCount})
            </TabsTrigger>
            <TabsTrigger value="participants">
              Participants ({uniqueParticipantCount})
            </TabsTrigger>
            <TabsTrigger value="coding">Coding</TabsTrigger>
            <TabsTrigger value="edit">Edit</TabsTrigger>
          </TabsList>

          <div className="flex gap-2">
            <Button asChild size="sm">
              <Link
                to="/sessions/new"
                search={{ templateId }}
              >
                <Plus className="mr-2 h-4 w-4" />
                Add Session
              </Link>
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="hover:border-destructive hover:bg-destructive hover:text-destructive-foreground"
              onClick={() => setShowDeleteConfirm(true)}
            >
              <Trash2 className="mr-2 h-4 w-4" />
              Delete
            </Button>
          </div>
        </div>

        <TabsContent value="overview" className="mt-6 space-y-6">
          <TemplateOverviewTab
            templateId={templateId}
            template={template}
            orgRole={orgRole}
            canEdit={canEditTemplate}
          />
          <ParticipantTextAiCard
            template={template}
            isOwner={orgRole === "owner"}
            orgEnabled={aiEnabled}
            sessions={sessions ?? []}
          />
        </TabsContent>

        <TabsContent value="sessions" className="mt-6">
          {sessionsLoading ? (
            <p className="text-muted-foreground">Loading sessions...</p>
          ) : (
            <div className="space-y-6">
              {(sessions?.length ?? 0) > 0 && (
                <SessionSummaryCard
                  templateId={templateId}
                  enabled={aiEnabled}
                  participantTextOn={!!template?.ai_participant_text_enabled}
                  heuristics={summaryHeuristics ?? []}
                  problemsWritten={synthesis?.testProblems.length ?? 0}
                />
              )}
              <SharedLinksCard
                templateId={templateId}
                fields={template.template_participant_fields ?? []}
              />
              <TemplateSessionsTab sessions={sessions ?? []} />
            </div>
          )}
        </TabsContent>

        <TabsContent value="participants" className="mt-6">
          {sessionsLoading ? (
            <p className="text-muted-foreground">Loading participants...</p>
          ) : (
            <TemplateParticipantsTab sessions={sessions ?? []} />
          )}
        </TabsContent>

        <TabsContent value="coding" className="mt-6 space-y-6">
          <CodeBookEditor templateId={templateId} />
          {sessionsLoading ? (
            <p className="text-muted-foreground">Loading sessions...</p>
          ) : (
            <CodeMatrix
              codes={template.template_codes ?? []}
              sessions={sessions ?? []}
            />
          )}
        </TabsContent>

        <TabsContent value="edit" className="mt-6">
          <TemplateEditTab key={template.id} template={template} onUnsaved={setUnsaved} />
        </TabsContent>
      </Tabs>

      <ConfirmDialog
        open={showDeleteConfirm}
        onOpenChange={setShowDeleteConfirm}
        title="Delete template"
        description={`Are you sure you want to delete "${template.name}"? This action cannot be undone.`}
        onConfirm={() => {
          deleteTemplate.mutate(templateId, {
            onSuccess: () => {
              toast.success("Template deleted");
              navigate({ to: "/templates", ignoreBlocker: true });
            },
            onError: () => toast.error("Failed to delete template"),
          });
        }}
      />
    </PageWrapper>
  );
}
