import { Button } from "@/components/ui/button";
import { RemoveWithAnswers } from "./remove-with-answers";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Plus, Trash2, X } from "lucide-react";
import { useState } from "react";
import type { AnswerTiming, QuestionType } from "@/types";

export type { QuestionType };

export interface TaskQuestionItem {
  key: string;
  question_text: string;
  question_type: QuestionType;
  /** Only a number question can be asked during the task. */
  answer_timing: AnswerTiming;
  options: string[];
  rating_min: string;
  rating_max: string;
  sort_order: number;
}

interface TaskQuestionEditorProps {
  questions: TaskQuestionItem[];
  onChange: (questions: TaskQuestionItem[]) => void;
  /** How many participant answers each question already holds, by database id. */
  answerCounts?: Map<string, number>;
}

function makeQuestion(order: number): TaskQuestionItem {
  return {
    key: crypto.randomUUID(),
    question_text: "",
    question_type: "open",
    answer_timing: "after",
    options: [],
    rating_min: "1",
    rating_max: "5",
    sort_order: order,
  };
}

const MAX_STEP_FIELDS = 20;

/** The next number after the highest "<name> <n>" already among the questions. */
function nextStepNumber(questions: TaskQuestionItem[], name: string): number {
  let highest = 0;
  for (const q of questions) {
    if (!q.question_text.startsWith(`${name} `)) continue;
    const rest = q.question_text.slice(name.length + 1);
    if (/^\d+$/.test(rest)) highest = Math.max(highest, Number(rest));
  }
  return highest + 1;
}

export function TaskQuestionEditor({
  questions,
  onChange,
  answerCounts,
}: TaskQuestionEditorProps) {
  const [stepCount, setStepCount] = useState("6");
  const [stepName, setStepName] = useState("Step");
  const count = /^\d+$/.test(stepCount) ? Number(stepCount) : 0;
  const name = stepName.trim();
  const canAddSteps = count >= 1 && count <= MAX_STEP_FIELDS && name !== "";

  const add = () => onChange([...questions, makeQuestion(questions.length)]);

  const addSteps = () => {
    if (!canAddSteps) return;
    const first = nextStepNumber(questions, name);
    const created = Array.from({ length: count }, (_, i): TaskQuestionItem => ({
      ...makeQuestion(questions.length + i),
      question_text: `${name} ${first + i}`,
      question_type: "number",
      answer_timing: "during",
    }));
    onChange([...questions, ...created]);
  };

  // The database refuses "during" on any other type, so leaving Number resets it.
  const changeType = (key: string, type: QuestionType) => {
    onChange(
      questions.map((q) =>
        q.key === key ? { ...q, question_type: type, answer_timing: "after" } : q,
      ),
    );
  };

  const update = (key: string, field: keyof TaskQuestionItem, value: any) => {
    onChange(questions.map((q) => (q.key === key ? { ...q, [field]: value } : q)));
  };

  const remove = (key: string) => onChange(questions.filter((q) => q.key !== key));

  const addOption = (key: string) => {
    onChange(
      questions.map((q) =>
        q.key === key ? { ...q, options: [...q.options, ""] } : q,
      ),
    );
  };

  const updateOption = (key: string, index: number, value: string) => {
    onChange(
      questions.map((q) =>
        q.key === key
          ? { ...q, options: q.options.map((o, i) => (i === index ? value : o)) }
          : q,
      ),
    );
  };

  const removeOption = (key: string, index: number) => {
    onChange(
      questions.map((q) =>
        q.key === key
          ? { ...q, options: q.options.filter((_, i) => i !== index) }
          : q,
      ),
    );
  };

  return (
    <div className="space-y-2 pl-6 border-l-2 border-muted">
      <p className="text-xs font-medium text-muted-foreground">Task Questions</p>
      {questions.map((q, idx) => (
        <div key={q.key} className="space-y-2 rounded-md border p-3 bg-muted/20">
          <div className="flex flex-wrap gap-2">
            <span className="mt-2 text-xs text-muted-foreground">{idx + 1}.</span>
            <Input
              placeholder="Question text"
              value={q.question_text}
              onChange={(e) => update(q.key, "question_text", e.target.value)}
              className="min-w-[10rem] flex-1"
            />
            <Select
              value={q.question_type}
              onValueChange={(v) => changeType(q.key, v as QuestionType)}
            >
              <SelectTrigger className="w-40" aria-label="Question type">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="open">Open Text</SelectItem>
                <SelectItem value="single_choice">Single Choice</SelectItem>
                <SelectItem value="multiple_choice">Multiple Choice</SelectItem>
                <SelectItem value="rating">Rating</SelectItem>
                <SelectItem value="number">Number</SelectItem>
                <SelectItem value="audio">Audio</SelectItem>
                <SelectItem value="video">Video</SelectItem>
                <SelectItem value="photo">Photo</SelectItem>
              </SelectContent>
            </Select>
            <RemoveWithAnswers
              label={q.question_text}
              // A field that was only left blank is a record of the participant,
              // not something they wrote.
              noun={q.answer_timing === "during" ? "participant record" : "answer"}
              count={answerCounts?.get(q.key) ?? 0}
              onRemove={() => remove(q.key)}
            />
          </div>

          {(q.question_type === "single_choice" || q.question_type === "multiple_choice") && (
            <div className="space-y-1 pl-5">
              {q.options.map((opt, i) => (
                <div key={i} className="flex gap-2">
                  <Input
                    placeholder={`Option ${i + 1}`}
                    value={opt}
                    onChange={(e) => updateOption(q.key, i, e.target.value)}
                    className="flex-1"
                  />
                  <Button tooltip="Remove this option" variant="ghost" size="icon" onClick={() => removeOption(q.key, i)}>
                    <X className="h-3 w-3" />
                  </Button>
                </div>
              ))}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => addOption(q.key)}
                className="text-xs"
              >
                <Plus className="mr-1 h-3 w-3" />
                Add Option
              </Button>
            </div>
          )}

          {q.question_type === "number" && (
            <div className="pl-5">
              <Select
                value={q.answer_timing}
                onValueChange={(v) => update(q.key, "answer_timing", v)}
              >
                <SelectTrigger className="w-44" aria-label="When">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="during">During the task</SelectItem>
                  <SelectItem value="after">At the end</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}

          {q.question_type === "rating" && (
            <div className="flex items-center gap-2 pl-5">
              <Input
                type="number"
                placeholder="Min"
                value={q.rating_min}
                onChange={(e) => update(q.key, "rating_min", e.target.value)}
                className="w-20"
              />
              <span className="text-sm text-muted-foreground">to</span>
              <Input
                type="number"
                placeholder="Max"
                value={q.rating_max}
                onChange={(e) => update(q.key, "rating_max", e.target.value)}
                className="w-20"
              />
            </div>
          )}
        </div>
      ))}
      <Button type="button" variant="ghost" size="sm" onClick={add} className="text-xs">
        <Plus className="mr-1 h-3 w-3" />
        Add Question
      </Button>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          aria-label="How many"
          type="number"
          min={1}
          max={MAX_STEP_FIELDS}
          value={stepCount}
          onChange={(e) => setStepCount(e.target.value)}
          className="h-8 w-20 text-xs"
        />
        <Input
          aria-label="Name"
          value={stepName}
          onChange={(e) => setStepName(e.target.value)}
          className="h-8 w-32 text-xs"
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={addSteps}
          disabled={!canAddSteps}
          className="h-8 text-xs"
        >
          Add step fields
        </Button>
      </div>
    </div>
  );
}
