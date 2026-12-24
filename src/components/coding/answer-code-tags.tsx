import { useRef } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useTagAnswer, useUntagAnswer } from "@/hooks/use-codes";
import type { TemplateCode, AnswerCode } from "@/types";
import type { Proposal } from "@/hooks/use-code-suggestions";
import { Check, Tags, X } from "lucide-react";
import { toast } from "sonner";

interface AnswerCodeTagsProps {
  templateId: string;
  sessionId: string;
  codes: TemplateCode[];
  /** every tag row loaded for this session */
  answerCodes: AnswerCode[];
  /** which answer this row tags */
  answerRef:
    | { task_question_answer_id: string }
    | { interview_answer_id: string };
  /** Codes a model proposed for this answer, waiting for a person. */
  proposals?: Proposal[];
  /** Takes a proposal off the page, accepted or not. */
  onDecided?: (codeId: string) => void;
}

export function AnswerCodeTags({
  templateId,
  sessionId,
  codes,
  answerCodes,
  answerRef,
  proposals = [],
  onDecided,
}: AnswerCodeTagsProps) {
  const tagAnswer = useTagAnswer();
  const untagAnswer = useUntagAnswer();
  const menuButton = useRef<HTMLButtonElement>(null);

  const matches = (ac: AnswerCode) =>
    "task_question_answer_id" in answerRef
      ? ac.task_question_answer_id === answerRef.task_question_answer_id
      : ac.interview_answer_id === answerRef.interview_answer_id;

  const tags = answerCodes.filter(matches);
  const codeById = new Map(codes.map((c) => [c.id, c]));

  const toggle = (codeId: string) => {
    const existing = tags.find((t) => t.code_id === codeId);
    if (existing) {
      untagAnswer.mutate(
        {
          answer_code_id: existing.id,
          session_id: sessionId,
          template_id: templateId,
        },
        { onError: () => toast.error("Failed to remove code") },
      );
    } else {
      // Picking a proposed code from the menu accepts the proposal.
      const proposal = proposals.find((p) => p.codeId === codeId);
      tagAnswer.mutate(
        {
          code_id: codeId,
          session_id: sessionId,
          template_id: templateId,
          ref: answerRef,
          suggested_by: proposal?.model,
        },
        {
          onSuccess: () => proposal && onDecided?.(codeId),
          onError: () => toast.error("Failed to tag answer"),
        },
      );
    }
  };

  if (codes.length === 0) return null;

  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5">
      {tags.map((t) => {
        const code = codeById.get(t.code_id);
        if (!code) return null;
        return (
          <Badge
            key={t.id}
            variant="outline"
            className="gap-1 text-xs"
            style={{ borderColor: code.color, color: code.color }}
          >
            <span
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: code.color }}
            />
            {code.code}
            {t.suggested_by && (
              <span className="font-normal text-muted-foreground" title={`Suggested by ${t.suggested_by}`}>
                suggested
              </span>
            )}
          </Badge>
        );
      })}
      {proposals.map(({ codeId }) => {
        const code = codeById.get(codeId);
        if (!code) return null;
        // The buttons leave with the proposal, so the focus goes to the menu.
        const decide = (act: () => void) => () => {
          menuButton.current?.focus();
          act();
        };
        return (
          <span
            key={codeId}
            role="group"
            aria-label={`Suggested code ${code.code}`}
            title={code.description ?? undefined}
            className="inline-flex items-center rounded-full border border-dashed pl-2.5 text-xs font-medium"
            style={{ borderColor: code.color }}
          >
            <span aria-hidden className="mr-1 h-2 w-2 rounded-full" style={{ backgroundColor: code.color }} />
            {code.code}?
            <Button
              variant="ghost"
              size="icon"
              className="ml-1 h-7 w-7 rounded-full"
              aria-label={`Accept ${code.code}`}
              disabled={tagAnswer.isPending}
              onClick={decide(() => toggle(codeId))}
            >
              <Check className="h-3.5 w-3.5" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7 rounded-full"
              aria-label={`Dismiss ${code.code}`}
              disabled={tagAnswer.isPending}
              onClick={decide(() => onDecided?.(codeId))}
            >
              <X className="h-3.5 w-3.5" />
            </Button>
          </span>
        );
      })}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            ref={menuButton}
            variant="ghost"
            size="sm"
            className="h-6 px-2 text-xs text-muted-foreground"
          >
            <Tags className="mr-1 h-3 w-3" />
            {tags.length === 0 ? "Add codes" : "Edit"}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-64">
          <DropdownMenuLabel>Codes</DropdownMenuLabel>
          <DropdownMenuSeparator />
          {codes.map((c) => (
            <DropdownMenuCheckboxItem
              key={c.id}
              checked={tags.some((t) => t.code_id === c.id)}
              onCheckedChange={() => toggle(c.id)}
              onSelect={(e) => e.preventDefault()}
            >
              <span className="flex items-center gap-2">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: c.color }}
                />
                <span>
                  {c.code}
                  {c.description && (
                    <span className="block text-xs text-muted-foreground">
                      {c.description}
                    </span>
                  )}
                </span>
              </span>
            </DropdownMenuCheckboxItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
