import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ConsentBuilderDialog } from "@/components/templates/consent-builder-dialog";
import { consentGaps } from "@/lib/consent-clauses";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  TaskListEditor,
  type TaskItem,
  type TaskGroupItem,
} from "@/components/templates/task-list-editor";
import {
  ErrorTypeEditor,
  type ErrorTypeItem,
} from "@/components/templates/error-type-editor";
import {
  QuestionEditor,
  type QuestionItem,
} from "@/components/templates/question-editor";
import {
  ParticipantFieldEditor,
  type ParticipantFieldItem,
} from "@/components/templates/participant-field-editor";
import {
  CustomInstrumentList,
  type CustomInstrumentItem,
} from "@/components/templates/custom-instrument-editor";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";
import { INSTRUMENT_KEYS, INSTRUMENTS, SUS_KEY } from "@/lib/instruments";
import { activeOnly } from "@/lib/active-protocol";
import { normalizeDefinition, validateDefinition } from "@/lib/custom-instruments";
import type { TemplateWithRelations, TemplateTaskWithQuestions } from "@/types";
import { toast } from "sonner";

interface TemplateFormProps {
  initial?: TemplateWithRelations;
  /**
   * Rejects when nothing was saved, or not all of it, after telling the person.
   * `ownQuestionnaires` says whether that section was edited since the form
   * opened or was last saved. Resolves with the new ids of the questionnaires
   * that were saved under another one.
   */
  onSubmit: (
    data: TemplateFormData,
    edited: { ownQuestionnaires: boolean },
  ) => Promise<ReadonlyMap<string, string> | void>;
  submitLabel: string;
  /** The organization's default consent text, offered in the builder. */
  orgDefault?: string | null;
  /**
   * How many participant records each question or error type holds. Removing
   * one deletes them, so the editors warn before letting it happen.
   */
  answerCounts?: Map<string, number>;
  /** Told whether the form holds something that is not saved, and no when it goes. */
  onUnsaved?: (unsaved: boolean) => void;
}

export interface TemplateFormData {
  name: string;
  description: string;
  repo_url: string;
  is_public: boolean;
  groups: TaskGroupItem[];
  tasks: TaskItem[];
  error_types: ErrorTypeItem[];
  questions: QuestionItem[];
  participant_fields: ParticipantFieldItem[];
  instruments: string[];
  /** The questionnaires the evaluator wrote. A stored one has its id as key. */
  custom_instruments: CustomInstrumentItem[];
  consent_text: string;
}

/** As they would be stored, so that a field typed in and cleared is no edit. */
const asStored = (questionnaires: CustomInstrumentItem[]) =>
  JSON.stringify(
    questionnaires.map((q) => ({ key: q.key, ...normalizeDefinition(q) })),
  );

const SECTION_IDS = [
  "basics",
  "tasks",
  "errors",
  "interview",
  "participant",
  "questionnaires",
] as const;
type SectionId = (typeof SECTION_IDS)[number];

