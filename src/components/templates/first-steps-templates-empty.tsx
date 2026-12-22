import { TemplatesEmpty } from "@/components/templates/templates-empty";
import { useFirstSteps } from "@/hooks/use-first-steps";
import { studentProject } from "@/lib/first-steps";

/**
 * The empty template lists with their next step. Only an empty list renders
 * this, so only then are the first steps read. It stays loading until they know
 * what it should say, so a wrong next step never flashes.
 */
export function FirstStepsTemplatesEmpty() {
  const { plan, loading } = useFirstSteps();
  if (loading) return <p className="text-muted-foreground">Loading...</p>;
  return <TemplatesEmpty studentWaiting={studentProject(plan)?.project === null} />;
}
