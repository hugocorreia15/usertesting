import { toast } from "sonner";
import { exportDataJson, exportDataZip, type ExportExtras } from "@/lib/export-data";
import { fetchAutoEventsForSessions } from "@/hooks/use-auto-events";
import { fetchInspectionsForExport } from "@/hooks/use-inspections";
import { fetchModerationEventsForSessions } from "@/hooks/use-moderation-events";
import { fetchObserverNotesForSessions } from "@/hooks/use-observer-notes";
import { fetchParticipantFieldValues } from "@/hooks/use-participants";
import { fetchRaterScoresForSessions } from "@/hooks/use-rater-scores";
import { fetchReflectionsForSessions } from "@/hooks/use-reflections";
import { fetchReviewEvents } from "@/hooks/use-review-events";
import { fetchSessionReviewsForSessions } from "@/hooks/use-session-review";
import { fetchSynthesisForExport } from "@/hooks/use-synthesis";
import type { TemplateWithRelations, TestSessionWithRelations } from "@/types";

/**
 * Downloads a study's data. The sessions are already read; the rest is read
 * here, and a part that cannot be read does not stop the download. Its table is
 * then empty in the file, which looks the same as nothing recorded, so one
 * message names every such table.
 */
export async function exportStudyData(
  template: TemplateWithRelations,
  sessions: TestSessionWithRelations[],
  format: "csv" | "json",
): Promise<void> {
  const ids = sessions.map((s) => s.id);
  const unread: string[] = [];
  /** `tables` are the names in the file of what `read` gives. */
  const part = async <T,>(tables: string[], read: Promise<T>): Promise<T | undefined> => {
    try {
      return await read;
    } catch {
      unread.push(...tables);
      return undefined;
    }
  };

  try {
    const [
      autoEvents, observerNotes, raterScores, reflections, reviewEvents,
      moderationEvents, sessionReviews, participantFieldValues, inspection, synthesis,
    ] = await Promise.all([
      part(["auto_events"], fetchAutoEventsForSessions(ids)),
      part(["observer_notes"], fetchObserverNotesForSessions(ids)),
      part(["rater_scores"], fetchRaterScoresForSessions(ids)),
      part(["reflections"], fetchReflectionsForSessions(ids)),
      part(["review_events"], fetchReviewEvents(template.id)),
      part(["moderation_events"], fetchModerationEventsForSessions(ids)),
      part(["session_reviews"], fetchSessionReviewsForSessions(ids)),
      part(
        ["participant_fields"],
        fetchParticipantFieldValues(
          sessions.map((s) => s.participant_id),
          (template.template_participant_fields ?? []).map((f) => f.id),
        ),
      ),
      part(
        ["inspections", "inspection_evaluators", "inspection_findings", "inspection_problems"],
        fetchInspectionsForExport(template.id),
      ),
      part(["test_problems", "problem_evidence"], fetchSynthesisForExport(template.id)),
    ]);
    const extras: ExportExtras = {
      autoEvents, observerNotes, raterScores, reflections, reviewEvents, moderationEvents, sessionReviews,
      participantFieldValues,
      ...inspection, ...synthesis,
    };
    if (format === "csv") exportDataZip(template, sessions, extras);
    else exportDataJson(template, sessions, extras);
  } catch {
    toast.error("Failed to export data");
    return;
  }
  if (unread.length > 0) {
    toast.warning(
      `Exported, but these tables could not be read: ${unread.join(", ")}. They are empty in the file, which does not mean that nothing was recorded. Export again to get them.`,
      { duration: 20_000 },
    );
  }
}
