import type { ReactNode } from "react";
import { Link, type LinkProps } from "@tanstack/react-router";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/** One number with its name. With `to`, it opens the page it comes from. */
export function Stat({
  label,
  to,
  ready = true,
  note,
  detail,
  children,
}: {
  label: string;
  to?: LinkProps["to"];
  /** False while the number is on its way, so that no zero is shown for it. */
  ready?: boolean;
  /** Beside the number. */
  note?: ReactNode;
  /** Under the number. */
  detail?: ReactNode;
  /** The number, or null when there is none. */
  children: ReactNode;
}) {
  const look = "block min-h-[98px] rounded-xl border bg-card px-5 py-4 shadow-sm";
  const body = (
    <>
      <span className="block text-sm text-muted-foreground">{label}</span>
      {ready ? (
        <span className="mt-1 block font-mono text-[2rem] font-bold leading-[1.2] tabular-nums">
          {children}
          {note && (
            <span className="font-sans text-[15px] font-medium text-muted-foreground"> {note}</span>
          )}
        </span>
      ) : (
        <Skeleton className="mt-2.5 h-7 w-14" />
      )}
      {ready && detail && <span className="mt-0.5 block text-xs text-muted-foreground">{detail}</span>}
    </>
  );
  if (!to) return <div className={look}>{body}</div>;
  return (
    <Link
      to={to}
      className={cn(
        look,
        "transition-colors duration-150 hover:bg-card-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
      )}
    >
      {body}
    </Link>
  );
}

/** In place of a number that does not exist, so that it is not read as one. */
export function NoNumber({ children }: { children: ReactNode }) {
  return <span className="font-sans text-base font-medium text-muted-foreground">{children}</span>;
}
