import type { ReactNode } from "react";
import { SessionTape } from "@/components/sessions/session-tape";
import { sessionGlance } from "@/lib/session-page";
import { buildTape } from "@/lib/session-tape";
import type { SusAnswer, TaskResultWithRelations } from "@/types";

/** One figure: its term, then a bold mono number, as the sessions list shows SUS. */
function Figure({ term, mark, children }: { term: string; mark?: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline gap-2">
      <dt className="text-sm text-muted-foreground">
        {mark && (
          <span aria-hidden="true" className={`mr-[7px] inline-block w-[3px] rounded-[2px] ${mark}`} />
        )}
        {term}
      </dt>
      <dd className="font-mono text-2xl font-bold tabular-nums">{children}</dd>
    </div>
  );
}

const aside = "font-sans text-sm font-normal text-muted-foreground";

/**
 * How the session went, in one look: the figures of the measured tasks and the
 * session's tape. The marks before Errors and Hesitations are the tape's key.
 * The figures are the table's counts; the tape draws what was logged.
 */
export function SessionGlance({
  taskResults,
  susAnswers,
}: {
  taskResults: TaskResultWithRelations[];
  susAnswers: SusAnswer[];
}) {
  const glance = sessionGlance(taskResults, susAnswers);
  if (!glance) return null;
  const measured = taskResults.filter((r) => !r.template_tasks.is_practice);

  return (
    <section aria-label="Session at a glance" className="rounded-xl border bg-card px-5 py-4 shadow-sm">
      <dl className="flex flex-wrap items-baseline gap-x-8 gap-y-2">
        <Figure term="Succeeded">
          {glance.succeeded}
          <span className={aside}>
            {" "}
            of {glance.tasks}
            {glance.partly > 0 && `, ${glance.partly} partly`}
          </span>
        </Figure>
        <Figure term="Errors" mark="h-4 bg-mark-error">
          {glance.errors}
        </Figure>
        <Figure term="Hesitations" mark="h-2 bg-mark-hesitation">
          {glance.hesitations}
        </Figure>
        {glance.sus !== null && (
          <Figure term="SUS">
            {glance.sus.toFixed(1)}
            <span className={aside}> {glance.susLabel}</span>
          </Figure>
        )}
      </dl>
      <SessionTape tape={buildTape(measured, susAnswers)} className="mt-3 w-full" />
    </section>
  );
}
