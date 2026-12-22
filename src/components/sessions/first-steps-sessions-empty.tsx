import { SessionRowsLoading } from "@/components/sessions/session-row";
import { SessionsEmpty } from "@/components/sessions/sessions-empty";
import { useFirstSteps } from "@/hooks/use-first-steps";
import { readyTemplate, studentProject } from "@/lib/first-steps";

/**
 * The empty session list with its next step. Only an empty list renders this,
 * so only then are the first steps read. It stays loading until they know what
 * it should say, so a wrong next step never flashes.
 */
export function FirstStepsSessionsEmpty() {
  const { plan, loading } = useFirstSteps();
  if (loading) {
    return (
      <section aria-label="Sessions" className="overflow-hidden rounded-xl border bg-card shadow-sm">
        <SessionRowsLoading rows={8} />
      </section>
    );
  }
  return <SessionsEmpty ready={readyTemplate(plan)} student={studentProject(plan)} />;
}
