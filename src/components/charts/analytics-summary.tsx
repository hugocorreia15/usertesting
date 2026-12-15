import { NoNumber, Stat } from "@/components/ui/stat";
import type { computeAnalytics } from "@/hooks/use-analytics";

type Summary = ReturnType<typeof computeAnalytics>["summary"];

/** The numbers at the top of a study's results, the same on both pages that show them. */
export function AnalyticsSummary({ summary }: { summary: Summary }) {
  const { susCi } = summary;
  return (
    <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
      <Stat label="Completed sessions">{summary.totalSessions}</Stat>
      <Stat label="Average completion">{summary.avgCompletionRate}%</Stat>
      <Stat label="Average task time">
        {summary.avgTaskTime == null ? <NoNumber>Not timed</NoNumber> : `${summary.avgTaskTime}s`}
      </Stat>
      <Stat label="Errors in all">{summary.totalErrors}</Stat>
      <Stat
        label="Average SUS"
        detail={
          susCi && `95% CI [${susCi.low.toFixed(1)}, ${susCi.high.toFixed(1)}] · n=${susCi.n}`
        }
      >
        {summary.avgSusScore ?? <NoNumber>Not answered</NoNumber>}
      </Stat>
    </div>
  );
}
