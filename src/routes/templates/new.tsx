import { needsOptions } from "@/lib/participant-fields";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { PageWrapper } from "@/components/layout/page-wrapper";
import {
  TemplateForm,
  type TemplateFormData,
} from "@/components/templates/template-form";
import { useCreateTemplate } from "@/hooks/use-templates";
import { useUnsavedChanges } from "@/hooks/use-unsaved-changes";
import { useState } from "react";
import { toast } from "sonner";

export const Route = createFileRoute("/templates/new")({
  component: NewTemplatePage,
});

function NewTemplatePage() {
  const navigate = useNavigate();
  const createTemplate = useCreateTemplate();
  const [unsaved, setUnsaved] = useState(false);
  const leaving = useUnsavedChanges(unsaved);

  const handleSubmit = async (data: TemplateFormData) => {
    try {
      const template = await createTemplate.mutateAsync({
        name: data.name,
        description: data.description || undefined,
        repo_url: data.repo_url || undefined,
        consent_text: data.consent_text || undefined,
        is_public: data.is_public,
        groups: data.groups.map((g, i) => ({
          id: g.key,
          name: g.name,
          sort_order: i,
        })),
        tasks: data.tasks
          .filter((t) => t.name.trim())
          .map((t, i) => ({
            id: t.key,
            group_id: t.group_key || null,
            name: t.name,
            description: t.description || null,
            optimal_time_seconds: t.optimal_time_seconds
              ? parseInt(t.optimal_time_seconds)
              : null,
            optimal_actions: t.optimal_actions
              ? parseInt(t.optimal_actions)
              : null,
            is_practice: t.is_practice,
            sort_order: i,
            task_questions: t.task_questions
              .filter((q) => q.question_text.trim())
              .map((q, qi) => ({
                question_text: q.question_text,
                question_type: q.question_type,
                answer_timing: q.answer_timing,
                options: q.options.length > 0 ? q.options.filter((o) => o.trim()) : null,
                rating_min: q.question_type === "rating" && q.rating_min ? parseInt(q.rating_min) : null,
                rating_max: q.question_type === "rating" && q.rating_max ? parseInt(q.rating_max) : null,
                sort_order: qi,
              })),
          })),
        error_types: data.error_types
          .filter((e) => e.code.trim() && e.label.trim())
          .map((e) => ({ code: e.code, label: e.label })),
        questions: data.questions
          .filter((q) => q.question_text.trim())
          .map((q, i) => ({ question_text: q.question_text, sort_order: i })),
        participant_fields: data.participant_fields
          .filter((f) => f.label.trim())
          .map((f, i) => ({
            label: f.label.trim(),
            field_type: f.field_type,
            options:
              needsOptions(f.field_type) && f.options.length > 0
                ? f.options
                : null,
            rating_min: f.rating_min,
            rating_max: f.rating_max,
            sort_order: i,
          })),
        instruments: data.instruments,
        custom_instruments: data.custom_instruments.map(({ key, ...q }, i) => ({
          ...q,
          id: key,
          sort_order: i,
        })),
      });
      toast.success("Template created");
      navigate({
        to: "/templates/$templateId",
        params: { templateId: template.id },
        // It is saved, and the form learns that only after this.
        ignoreBlocker: true,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : (err as any)?.message ?? "Unknown error";
      console.error("Template create failed:", err);
      toast.error(`Failed to create template: ${msg}`);
      // So that the form still counts as unsaved.
      throw err;
    }
  };

  return (
    <PageWrapper help="templates" title="New Template" description="Create a usability test template">
      <TemplateForm onSubmit={handleSubmit} submitLabel="Create Template" onUnsaved={setUnsaved} />
      {leaving}
    </PageWrapper>
  );
}
