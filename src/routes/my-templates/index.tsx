import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { activeProtocol } from "@/lib/active-protocol";
import { useState } from "react";
import { PageWrapper } from "@/components/layout/page-wrapper";
import { TemplatePages } from "@/components/layout/page-switch";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { FirstStepsTemplatesEmpty } from "@/components/templates/first-steps-templates-empty";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useMyTemplates, useDeleteTemplate } from "@/hooks/use-templates";
import { fetchSessionsWithRelations } from "@/hooks/use-sessions";
import { Separator } from "@/components/ui/separator";
import { Plus, Trash2, Pencil, CalendarDays, FileText, Download, FileBarChart, ExternalLink } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { exportFailure, loadExport } from "@/lib/load-export";
import type { TemplateWithRelations } from "@/types";

export const Route = createFileRoute("/my-templates/")({
  component: MyTemplatesPage,
});

function MyTemplatesPage() {
  const { data: templates, isLoading } = useMyTemplates();
  const deleteTemplate = useDeleteTemplate();
  const navigate = useNavigate();
  const [previewTemplate, setPreviewTemplate] = useState<any>(null);
  const [deleteTarget, setDeleteTarget] = useState<any>(null);
  const [exporting, setExporting] = useState(false);
  const [exportingReport, setExportingReport] = useState(false);

  return (
    <PageWrapper help="templates"
      title="Templates"
      description="Templates you've created"
      actions={
        <Button asChild>
          <Link to="/templates/new">
            <Plus className="mr-2 h-4 w-4" />
            New Template
          </Link>
        </Button>
      }
    >
      <TemplatePages />
      {isLoading && <p className="text-muted-foreground">Loading...</p>}
      {templates?.length === 0 && <FirstStepsTemplatesEmpty />}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {templates?.map((t) => (
          <Card
            key={t.id}
            className="group cursor-pointer transition-all duration-200 hover:bg-card-hover hover:-translate-y-0.5"
            onClick={() => setPreviewTemplate(t)}
          >
            <CardHeader>
              <CardTitle className="text-base">{t.name}</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="line-clamp-2 text-sm text-muted-foreground">
                {t.description || "No description"}
              </p>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-x-2 gap-y-3">
                <div className="flex min-w-0 flex-wrap gap-2">
                  <Badge variant="secondary">
                    {new Date(t.created_at).toLocaleDateString()}
                  </Badge>
                  <Badge variant={t.is_public ? "default" : "outline"}>
                    {t.is_public ? "Public" : "Private"}
                  </Badge>
                </div>
                <div className="-my-2 -mr-2 ml-auto flex shrink-0 gap-1 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 pointer-coarse:opacity-100">
                  <Button tooltip="Open template"
                    variant="ghost"
                    size="icon"
                    onClick={(e) => {
                      e.stopPropagation();
                      navigate({
                        to: "/templates/$templateId",
                        params: { templateId: t.id },
                      });
                    }}
                  >
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button tooltip="Delete template"
                    variant="ghost"
                    size="icon"
                    onClick={(e) => {
                      e.stopPropagation();
                      setDeleteTarget(t);
                    }}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Dialog
        open={!!previewTemplate}
        onOpenChange={(open) => !open && setPreviewTemplate(null)}
      >
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10">
                <FileText className="h-5 w-5 text-primary" />
              </div>
              <div>
                <DialogTitle>{previewTemplate?.name}</DialogTitle>
              </div>
            </div>
          </DialogHeader>
          <Separator />
          <div className="space-y-3">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Description
              </p>
              <p className="mt-1 text-sm text-foreground">
                {previewTemplate?.description || "No description"}
              </p>
            </div>
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <CalendarDays className="h-4 w-4" />
              Created{" "}
              {previewTemplate &&
                new Date(previewTemplate.created_at).toLocaleDateString()}
            </div>
          </div>
          <Separator />
          <DialogFooter>
            <div className="flex w-full items-center justify-between">
              <div className="flex gap-2">
                <Button
                  size="sm"
                  onClick={() => {
                    setPreviewTemplate(null);
                    navigate({
                      to: "/templates/$templateId",
                      params: { templateId: previewTemplate.id },
                    });
                  }}
                >
                  <ExternalLink className="mr-2 h-4 w-4" />
                  Open
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={exporting}
                  onClick={async () => {
                    setExporting(true);
                    try {
                      const { data, error } = await supabase
                        .from("templates")
                        .select("*, template_tasks(*), template_error_types(*), template_questions(*), custom_instruments(*)")
                        .eq("id", previewTemplate.id)
                        .single();
                      if (error) throw error;
                      // The protocol sheet documents the protocol as it stands,
                      // so archived questions are left out. The report below
                      // keeps them, because participants answered them.
                      const full = activeProtocol(data as TemplateWithRelations);
                      full.template_tasks.sort((a, b) => a.sort_order - b.sort_order);
                      full.template_questions.sort((a, b) => a.sort_order - b.sort_order);
                      const { exportTemplatePdf } = await loadExport(() => import("@/lib/export-template-pdf"));
                      await exportTemplatePdf(full);
                    } catch (e) {
                      toast.error(exportFailure(e, "Failed to export PDF"));
                    } finally {
                      setExporting(false);
                    }
                  }}
                >
                  <Download className="mr-2 h-4 w-4" />
                  {exporting ? "Exporting..." : "Export PDF"}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={exportingReport}
                  onClick={async () => {
                    setExportingReport(true);
                    try {
                      const { data: tplData, error: tplError } = await supabase
                        .from("templates")
                        .select("*, template_tasks(*), template_error_types(*), template_questions(*)")
                        .eq("id", previewTemplate.id)
                        .single();
                      if (tplError) throw tplError;
                      const full = tplData as TemplateWithRelations;
                      full.template_tasks.sort((a, b) => a.sort_order - b.sort_order);
                      full.template_questions.sort((a, b) => a.sort_order - b.sort_order);

                      const sessions = await fetchSessionsWithRelations(previewTemplate.id);
                      if (sessions.length === 0) {
                        toast.info("No sessions to export");
                        return;
                      }
                      const { exportReportPdf } = await loadExport(() => import("@/lib/export-report-pdf"));
                      await exportReportPdf(full, sessions);
                    } catch (e) {
                      toast.error(exportFailure(e, "Failed to export report"));
                    } finally {
                      setExportingReport(false);
                    }
                  }}
                >
                  <FileBarChart className="mr-2 h-4 w-4" />
                  {exportingReport ? "Exporting..." : "Export Report"}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="hover:border-destructive hover:bg-destructive hover:text-destructive-foreground"
                  onClick={() => {
                    setPreviewTemplate(null);
                    setDeleteTarget(previewTemplate);
                  }}
                >
                  <Trash2 className="mr-2 h-4 w-4" />
                  Delete
                </Button>
              </div>
              <DialogClose asChild>
                <Button variant="ghost" size="sm">
                  Close
                </Button>
              </DialogClose>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="Delete template"
        description={`Are you sure you want to delete "${deleteTarget?.name}"? This action cannot be undone.`}
        onConfirm={() => {
          deleteTemplate.mutate(deleteTarget.id, {
            onSuccess: () => toast.success("Template deleted"),
            onError: () => toast.error("Failed to delete template"),
          });
        }}
      />
    </PageWrapper>
  );
}
