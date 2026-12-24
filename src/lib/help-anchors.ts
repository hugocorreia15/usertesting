/**
 * Every section of the help page that something else links to. Kept in one
 * place so a link cannot point at a section that does not exist: adding a
 * value here without adding the section fails the help-page test.
 */
export const HELP_SECTIONS = {
  "first-steps": "1. First Steps",
  templates: "2. Creating Templates",
  sessions: "3. Creating Sessions",
  live: "4. Running a Live Session",
  participant: "5. Participant Experience",
  analytics: "6. Analytics & Results",
  exports: "7. PDF Exports",
  "participants-mgmt": "8. Managing Participants",
  organizations: "9. Organizations & Classrooms",
  inspection: "10. Heuristic Inspection",
  review: "11. Instructor Review & Consent",
  "co-rating": "12. Observing & Co-rating",
  reflection: "13. Reflection and Review After a Session",
  "data-protection": "14. Anonymizing Participant Data",
  "class-overview": "15. Class Overview",
  "session-summary": "16. Summarising a Study",
  "during-task": "17. Numbers Entered During a Task",
  screening: "18. Screening and Limits on Shared Links",
  questionnaires: "19. Writing Your Own Questionnaire",
  coding: "20. Coding Open Answers",
} as const;

export type HelpAnchor = keyof typeof HELP_SECTIONS;

/** The section's name without its number, for links and tooltips. */
export function helpTitle(anchor: HelpAnchor): string {
  return HELP_SECTIONS[anchor].replace(/^\d+\.\s*/, "");
}

/** The section's place on the help page, so that text citing it survives a renumbering. */
export function helpNumber(anchor: HelpAnchor): number {
  return Object.keys(HELP_SECTIONS).indexOf(anchor) + 1;
}
