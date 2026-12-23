import { needsOptions } from "@/lib/participant-fields";
import {
  TemplateForm,
  type TemplateFormData,
} from "@/components/templates/template-form";
import { useUpdateTemplate } from "@/hooks/use-templates";
import { useMyOrgs } from "@/hooks/use-orgs";
import { useAnswerCounts } from "@/hooks/use-answer-counts";
import type { TemplateWithRelations } from "@/types";
import { toast } from "sonner";

interface TemplateEditTabProps {
  template: TemplateWithRelations;
}

export function TemplateEditTab({ template }: TemplateEditTabProps) {
  const updateTemplate = useUpdateTemplate();
  // An organization sets a consent text every team starts from; the builder
  // offers it rather than making each team retype it.
  const { data: orgs } = useMyOrgs();
  // What each question and error type is holding, so removing one can say what
  // it would destroy rather than doing it silently.
  const { data: answerCounts } = useAnswerCounts(template.id);
  const orgDefault = orgs?.find((o) => o.id === template.org_id)?.default_consent_text;

  const handleSubmit = async (
    data: TemplateFormData,
    edited: { ownQuestionnaires: boolean },
  ) => {
    try {
      const renamed = await updateTemplate.mutateAsync({
        id: template.id,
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
                // The key is the row's database id for a question already in
                // the template. Dropping it here is what made the save delete
                // and recreate the question, taking every answer with it.
                id: q.key,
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
          .map((e) => ({ id: e.key, code: e.code, label: e.label })),
        questions: data.questions
          .filter((q) => q.question_text.trim())
          .map((q, i) => ({
            id: q.key,
            question_text: q.question_text,
            sort_order: i,
          })),
        participant_fields: data.participant_fields
          .filter((f) => f.label.trim())
          .map((f, i) => ({
            id: f.key,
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
        // Left out, they stay as they are: a form opened before somebody else
        // changed them must not undo the change.
        ...(edited.ownQuestionnaires && {
          custom_instruments: data.custom_instruments.map(({ key, ...q }, i) => ({
            ...q,
            id: key,
            sort_order: i,
          })),
        }),
      });
      toast.success("Template updated");
      return renamed;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : (err as any)?.message ?? "Unknown error";
      console.error("Template update failed:", err);
      toast.error(`Failed to update template: ${msg}`);
      // So that the form still counts as unsaved.
      throw err;
    }
  };

  return (
    <TemplateForm
      initial={template}
      onSubmit={handleSubmit}
      submitLabel="Save Changes"
      orgDefault={orgDefault}
      answerCounts={answerCounts}
    />
  );
}
