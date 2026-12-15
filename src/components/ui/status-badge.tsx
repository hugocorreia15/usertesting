import { cn } from "@/lib/utils";
import type { SessionStatus } from "@/lib/constants";

const LOOK: Record<SessionStatus, { label: string; className: string }> = {
  planned: { label: "Planned", className: "bg-waiting-soft text-waiting" },
  in_progress: { label: "In progress", className: "bg-running-soft text-running" },
  completed: { label: "Completed", className: "bg-good-soft text-good" },
};

/** The state of a session, said and coloured the same everywhere. */
export function StatusBadge({ status, className }: { status: string; className?: string }) {
  const look = LOOK[status as SessionStatus] ?? { label: status, className: LOOK.planned.className };
  return (
    <span
      className={cn(
        "inline-flex h-[26px] shrink-0 items-center gap-[7px] whitespace-nowrap rounded-full pl-[9px] pr-[11px] text-[13px] font-semibold",
        look.className,
        className,
      )}
    >
      <span aria-hidden="true" className="size-[7px] rounded-full bg-current" />
      {look.label}
    </span>
  );
}
