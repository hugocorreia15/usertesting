import { useState } from "react";
import { StatusBadge } from "@/components/ui/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ConsentRecord } from "@/components/sessions/consent-record";
import {
  Tooltip as HoverTip,
  TooltipContent as HoverTipContent,
  TooltipTrigger as HoverTipTrigger,
} from "@/components/ui/tooltip";
import { Check, Copy } from "lucide-react";
import type { TestSessionWithRelations } from "@/types";

/** The session's badges (status, pilot, consent, times, task order) and its notes. */
export function SessionFacts({ session }: { session: TestSessionWithRelations }) {
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <StatusBadge status={session.status} />
        {session.is_pilot && (
          <HoverTip>
            <HoverTipTrigger asChild>
              <Badge variant="outline" tabIndex={0} className="cursor-help">
                Pilot
              </Badge>
            </HoverTipTrigger>
            <HoverTipContent>
              Run before the protocol was approved, so it is left out of this
              template's analytics and report.
            </HoverTipContent>
          </HoverTip>
        )}
        <ConsentRecord key={session.id} session={session} />
        {session.started_at && (
          <Badge variant="outline">
            Started: {new Date(session.started_at).toLocaleString()}
          </Badge>
        )}
        {session.completed_at && (
          <Badge variant="outline">
            Completed: {new Date(session.completed_at).toLocaleString()}
          </Badge>
        )}
        {session.task_order_strategy && session.task_order_strategy !== "fixed" && (
          <Badge variant="outline">
            Task order:{" "}
            {session.task_order_strategy === "shuffled"
              ? "shuffled"
              : "Latin square"}
          </Badge>
        )}
      </div>

      {session.notes && (
        <p className="mb-4 whitespace-pre-wrap rounded-xl border bg-card px-5 py-4 text-sm">
          <b>Notes:</b> {session.notes}
        </p>
      )}
    </>
  );
}

export function JoinCodeBanner({ joinCode }: { joinCode: string }) {
  const [copied, setCopied] = useState(false);
  const joinUrl = `${window.location.origin}/join/${joinCode}`;

  const handleCopy = async () => {
    await navigator.clipboard.writeText(joinUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <Card className="border-primary/30">
      <CardContent className="flex items-center gap-3 py-3">
        <div className="flex-1">
          <p className="text-xs font-medium text-muted-foreground">
            Participant Join Link
          </p>
          <p className="text-sm font-mono truncate">{joinUrl}</p>
        </div>
        <Button variant="outline" size="sm" onClick={handleCopy}>
          {copied ? (
            <Check className="mr-1 h-3 w-3" />
          ) : (
            <Copy className="mr-1 h-3 w-3" />
          )}
          {copied ? "Copied" : "Copy"}
        </Button>
      </CardContent>
    </Card>
  );
}