export function TemplateForm({
  initial,
  onSubmit,
  submitLabel,
  orgDefault,
  answerCounts,
  onUnsaved,
}: TemplateFormProps) {
  const [name, setName] = useState(initial?.name ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [repoUrl, setRepoUrl] = useState(initial?.repo_url ?? "");
  const [consentText, setConsentText] = useState(initial?.consent_text ?? "");

  // Build a group_id → group_key lookup from initial data
  const [taskGroups, setTaskGroups] = useState<TaskGroupItem[]>(() => {
    if (!initial?.task_groups) return [];
    return initial.task_groups
      .sort((a, b) => a.sort_order - b.sort_order)
      .map((g) => ({
        key: g.id,
        name: g.name,
        sort_order: g.sort_order,
      }));
  });

  const [tasks, setTasks] = useState<TaskItem[]>(() => {
    if (!initial?.template_tasks) return [];
    return initial.template_tasks.map((t) => {
      const twq = t as TemplateTaskWithQuestions;
      return {
        key: t.id,
        name: t.name,
        description: t.description ?? "",
        group_key: t.group_id ?? "",
        optimal_time_seconds: t.optimal_time_seconds?.toString() ?? "",
        optimal_actions: t.optimal_actions?.toString() ?? "",
        is_practice: t.is_practice ?? false,
        sort_order: t.sort_order,
        task_questions: (twq.task_questions ?? [])
          .sort((a, b) => a.sort_order - b.sort_order)
          .map((q) => ({
            key: q.id,
            question_text: q.question_text,
            question_type: q.question_type,
            answer_timing: q.answer_timing ?? "after",
            options: (q.options as string[]) ?? [],
            rating_min: q.rating_min?.toString() ?? "1",
            rating_max: q.rating_max?.toString() ?? "5",
            sort_order: q.sort_order,
          })),
      };
    });
  });

  const [errorTypes, setErrorTypes] = useState<ErrorTypeItem[]>(
    initial?.template_error_types.map((e) => ({
      key: e.id,
      code: e.code,
      label: e.label,
    })) ?? [],
  );
  const [questions, setQuestions] = useState<QuestionItem[]>(
    initial?.template_questions.map((q) => ({
      key: q.id,
      question_text: q.question_text,
      sort_order: q.sort_order,
    })) ?? [],
  );
  const [participantFields, setParticipantFields] = useState<
    ParticipantFieldItem[]
  >(
    [...(initial?.template_participant_fields ?? [])]
      .sort((a, b) => a.sort_order - b.sort_order)
      .map((f) => ({
        key: f.id,
        label: f.label,
        field_type: f.field_type,
        options: (f.options as string[]) ?? [],
        rating_min: f.rating_min ?? 1,
        rating_max: f.rating_max ?? 5,
        sort_order: f.sort_order,
      })),
  );
  const [isPublic, setIsPublic] = useState(initial?.is_public ?? false);
  const [instruments, setInstruments] = useState<string[]>(
    initial?.instruments ?? [],
  );
  const [ownQuestionnaires, setOwnQuestionnaires] = useState<
    CustomInstrumentItem[]
  >(() =>
    activeOnly(initial?.custom_instruments)
      .sort((a, b) => a.sort_order - b.sort_order)
      .map(
        ({
          id,
          template_id: _template,
          sort_order: _order,
          revision: _revision,
          archived_at: _archived,
          superseded_by: _superseded,
          created_at: _created,
          ...definition
        }) => ({ ...definition, key: id }),
      ),
  );
  // A save can store a questionnaire under a new id. The key stays as it was,
  // so that the card stays open, and the id is kept here.
  const [storedIds, setStoredIds] = useState<Record<string, string>>({});
  const idOf = (key: string) => storedIds[key] ?? key;
  const [saving, setSaving] = useState(false);
  const [section, setSection] = useState<SectionId>("basics");
  // The questionnaire a save was last refused for. A new object each time, so
  // that the same one is shown again.
  const [refused, setRefused] = useState<{ key: string }>();

  const formData: TemplateFormData = {
    name,
    description,
    repo_url: repoUrl.trim(),
    is_public: isPublic,
    groups: taskGroups,
    tasks,
    error_types: errorTypes,
    questions,
    participant_fields: participantFields,
    instruments,
    custom_instruments: ownQuestionnaires,
    consent_text: consentText,
  };

  // Compared against the form as it loaded, so the save bar can say whether
  // there is anything to save. Re-baselined after a successful save. After a
  // failed one, which may have saved a part, nothing matches until one succeeds.
  const questionnaires = asStored(ownQuestionnaires);
  const snapshot = JSON.stringify({
    ...formData,
    custom_instruments: questionnaires,
  });
  const [savedSnapshot, setSavedSnapshot] = useState(snapshot);
  const dirty = snapshot !== savedSnapshot;
  useEffect(() => {
    onUnsaved?.(dirty);
    return () => onUnsaved?.(false);
  }, [dirty, onUnsaved]);
  const [savedQuestionnaires, setSavedQuestionnaires] =
    useState(questionnaires);
  const questionnairesEdited = questionnaires !== savedQuestionnaires;

  const sections: { id: SectionId; label: string; count?: number }[] = [
    { id: "basics", label: "Basics" },
    { id: "tasks", label: "Tasks", count: tasks.length },
    { id: "errors", label: "Error Types", count: errorTypes.length },
    { id: "interview", label: "Interview", count: questions.length },
    {
      id: "participant",
      label: "Participant Fields",
      count: participantFields.length,
    },
    {
      id: "questionnaires",
      label: "Questionnaires",
      count: instruments.length + ownQuestionnaires.length,
    },
  ];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      // The name lives on Basics, which may not be the open section.
      setSection("basics");
      toast.error("Template name is required");
      return;
    }
    // An untouched section is not sent, so it cannot hold up another change.
    for (const questionnaire of questionnairesEdited ? ownQuestionnaires : []) {
      const [issue] = validateDefinition(questionnaire);
      if (!issue) continue;
      const called = questionnaire.name.trim();
      setSection("questionnaires");
      setRefused({ key: questionnaire.key });
      toast.error(
        `${called ? `"${called}"` : "A questionnaire without a name"} is not ready to save: ${issue.message}`,
      );
      return;
    }
    setSaving(true);
    try {
      const renamed = await onSubmit(
        {
          ...formData,
          custom_instruments: ownQuestionnaires.map((q) => ({
            ...q,
            key: idOf(q.key),
          })),
        },
        { ownQuestionnaires: questionnairesEdited },
      );
      if (renamed?.size) {
        setStoredIds((ids) => ({
          ...ids,
          ...Object.fromEntries(
            ownQuestionnaires.flatMap(({ key }) => {
              const id = renamed.get(idOf(key));
              return id ? [[key, id]] : [];
            }),
          ),
        }));
      }
      setSavedSnapshot(snapshot);
      setSavedQuestionnaires(questionnaires);
    } catch (error) {
      // onSubmit has told the person why.
      console.error("Template save failed:", error);
      setSavedSnapshot("");
      if (questionnairesEdited) setSavedQuestionnaires("");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4 pb-4">
      <Tabs
        value={section}
        onValueChange={(v) => {
          setSection(v as SectionId);
          // Coming back to the section later moves the focus nowhere.
          setRefused(undefined);
        }}
        className="space-y-4"
      >
        {/* Pill styling keeps this readable as sub-navigation rather than
            competing with the template's own tab row above it. */}
        <TabsList className="!h-auto w-full flex-wrap justify-start gap-1 rounded-full bg-muted p-1.5">
          {sections.map((s) => (
            <TabsTrigger
              key={s.id}
              value={s.id}
              className="gap-1.5 rounded-full px-3.5 py-1.5 text-sm"
            >
              {s.label}
              {s.count !== undefined && s.count > 0 && (
                <span className="rounded-full bg-primary/10 px-1.5 text-xs font-semibold text-primary">
                  {s.count}
                </span>
              )}
            </TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value="basics">
          <Card>
            <CardHeader>
              <CardTitle>Basic Info</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="name">Template Name</Label>
                <Input
                  id="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. E-commerce Checkout Test"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="description">Description</Label>
                <Textarea
                  id="description"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Describe the purpose of this test"
                  rows={3}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="repo_url">Repository URL (optional)</Label>
                <Input
                  id="repo_url"
                  type="url"
                  value={repoUrl}
                  onChange={(e) => setRepoUrl(e.target.value)}
                  placeholder="https://github.com/org/project"
                />
                <p className="text-xs text-muted-foreground">
                  With a GitHub address, problems from an inspection or a test can be opened as issues there.
                </p>
              </div>
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Label htmlFor="consent_text">Consent text (optional)</Label>
                  <ConsentBuilderDialog
                    value={consentText}
                    onApply={setConsentText}
                    orgDefault={orgDefault}
                  />
                </div>
                <Textarea
                  id="consent_text"
                  value={consentText}
                  onChange={(e) => setConsentText(e.target.value)}
                  placeholder="What participants are told before they take part: purpose, what is recorded, how data is stored, that they can withdraw."
                  rows={5}
                />
                {consentGaps(consentText).length > 0 && consentText.trim() && (
                  <p className="text-xs text-amber-700 dark:text-amber-400">
                    This text is missing something participants usually need:{" "}
                    {consentGaps(consentText).join(", ")}.
                  </p>
                )}
                <p className="text-xs text-muted-foreground">
                  Shown on the join form before any data is collected, with a
                  required checkbox. Each session keeps the exact text its
                  participant accepted, so an edit here applies to new sessions
                  only. Leave empty for no consent step.
                </p>
              </div>
              <div className="flex items-center justify-between gap-3 rounded-md border px-4 py-3">
                <div className="space-y-0.5">
                  <Label htmlFor="is_public">Visibility</Label>
                  <p className="text-sm text-muted-foreground">
                    {isPublic
                      ? "Anyone can view this template"
                      : "Only you can view this template"}
                  </p>
                </div>
                <Button
                  id="is_public"
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setIsPublic(!isPublic)}
                >
                  <Badge
                    variant={isPublic ? "default" : "outline"}
                    className="pointer-events-none"
                  >
                    {isPublic ? "Public" : "Private"}
                  </Badge>
                </Button>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="tasks">
          <Card>
            <CardHeader>
              <CardTitle>Tasks</CardTitle>
            </CardHeader>
            <CardContent>
              <TaskListEditor
                groups={taskGroups}
                onGroupsChange={setTaskGroups}
                tasks={tasks}
                onChange={setTasks}
                answerCounts={answerCounts}
              />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="errors">
          <Card>
            <CardHeader>
              <CardTitle>Error Types</CardTitle>
            </CardHeader>
            <CardContent>
              <ErrorTypeEditor
                items={errorTypes}
                onChange={setErrorTypes}
                answerCounts={answerCounts}
              />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="interview">
          <Card>
            <CardHeader>
              <CardTitle>Interview Questions</CardTitle>
            </CardHeader>
            <CardContent>
              <QuestionEditor
                items={questions}
                onChange={setQuestions}
                answerCounts={answerCounts}
              />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="participant">
          <Card>
            <CardHeader>
              <CardTitle>Participant Fields</CardTitle>
            </CardHeader>
            <CardContent>
              <ParticipantFieldEditor
                items={participantFields}
                onChange={setParticipantFields}
              />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="questionnaires">
          <Card>
            <CardHeader>
              <CardTitle>Questionnaires</CardTitle>
            </CardHeader>
            <CardContent className="space-y-8">
              <div className="space-y-3">
                <h2 className="text-sm font-medium">Validated questionnaires</h2>
                {/* The labels are relative: a checkbox in a form brings a hidden
                    input, placed absolutely, that would otherwise lengthen the page. */}
                <p className="text-sm text-muted-foreground">
                  Standardized instruments the participant answers at the end of a
                  session.
                </p>
                <label className="relative flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={instruments.includes(SUS_KEY)}
                    onCheckedChange={(checked) =>
                      setInstruments((prev) =>
                        checked
                          ? [...prev, SUS_KEY]
                          : prev.filter((k) => k !== SUS_KEY),
                      )
                    }
                  />
                  SUS — System Usability Scale
                  <span className="text-xs text-muted-foreground">
                    — perceived usability, 10 items
                  </span>
                </label>
                {INSTRUMENT_KEYS.map((key) => (
                  <label key={key} className="relative flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={instruments.includes(key)}
                      onCheckedChange={(checked) =>
                        setInstruments((prev) =>
                          checked ? [...prev, key] : prev.filter((k) => k !== key),
                        )
                      }
                    />
                    {INSTRUMENTS[key].name}
                    <span className="text-xs text-muted-foreground">
                      {key === "nasa_tlx"
                        ? "— perceived workload, 6 subscales"
                        : "— UX pragmatic/hedonic quality, 8 items"}
                    </span>
                  </label>
                ))}
              </div>
              <CustomInstrumentList
                items={ownQuestionnaires}
                onChange={setOwnQuestionnaires}
                reveal={refused}
                answerCounts={
                  new Map(
                    ownQuestionnaires.map(({ key }) => [
                      key,
                      answerCounts?.get(idOf(key)) ?? 0,
                    ]),
                  )
                }
              />
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Save stays reachable from every section instead of living under the
          full task list. */}
      <div className="sticky bottom-0 -mx-1 flex items-center justify-between gap-3 border-t bg-background px-1 py-3">
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          {dirty ? (
            <>
              <span
                aria-hidden
                className="h-2 w-2 rounded-full bg-amber-500"
              />
              Unsaved changes
            </>
          ) : (
            "All changes saved"
          )}
        </p>
        <Button type="submit" disabled={saving}>
          {saving ? "Saving..." : submitLabel}
        </Button>
      </div>
    </form>
  );
}
