import type { ReactNode } from "react";
import { HelpButton } from "@/components/help/help-button";
import type { HelpAnchor } from "@/lib/help-anchors";

export function PageWrapper({
  title,
  description,
  actions,
  help,
  children,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  /** Help section for this page, shown as a question mark beside the title. */
  help?: HelpAnchor;
  children: ReactNode;
}) {
  return (
    <div className="mx-auto max-w-6xl animate-arrive space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <h1 className="text-balance break-words text-[1.9375rem] font-bold leading-[1.1] tracking-[-0.01em]">
              {title}
            </h1>
            {help && <HelpButton section={help} />}
          </div>
          {description && <div className="mt-1.5 text-muted-foreground">{description}</div>}
        </div>
        {actions && <div className="flex flex-wrap gap-2.5 sm:shrink-0">{actions}</div>}
      </div>
      {children}
    </div>
  );
}
