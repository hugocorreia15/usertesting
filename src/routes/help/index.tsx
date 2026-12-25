import { createFileRoute, Link } from "@tanstack/react-router";
import { PageWrapper } from "@/components/layout/page-wrapper";
import { HelpSection } from "@/components/help/help-section";
import { HelpScreenshot } from "@/components/help/help-screenshot";
import { HelpToc, type TocEntry } from "@/components/help/help-toc";
import { HelpVideo } from "@/components/help/help-video";
import { hasTutorialVideo } from "@/lib/tutorial-video";
import { Badge } from "@/components/ui/badge";
import {
  BarChart3,
  Building2,
  ClipboardCheck,
  ClipboardList,
  FileDown,
  FileText,
  Footprints,
  LayoutList,
  ListChecks,
  ListOrdered,
  MessageSquareQuote,
  Play,
  PlayCircle,
  Scale,
  ScanSearch,
  ShieldOff,
  Smartphone,
  Sparkles,
  Tags,
  UserCheck,
  Users,
} from "lucide-react";
import { HELP_SECTIONS, helpNumber, type HelpAnchor } from "@/lib/help-anchors";

export const Route = createFileRoute("/help/")({
  component: HelpPage,
});

const TOC: TocEntry[] = [
  ...(hasTutorialVideo
    ? [{ id: "video", label: "Video walkthrough" }]
    : []),
  ...(Object.keys(HELP_SECTIONS) as HelpAnchor[]).map((id) => ({
    id,
    label: HELP_SECTIONS[id],
  })),
];

function HelpPage() {
  return (
    <PageWrapper
      title="Help & Tutorials"
      description="Step-by-step guide to every feature — from building a test template to exporting the final report."
    >
      <div className="grid gap-6 lg:grid-cols-[230px_1fr] lg:items-start">
        <HelpToc entries={TOC} />

        <div className="min-w-0 space-y-6">
          {/* ── Video walkthrough ────────────────────────────────── */}
          {hasTutorialVideo && (
            <HelpSection
              id="video"
              title="Video walkthrough"
              icon={<PlayCircle className="h-5 w-5 text-primary" />}
            >
              <p>
                A ten-minute tour of the main features. Use the jump links to go
                straight to a chapter.
              </p>
              <HelpVideo />
            </HelpSection>
          )}

          {/* ── 1. First steps ───────────────────────────────────── */}
          <HelpSection
            id="first-steps"
            title={HELP_SECTIONS["first-steps"]}
            icon={<Footprints className="h-5 w-5 text-primary" />}
          >
            <p>
              A new account’s{" "}
              <Link to="/" className="text-primary hover:underline">
                dashboard
              </Link>{" "}
              shows the steps from an empty account to the results of a first
              session. Each one is ticked off by what exists in your own account, not
              by a click:
            </p>
            <ul>
              <li>a template with a task;</li>
              <li>a session or a link that still works;</li>
              <li>a session started;</li>
              <li>a session finished.</li>
            </ul>
            <HelpScreenshot
              src="/help/29-first-steps.png"
              alt="The dashboard of a new account: the protocol written, a session next"
              caption="The first steps after copying the example."
            />
            <p>
              The steps go away for good when the first session of your own is
              finished. A pilot session, run while a project waits for
              approval, does not count for any step.
            </p>
            <p>
              <em>Copy the example</em> makes your own private copy of an
              invented recipe-app study that passes the protocol review, ready
              to change.
            </p>
            <p>
              For a student, the first step is the project the instructor gave
              them. When approval is required, it is a step of its own.
            </p>
            <p>
              <em>Hide these steps</em> hides them for your account on this
              browser.{" "}
              <Link to="/" hash="first-steps" className="text-primary hover:underline">
                Show the first steps again
              </Link>{" "}
              brings them back.
            </p>
          </HelpSection>

          {/* ── 2. Templates ─────────────────────────────────────── */}
          <HelpSection
            id="templates"
            title={HELP_SECTIONS.templates}
            icon={<FileText className="h-5 w-5 text-primary" />}
          >
            <p>
              A <strong>template</strong> defines everything a usability test
              contains: the tasks participants perform, the error types you
              want to log, follow-up questions per task, the final interview
              script, and any extra participant fields. Create one at{" "}
              <Link to="/templates/new" className="text-primary hover:underline">
                Templates → New Template
              </Link>
              .
            </p>
            <HelpScreenshot
              src="/help/02-template-basics.png"
              alt="Template editor showing basic info and task groups"
              caption="The template editor: basic info, task groups and tasks."
            />
            <div>
              <p className="font-medium">Tasks & task groups</p>
              <ol>
                <li>Type a group name (e.g. “Simple”, “Areas of Interest”) and press <em>Add Group</em>. Groups organize tasks into tabs.</li>
                <li>Inside a group, press <em>Add Task</em> and fill in the task name and the instructions the participant will see.</li>
                <li>Optionally set an <strong>optimal time</strong> (seconds) and <strong>optimal actions</strong> — live metrics and reports compare actual performance against these baselines.</li>
              </ol>
            </div>
            <div>
              <p className="font-medium">Per-task questions</p>
              <ol>
                <li>Open a task’s <em>Questions</em> area and add questions the participant answers right after finishing that task.</li>
                <li>
                  Types: <Badge variant="secondary">Open text</Badge>{" "}
                  <Badge variant="secondary">Single choice</Badge>{" "}
                  <Badge variant="secondary">Multiple choice</Badge>{" "}
                  <Badge variant="secondary">Rating</Badge>{" "}
                  <Badge variant="secondary">Audio</Badge>{" "}
                  <Badge variant="secondary">Video</Badge>{" "}
                  <Badge variant="secondary">Photo</Badge>
                </li>
                <li>Media types let the participant record or capture directly in the browser — useful for think-aloud reactions or evidence screenshots.</li>
                <li>New tasks automatically include an open “Notes” question so participants can always leave free-form comments; remove it if you don’t want it.</li>
                <li>A <Badge variant="secondary">Number</Badge> question can also be asked <em>During the task</em>, as a field the participant fills in while the task runs. See <a href="#during-task" className="text-primary hover:underline">section {helpNumber("during-task")}</a>.</li>
              </ol>
              <HelpScreenshot
                src="/help/03-task-editor.png"
                alt="Task editor with a question being configured"
                caption="Editing a task with per-task questions."
              />
            </div>
            <div>
              <p className="font-medium">Error types</p>
              <p>
                Define a code + label taxonomy (e.g. <em>WB — Wrong button</em>,{" "}
                <em>OV — Overshoot</em>). During a live session the evaluator
                logs errors with one tap per type, and reports break errors
                down by category.
              </p>
              <HelpScreenshot
                src="/help/04-error-types-fields.png"
                alt="The Error Types tab of the template editor"
                caption="The error types of a template. Each one is a button in the live view."
              />
            </div>
            <div>
              <p className="font-medium">Interview questions & participant fields</p>
              <p>
                <strong>Interview questions</strong> are asked once at the end
                of the session. <strong>Participant fields</strong> are extra
                details (Open Text, Single Choice, Multiple Choice, Rating,
                Short Text or Number) collected for each participant of this
                template, such as Handedness, Device or Condition/Group. They
                are shown on the join form and on the participant’s detail page.
              </p>
            </div>
            <div>
              <p className="font-medium">Questionnaires</p>
              <p>
                Under <em>Questionnaires</em>, choose what participants answer
                at the end of the session: SUS for usability, NASA-TLX for
                workload and UEQ-S for the experience. When none of them asks
                what your study needs to know, write one of your own. See{" "}
                <a href="#questionnaires" className="text-primary hover:underline">
                  section {helpNumber("questionnaires")}
                </a>
                .
              </p>
            </div>
          </HelpSection>

          {/* ── 3. Sessions ──────────────────────────────────────── */}
          <HelpSection
            id="sessions"
            title={HELP_SECTIONS.sessions}
            icon={<ClipboardList className="h-5 w-5 text-primary" />}
          >
            <p>
              A <strong>session</strong> is one participant running one
              template. Start at{" "}
              <Link to="/sessions/new" className="text-primary hover:underline">
                Sessions → New Session
              </Link>
              , pick the template, then choose which tasks to include and their
              order. There are three ways to attach a participant:
            </p>
            <HelpScreenshot
              src="/help/05-session-new.png"
              alt="New session page with the three link modes"
              caption="Direct, Personal Link and Shared Link modes."
            />
            <ul>
              <li>
                <strong>Direct</strong> — pick an existing participant and
                start immediately (classic moderated lab setup, evaluator
                drives everything).
              </li>
              <li>
                <strong>Personal Link</strong> — generate a one-time link for a
                single participant. When they open it, a session is created for
                them and they fill in their own details.
              </li>
              <li>
                <strong>Shared Link</strong> — one link many participants can
                use; each person who joins gets their own session. Ideal for
                distributing a study. It can ask questions before anyone joins
                and limit how many people it takes: see{" "}
                <a href="#screening" className="text-primary hover:underline">
                  section {helpNumber("screening")}
                </a>
                .
              </li>
            </ul>
            <p>
              For link modes you choose which participant fields to collect
              (name, email, age…). Unchecking <em>Name</em> makes responses
              anonymous. Every joined session also gets a{" "}
              <strong>join code</strong> the participant can use to resume.
            </p>
            <p>
              <strong>Task order</strong> can be <em>fixed</em> (template
              order), <em>shuffled</em> (independent random order per
              participant), or <em>Latin square</em>. Latin square rotates the
              starting task by one position for each successive participant:
              with tasks A-B-C, participant 1 runs A-B-C, participant 2 runs
              B-C-A, participant 3 runs C-A-B. Across a multiple of N
              participants every task appears in every position equally often,
              which cancels learning and fatigue effects out of position
              averages instead of merely randomizing them. Tasks marked as{" "}
              <em>practice</em> are pinned before the rotation and excluded
              from all metrics.
            </p>
          </HelpSection>

          {/* ── 4. Live Session ──────────────────────────────────── */}
          <HelpSection
            id="live"
            title={HELP_SECTIONS.live}
            icon={<Play className="h-5 w-5 text-primary" />}
          >
            <p>
              Live mode is the evaluator’s cockpit. Opening it auto-starts the
              session; the participant’s device follows along in realtime.
            </p>
            <HelpScreenshot
              src="/help/08-live-evaluator.png"
              alt="Live evaluator view with timer, actions, errors and hesitations"
              caption="The live evaluator view."
            />
            <ol>
              <li>
                <strong>Timer</strong> — start/pause/reset per task; elapsed time is saved with the task result.
                If you choose an outcome and the clock was never started, you are asked first. A task closed
                without a time stays blank and out of every average.
              </li>
              <li><strong>Actions</strong> — count the participant’s actions with +/−; compared against the task’s optimal count.</li>
              <li><strong>Errors</strong> — one tap per error type logs a timestamped error of that category.</li>
              <li><strong>Hesitations</strong> — log each moment of visible doubt; timestamped.</li>
              <li>
                Finish the task with <Badge className="bg-[#008236] text-white">Success</Badge>{" "}
                <Badge className="bg-[#a65f00] text-white">Partial</Badge>{" "}
                <Badge variant="destructive">Failure</Badge> or <em>Skip</em> —
                then rate perceived difficulty (SEQ 1–7).
              </li>
              <li>
                <strong>Previous / Reset Task</strong> — go back one task
                (it shows the time, counts and answers saved for it, and you
                carry on from there) or reset the current task entirely (clears
                metrics, answers and logs after a confirmation).
              </li>
              <li>
                Pressed the wrong outcome? Leave the ease question with{" "}
                <em>Back to the task</em>, the X or Escape: nothing is saved and
                the clock goes on as if you had not pressed it.
              </li>
            </ol>
            <p>
              When the participant is on their own device, the Success /
              Partial / Failure / Skip buttons stay disabled while they are
              still answering the previous task’s questions — you’ll see a
              notice and get a toast when they’re ready.
            </p>
            <p>
              If the task has number fields to fill in while it runs, a panel
              shows each number as it arrives. See{" "}
              <a href="#during-task" className="text-primary hover:underline">
                section {helpNumber("during-task")}
              </a>
              .
            </p>
          </HelpSection>

          {/* ── 5. Participant Experience ────────────────────────── */}
          <HelpSection
            id="participant"
            title={HELP_SECTIONS.participant}
            icon={<Smartphone className="h-5 w-5 text-primary" />}
          >
            <p>
              Participants open the invite link (any device — the flow is
              mobile-friendly), fill in the requested fields, and land in a
              waiting room synced to the evaluator.
            </p>
            <HelpScreenshot
              src="/help/15-participant-questions-mobile.png"
              width={375}
              height={812}
              alt="Participant answering task questions on mobile"
              caption="Participant view on a phone: task questions after the evaluator completes a task."
            />
            <ol>
              <li>
                If a shared link has screening questions, they come first,
                before the consent text and any personal details. See{" "}
                <a href="#screening" className="text-primary hover:underline">
                  section {helpNumber("screening")}
                </a>
                .
              </li>
              <li>While a task is running, the participant sees its title and instructions — no need for the evaluator to read them aloud.</li>
              <li>When the evaluator marks the task complete, its questions appear (text, choices, ratings, or in-browser audio/video/photo capture).</li>
              <li>After the last task, the <strong>interview questions</strong> appear, then <strong>SUS</strong> and any other questionnaires, including ones you wrote.</li>
              <li>Everything submits directly to the study — the evaluator watches answers arrive live.</li>
            </ol>
            <HelpScreenshot
              src="/help/35-screening-mobile.png"
              width={375}
              height={812}
              alt="A shared link on a phone: the study's name and tasks, then a card titled A few questions first"
              caption="Screening questions on a phone, before any personal details."
            />
          </HelpSection>

          {/* ── 6. Analytics ─────────────────────────────────────── */}
          <HelpSection
            id="analytics"
            title={HELP_SECTIONS.analytics}
            icon={<BarChart3 className="h-5 w-5 text-primary" />}
          >
            <p>
              A session’s page starts with the session at a glance: how many
              tasks succeeded, its errors, hesitations and SUS, and the
              session’s tape. Five tabs follow: <em>Tasks</em>,{" "}
              <em>Errors and hesitations</em>, <em>Answers</em>,{" "}
              <em>Questionnaires</em> and <em>Charts</em>. The{" "}
              <Link to="/analytics" className="text-primary hover:underline">
                Analytics
              </Link>{" "}
              page aggregates all completed sessions of a template.
            </p>
            <HelpScreenshot
              src="/help/06-session-detail.png"
              alt="A session's page: the session at a glance, the results table, and how the session was run"
              caption="A session at a glance, its results, and how it was run."
            />
            <HelpScreenshot
              src="/help/30-session-events.png"
              alt="The Errors and hesitations tab: each task's line, then its errors and hesitations in the order they happened"
              caption="Each task's errors and hesitations, on its line and in the order they happened."
            />
            <div>
              <p className="font-medium">Reading the metrics</p>
              <ul>
                <li><strong>SEQ</strong> (1–7, per task): 7 = very easy. Values ≥ 5 are good; ≤ 3 signal friction.</li>
                <li><strong>SUS</strong> (0–100, per session): 68 is the industry average; ≥ 80.3 is “Excellent”, ≤ 51 “Poor”. Computed from the 10 standard items.</li>
                <li>
                  <strong>Questionnaires</strong>: this table on Analytics has
                  the mean score of each questionnaire the study asks or has
                  asked besides SUS (NASA-TLX, UEQ-S and any you wrote), with
                  how many sessions it counts and a 95% interval. Compare the
                  score of one you made up within this study only. See{" "}
                  <a href="#questionnaires" className="text-primary hover:underline">
                    section {helpNumber("questionnaires")}
                  </a>
                  .
                </li>
                <li><strong>Time / Action efficiency</strong>: actual vs the optimal you set in the template. Skipped tasks are left out of time, so they can’t distort it; action averages keep them.</li>
                <li>Hover any truncated task name on a chart axis to see the full name.</li>
              </ul>
            </div>
            <HelpScreenshot
              src="/help/09-analytics-completion.png"
              alt="Analytics page with task completion chart"
              caption="Template-wide analytics across sessions."
            />
            <div>
              <p className="font-medium">Comparing two versions</p>
              <p>
                After a redesign, test the new version with the same tasks and
                put the two side by side. <em>Compare two versions</em>, beside
                the template picker on Analytics, or{" "}
                <em>Compare with another version</em> on a template’s overview,
                opens a page with a <em>Before</em> and an <em>After</em>. It
                compares SUS, and NASA-TLX and UEQ-S where both versions asked
                them, then each task on completion, time, errors, actions and
                ease (SEQ), with a 95% interval for every change. Questionnaires
                you wrote are named above the results, but not compared.{" "}
                <em>Download table</em> saves every row of the page, as{" "}
                <em>CSV</em> (commas and decimal points, for R, SPSS and English
                Excel) or as <em>CSV for Excel in Portuguese</em> (semicolons and
                decimal commas).
              </p>
              <ul>
                <li>
                  <strong>Making the second version.</strong> Open the
                  template, press <em>Duplicate</em> and rename the copy, for
                  example to “Ticket app v2”. If the new design changed the
                  optimal times and actions, change them before you ask for
                  approval, because changing tasks afterwards withdraws it.
                  Then run its sessions. Tasks are paired by name, so a copy pairs
                  completely. A task renamed or added in the new version can be
                  paired by hand or left out.
                </li>
                <li>
                  <strong>In a class.</strong> The copy starts private to you.
                  Share it with the organization and ask the instructor to add
                  your team to it. If it needs the instructor’s approval,
                  sessions run before the approval are pilots, and the page
                  leaves them out. An approval counts only in the
                  organization that gave it.
                </li>
                <li>
                  <strong>Readings.</strong> <em>Better after</em> or{" "}
                  <em>Worse after</em>: the whole interval is on one side of no
                  change. Lower is better for time, errors, actions and
                  NASA-TLX. <em>No clear difference</em>: the interval includes
                  no change, so these sessions cannot tell the versions apart.
                  It does not show they are the same. <em>Too few to tell</em>:
                  fewer than two values on a side, so there is no interval to
                  read. On any measure but completion, the same happens when no
                  value varies on either side and the two sides differ. For
                  completion the interval adds one success and one failure to
                  each side, so it is not centred on the change shown. A page
                  holds many intervals, and even with no real change about one
                  in twenty reads <em>Better after</em> or{" "}
                  <em>Worse after</em> by chance, so trust a reading more when
                  other measures of the same task agree with it and it matches
                  what you saw in the sessions.
                </li>
                <li>
                  <strong>Time</strong> is a typical time, the geometric mean,
                  not the average shown on Analytics. A few slow participants
                  pull an average up, and with five or so people per version
                  that can decide the result. The change is a percentage.
                </li>
                <li>
                  <strong>What counts.</strong> Completed sessions that are not
                  pilots, without practice tasks, as on Analytics. A skipped
                  task counts as not completed, and its time is left out, both
                  as on Analytics. On this page its errors are left out too,
                  though <em>Errors in all</em> on Analytics counts them. Its
                  actions and ease are kept, as the action averages on
                  Analytics keep them.
                </li>
                <li>
                  <strong>The same person in both.</strong> The intervals
                  assume different people tested each version. If the same
                  participant was recorded in both versions, the page says how
                  many, because they had seen the tasks before.
                </li>
              </ul>
            </div>
            <HelpScreenshot
              src="/help/27-compare-versions.png"
              alt="Two versions of the ticket app compared task by task"
              caption="Comparing two versions: SUS and each task, with 95% intervals."
            />
          </HelpSection>

          {/* ── 7. Exports ───────────────────────────────────────── */}
          <HelpSection
            id="exports"
            title={HELP_SECTIONS.exports}
            icon={<FileDown className="h-5 w-5 text-primary" />}
          >
            <ul>
              <li>
                <strong>Usability Test Report</strong> (template → Sessions
                tab): a full PDF with per-session demographics, task results,
                question answers, charts, error/hesitation logs, interview
                answers, SUS scores and the scores of any other questionnaires,
                including ones you wrote, plus an overall cross-session
                analysis.
              </li>
              <li>
                <strong>Observation Sheets</strong> (template detail): blank,
                printable sheets for running a session on paper — participant
                info, per-task tables, error log, SUS form and a blank form for
                each questionnaire you wrote.
              </li>
            </ul>
            <HelpScreenshot
              src="/help/13-export.png"
              alt="A template with its export buttons at the top, above its shared links and its sessions"
              caption="Export PDF, Export Report and Export Data, at the top of the template."
            />
          </HelpSection>

          {/* ── 8. Participant management ────────────────────────── */}
          <HelpSection
            id="participants-mgmt"
            title={HELP_SECTIONS["participants-mgmt"]}
            icon={<Users className="h-5 w-5 text-primary" />}
          >
            <HelpScreenshot
              src="/help/12-participant-detail.png"
              alt="Participant detail with custom fields and portal invite"
              caption="Participant detail: the profile, and the extra info a template asks for."
            />
            <ul>
              <li>
                <strong>Profiles</strong> — name, contact, demographics, tech
                proficiency and notes, editable at any time from{" "}
                <Link to="/participants" className="text-primary hover:underline">
                  Participants
                </Link>
                .
              </li>
              <li>
                <strong>Extra info per template</strong> — participant fields
                defined in a template appear on the participant’s page under
                that template’s name.
              </li>
              <li>
                <strong>Portal invite</strong> — participants with an email can
                be invited to the portal: they get credentials to log in and
                see their own sessions under <em>My Sessions</em>. An email can
                only be linked to one account.
              </li>
              <li>
                <strong>Anonymous participants</strong> — join-link sessions
                that don’t collect a name create anonymous participants that
                stay out of your participants list.
              </li>
            </ul>
          </HelpSection>

          {/* ── 9. Organizations & classrooms ────────────────────── */}
          <HelpSection
            id="organizations"
            title={HELP_SECTIONS.organizations}
            icon={<Building2 className="h-5 w-5 text-primary" />}
          >
            <p>
              An <strong>organization</strong> lets several evaluators work on
              the same study. Create one at{" "}
              <Link to="/organizations" className="text-primary hover:underline">
                Organization
              </Link>
              , then generate <strong>invite codes</strong> others use to join
              (each code works once). Members join with one of three roles:
            </p>
            <ul>
              <li>
                <strong>Owner</strong> — manages membership and invites,
                assigns projects, can delete the organization. The creator is
                the first owner.
              </li>
              <li>
                <strong>Member</strong> — sees and edits every template shared
                with the organization and reads all of its sessions
                (co-supervisors, colleagues).
              </li>
              <li>
                <strong>Student</strong> — sees <em>only</em> the projects an
                owner assigns to them, with full editing there; everything
                else in the organization stays invisible. Made for classroom
                use: one organization per class, one invite code per role.
              </li>
            </ul>
            <p>
              <strong>Sharing a project</strong>: on a template's detail page
              the creator picks the organization from the sharing dropdown;
              existing and future sessions of that template follow
              automatically. Owners then use{" "}
              <em>Project members</em> (same page) to tick which students work
              on that project — a pair or trio per template is the typical
              classroom setup. Each template can also carry a{" "}
              <strong>repository URL</strong> (set in the template form),
              shown as a Repository button on its detail page. With a GitHub
              repository address, the problems under an inspection's{" "}
              <em>After testing</em> can be opened as issues there (see
              Heuristic Inspection). A team's group can carry the link instead,
              and a template's own link wins.
            </p>
            <p>
              A typical class: the professor creates the organization and one
              template per student group, shares each template, hands out
              student invite codes, and assigns each group to its project.
              Students edit their protocol and run their own sessions; the
              professor sees every project, session, and analysis from one
              account. Note that participant-captured media (photos,
              recordings) stays visible only to whoever ran the session.
            </p>
            <p>
              <strong>Taking a project back out.</strong> On the organization
              page, each project has a remove button. The project is not
              deleted: it goes back to whoever created it with its sessions and
              data intact, and its group link and student assignments are
              cleared, so sharing it again starts from nobody assigned. Its
              creator can always do this, and so can an owner of the
              organization it is in. Putting a template into an organization
              stays with its creator alone. Removing a template from a group,
              on the group page, is a smaller step: it stays shared with the
              organization and appears under all shared templates.
            </p>
          </HelpSection>

          {/* ── 10. Heuristic inspection ──────────────────────────── */}
          <HelpSection
            id="inspection"
            title={HELP_SECTIONS.inspection}
            icon={<ScanSearch className="h-5 w-5 text-primary" />}
          >
            <p>
              An <strong>inspection</strong> comes before a usability test.
              Several evaluators check an interface against a list of
              heuristics, by default Nielsen's ten, and write down every
              problem they find with a severity from 0 (not a problem) to 4
              (catastrophe). It needs no participants and no ethical approval,
              and the problems it finds are what a test's tasks are then
              written to confirm.
            </p>
            <p>
              Start one from a template's overview with{" "}
              <em>Start an inspection</em>. Inspect <strong>your own design</strong>,
              or, before a prototype exists, a <strong>comparable product</strong>.
            </p>
            <HelpScreenshot
              src="/help/17-inspection-pass.png"
              alt="An evaluator's own pass on an inspection, with the notice that other passes stay hidden until submission"
              caption="Your pass. Other evaluators' findings stay hidden until you submit."
            />
            <ol>
              <li>
                <strong>Work alone.</strong> Until you submit, nobody can see
                your findings and you cannot see theirs. This is enforced, not
                requested: reading a teammate's list first anchors you to it.
              </li>
              <li>
                <strong>Submit your pass.</strong> Submitting freezes it. You
                can then read the passes of anyone who has also submitted.
                When the last evaluator submits, collection closes. A template
                owner can close it early if someone will not finish; their pass
                is frozen as it stands.
              </li>
              <li>
                <strong>Merge.</strong> Tick the findings that describe the
                same problem and give them one agreed wording. Only merged
                problems count in the statistics.
              </li>
              <li>
                <strong>Read the statistics.</strong> <em>Any-two agreement</em>{" "}
                is the share of problems two evaluators found in common, averaged
                over every pair; published studies report 5% to 65%. The curve
                shows how many problems a group of each size would find, which is
                where the usual advice to use three to five evaluators comes
                from.
              </li>
              <li>
                <strong>Test it.</strong> <em>Test this in a session</em> turns
                a merged problem into a task on the template, remembering which
                problem it came from.
              </li>
            </ol>
            <HelpScreenshot
              src="/help/18-inspection-results.png"
              alt="Inspection statistics: any-two agreement, problems found by one person only, and problems found by groups of each size"
              caption="After merging: how much the evaluators overlapped, and how many evaluators the study needed."
            />
            <p>
              <strong>After testing</strong>, the same page compares the
              inspection with what participants actually did. Mark each predicted
              problem as hit or not observed, tick the sessions that show it, and
              add problems testing found that nobody predicted. Two figures come
              out: how many predicted problems participants hit, and how many of
              the problems testing showed had been predicted. An inspection is
              usually better at one than the other. <em>Not observed</em> never
              means wrong: a few sessions can miss a real problem.
            </p>
            <HelpScreenshot
              src="/help/25-after-testing.png"
              alt="The After testing card, with predicted problems marked as hit or not observed and problems found only in testing"
              caption="Closing the loop: which predictions participants hit, and what testing found that the inspection missed."
            />
            <p>
              <strong>Turning a problem into an issue.</strong> Each problem in{" "}
              <em>After testing</em> has an <em>Open issue</em> button. It
              prepares an issue for the study's repository with what is known
              about the problem, such as its wording, severity, heuristic, where
              it was found and how many sessions showed it, and a link back here
              that opens only for the study's team. Read the text before you
              choose <em>Open on GitHub</em>: it travels in the address, so
              GitHub has it as soon as the form opens. The form comes already
              filled in, and no issue is created until you submit it there. Once the issue exists, paste its address back, and it stays
              beside the problem on the inspection's page for when you test again. With a
              repository that is not on GitHub, or with none, you can copy the
              text instead. Predicted problems from an inspection of a comparable
              product have no button, because they belong to someone else's
              design; the problems your own testing found still have one.
            </p>
            <p>
              Avalux takes only the problem and its numbers, never answers,
              notes or recordings. The wording can still hold something a
              participant said, above all if a model suggested it, and the
              dialog tells you when that is so. The names of the study's
              participants, email addresses, phone numbers and links are
              replaced in it. Many student repositories are public, so read the
              text before you open it. These can slip through:
            </p>
            <ul>
              <li>something a participant said;</li>
              <li>
                a nickname, or any name never recorded in Avalux or since
                anonymized or deleted;
              </li>
              <li>a participant of another version of the study;</li>
              <li>
                a name joined to other letters, as in <em>AnaRita</em>, or a
                first or last name of two letters used on its own;
              </li>
              <li>
                a number of fewer than nine digits, or a site address with no{" "}
                <em>http</em> or <em>www</em> and nothing after the domain;
              </li>
              <li>
                an email address written another way, as in <em>ana [at] example</em>.
              </li>
            </ul>
            <p>
              Who can open an issue: whoever can see every session of the study
              and its participants, because otherwise their names could not be
              checked. A student who reaches the study only through its group
              usually cannot, and the instructor can. In a study with more than
              a thousand sessions nobody can.
            </p>
            <HelpScreenshot
              src="/help/32-open-issue.png"
              alt="The dialog for opening an issue, with the text that will be sent and the note to read it first, because not every name can be caught"
              caption="What goes to GitHub, to read before you open it."
            />
            <p>
              <strong>Suggested groupings.</strong> If an organization turns them
              on, a team consolidating an inspection can ask a model to propose
              which findings describe the same problem and which heuristic each
              violates. It is off by default. Only the findings your team wrote
              are sent, never participant answers, observer notes, reflections,
              or names, and only once every pass is in, so nobody can read a
              model's list before writing their own. Nothing is applied
              automatically: you accept a grouping, which creates the same
              problem you would have created by hand, marked as assisted so your
              report and the export can show which work was your own. The
              proposal is kept as it was made, including anything the platform
              ignored because the model referred to findings that do not exist.
            </p>
            <p>
              An organization owner can tick{" "}
              <em>Require a merged inspection before review</em> on a template,
              so the protocol cannot be sent for review until one exists.
            </p>
          </HelpSection>

          {/* ── 11. Instructor review and consent ─────────────────── */}
          <HelpSection
            id="review"
            title={HELP_SECTIONS.review}
            icon={<ClipboardCheck className="h-5 w-5 text-primary" />}
          >
            <p>
              On an organization template, an owner can put the protocol under
              <strong> instructor review</strong>, from the template's overview.
              It is off by default and chosen per template.
            </p>
            <ul>
              <li>
                <strong>Off</strong>: no review workflow.
              </li>
              <li>
                <strong>Advisory</strong>: students request review and see the
                decision, but nothing is blocked.
              </li>
              <li>
                <strong>Required</strong>: join links cannot be created until an
                owner approves. Sessions can still be run to rehearse the
                protocol; they are marked <em>Pilot</em> and left out of the
                template's analytics and report.
              </li>
            </ul>
            <p>
              Editing the protocol after it is approved or submitted sends it
              back to draft, so what was approved is what runs. A reviewer who
              asks for changes must say what to change.
            </p>
            <p>
              Every step is kept under <em>History</em> on the review card:
              each submission, each decision with its note, and each return to
              draft. A submission also records the protocol exactly as it was
              sent, so two submissions show what a team changed in between. The
              data export includes all of it.
            </p>
            <HelpScreenshot
              src="/help/19-instructor-review.png"
              alt="A template awaiting instructor review, with Approve and Request changes, below its heuristic inspections"
              caption="An organization owner reviewing a protocol that requires review and a merged inspection."
            />
            <p>
              <strong>Consent.</strong> A template can carry consent text.
              Participants who join by link see it first and must accept it.
              The session keeps the exact text they accepted, with the time
              from the server's clock, so an edit to the study's text applies
              to new sessions only. For a session you ran in person, where
              consent was given on paper or out loud, use{" "}
              <em>Record consent obtained</em> on the session page: it keeps
              the study's text as it reads at that moment. Open the consent
              badge on a session to read its text. The data export lists every
              version in <code>consent_texts</code>, and the PDF report ends
              with them. Sessions recorded before this was added show only the
              time, because the text was not kept then.
            </p>
            <HelpScreenshot
              src="/help/28-consent-record.png"
              alt="The consent of one session, with the method, the time and the exact text the participant accepted"
              caption="A session's consent, as kept when the participant accepted it."
            />
            <p>
              <strong>Building the text.</strong> Most of a consent text is the
              same in every study: taking part is voluntary, you may stop, we
              are testing the system and not you, results are reported without
              names. Only the purpose really changes. <em>Build it</em>, next to
              the consent field on the template's Basics tab, turns that into a
              checklist with a preview of what a participant will read. The
              field then warns if the saved text is missing something
              participants usually need, most often the right to stop. An
              organization can set one text every team starts from, in its
              settings, using the same builder.
            </p>
          </HelpSection>

          {/* ── 12. Observing and co-rating ────────────────────────── */}
          <HelpSection
            id="co-rating"
            title={HELP_SECTIONS["co-rating"]}
            icon={<Scale className="h-5 w-5 text-primary" />}
          >
            <p>
              <strong>Observe</strong> opens a read-only view of a session that
              is in progress. It follows the moderator's current task and lets
              you add timestamped notes, such as a hint the moderator gave. It
              never changes the session's data. Anyone who can open the session
              can observe it.
            </p>
            <p>
              <strong>Co-rate</strong> lets a second person score a completed
              session's tasks on their own: completion, actions, errors,
              hesitations, and ease rating. It does not change the primary
              evaluator's data. The session then shows how far the two of you
              agreed, under <em>Agreement</em> in{" "}
              <em>How the session was run</em>, including Cohen's kappa on
              completion. Two careful people rarely log a session identically,
              and the number shows how much the scores depend on who logged
              them.
            </p>
            <HelpScreenshot
              src="/help/20-corate.png"
              alt="The co-rate page, scoring each task independently of the primary evaluator"
              caption="Co-rating a completed session. Your scores never overwrite the primary evaluator's."
            />
          </HelpSection>

          {/* ── 13. Reflection ─────────────────────────────────────── */}
          <HelpSection
            id="reflection"
            title={HELP_SECTIONS.reflection}
            icon={<MessageSquareQuote className="h-5 w-5 text-primary" />}
          >
            <p>
              When a session is completed, everyone who took part answers three
              questions on the session page, under the session at a glance:
              what happened that you did not expect, what you would change in
              the protocol, and what you said or did that may have led the
              participant. It stays there, open, until you submit it; after
              that it folds to one line. An organization owner finds the
              submitted reflections there, open.
            </p>
            <p>
              Beside the questions is what the session recorded: tasks that
              failed or took twice the expected time, hesitations and errors, a
              task rated easy that went badly, and notes teammates took while
              observing. Answer from that, not from memory.
            </p>
            <p>
              Under the results, <strong>How the session was run</strong> sums
              up each part in one line: the corrections made while logging,
              notes from observers, agreement with co-raters and events captured
              from the system under test. Open a line to see it in full.{" "}
              <em>Corrections</em> opens by itself when a task was reset or
              marked successful with nothing counted, and the reset task's row
              is marked <em>reset</em>. Opened from the co-rate page, the page
              opens <em>Agreement</em>. Corrections are entries undone, tasks
              reset or revisited, the timer reset, and tasks marked successful
              with nothing counted. A reset task was attempted twice, so its
              recorded time and errors describe only the second attempt.
              Corrections are recorded from the live cockpit; a session run
              before that shows as not recorded, rather than as clean.
            </p>
            <HelpScreenshot
              src="/help/24-session-run.png"
              alt="How the session was run, with Corrections open on a reset task, lines for observer notes and agreement, and below them a session review that waits for your reflection"
              caption="A reset task was attempted twice; its line says so, and its row in the table is marked reset."
            />
            <HelpScreenshot
              src="/help/21-reflection.png"
              alt="A reflection draft on a completed session, beside what the session recorded and notes from an observer"
              caption="A reflection in progress, with the session's recorded evidence beside the questions."
            />
            <ul>
              <li>
                Your reflection is a <strong>private draft</strong> until you
                submit it. Each answer needs at least a sentence.
              </li>
              <li>
                <strong>Submitting is final.</strong> After that you can read
                what teammates wrote about the same session, once they have
                submitted theirs too.
              </li>
              <li>
                Organization owners never read drafts. They read a submitted
                reflection while the session is in the organization where the
                reflection was first saved. One first saved while the session
                was in no organization, or in one that has since been deleted,
                is read by the owner of the organization the session is in now.
                If a project moves, its new owner does not read the others, and
                the earlier owner reads them again only if it comes back.
                Submitted reflections that you can read are included in the data
                export.
              </li>
            </ul>
            <p>
              <strong>Session review.</strong> In an organization, a completed
              session also has a review from the instructor, under the results.
            </p>
            <ul>
              <li>
                The owner of the organization comments on the whole session or
                on one task, at a time in it if they like, and can give a
                decision: <em>Fine as it is</em>, <em>Run it again</em> or{" "}
                <em>Discuss in class</em>. The last two need a reason.
              </li>
              <li>
                Everyone else who can open the session, on its team or not,
                reads it once they have submitted their own reflection, for the
                same reason teammates' reflections wait.
                Until then the card shows none of it, and once something has
                been written it says{" "}
                <em>
                  There is a review thread on this session. Submit your
                  reflection above to read it.
                </em>
              </li>
              <li>
                The team can then reply, or write first with{" "}
                <em>Ask your instructor</em>.
              </li>
              <li>
                <strong>Posts stay as written.</strong> A post cannot be edited
                or removed on its own, so leave out the participant's name. A
                new decision is added below the old one, and the latest counts.
                Deleting the session deletes its review too, and the page
                warns whoever is about to do it.
              </li>
              <li>
                A project moved to another organization does not take its
                reviews along.
              </li>
              <li>
                The data export has the posts that the person exporting can
                read. A session they have not reflected on adds none, unless
                they own the organization.
              </li>
            </ul>
            <HelpScreenshot
              src="/help/31-session-review.png"
              alt="An instructor's review of a session: a comment on the schedule task at 1:04, a reply from the team, and the decision Discuss in class"
              caption="Reviewing a session. Everyone else reads this after submitting their own reflection."
            />
          </HelpSection>

          {/* ── 14. Anonymizing ────────────────────────────────────── */}
          <HelpSection
            id="data-protection"
            title={HELP_SECTIONS["data-protection"]}
            icon={<ShieldOff className="h-5 w-5 text-primary" />}
          >
            <p>
              <strong>Anonymize</strong>, in the <em>More actions</em> menu
              (the three dots) of a completed session you ran,
              replaces the participant's name with a random identifier and
              removes their email, notes, and custom field values. Their age,
              gender, occupation, tech proficiency, every metric, and the
              answers to every questionnaire, including ones you wrote, are
              kept, so the analysis is unaffected.
            </p>
            <HelpScreenshot
              src="/help/22-anonymize.png"
              alt="The confirmation dialog for anonymizing a participant"
              caption="Anonymizing asks for confirmation, because it applies to every session of that participant and cannot be undone."
            />
            <p>
              Identity belongs to the participant, not the session, so this
              applies to <strong>every session</strong> that participant took
              part in. It cannot be undone. Photos and recordings the
              participant captured stay private: they are only visible to
              whoever ran the session.
            </p>
            <p>
              Anonymizing changes the participant's record. A name typed in an
              observer note, a reflection or a session review stays as it was
              written, so leave names out of them.
            </p>
          </HelpSection>

          {/* ── 15. Class overview ─────────────────────────────────── */}
          <HelpSection
            id="class-overview"
            title={HELP_SECTIONS["class-overview"]}
            icon={<LayoutList className="h-5 w-5 text-primary" />}
          >
            <p>
              Owners of an organization see a <strong>class overview</strong>{" "}
              at the top of the organization page: one row per project, so you
              can see which teams need something without opening each one.
              Projects waiting for your review come first, then projects with
              warnings, then the rest.
            </p>
            <HelpScreenshot
              src="/help/23-class-overview.png"
              alt="The class overview table, one row per project with inspection, protocol, review, sessions, sessions reviewed, consent, order, co-rating, observation and reflection"
              caption="Four teams at different stages. The first row is waiting for your review."
            />
            <p>
              Each column is the evidence a learning objective asks for, where
              the platform records it:
            </p>
            <ul>
              <li>
                <strong>Inspection</strong>: passes in so far, or merged with
                the share of problems evaluators found in common.
              </li>
              <li>
                <strong>Protocol</strong>: warnings the protocol review still
                raises, such as tasks that lead the participant.
              </li>
              <li>
                <strong>Review</strong>: where the instructor review stands.
              </li>
              <li>
                <strong>Reviewed</strong>: of the completed sessions, how many
                an instructor has given a decision on.
              </li>
              <li>
                <strong>Consent</strong>, <strong>Order</strong>,{" "}
                <strong>Co-rated</strong>, <strong>Observed</strong>,{" "}
                <strong>Reflected</strong>: of the completed sessions, how many
                have consent on file, a counterbalanced task order, a second
                rater, an observer, and a submitted reflection. Order is only
                expected once a protocol has four measured tasks.
              </li>
            </ul>
            <p>
              A project with a session whose latest review post is from the
              team says so under <em>Needs attention</em>, with a link to that
              session, and comes first with the projects waiting for your
              review. Unlike the columns, this includes pilot sessions.
            </p>
            <p>
              Pilot sessions are not counted, because they rehearse a protocol
              before approval. The overview shows only what you are already
              allowed to read: an inspection still collecting passes shows its
              progress, not its findings.
            </p>
            <p>
              Two things it cannot tell you, so it does not pretend to: whether a
              team's report states the uncertainty of its results, and whether a
              warning was dismissed for a good reason. Those still need reading.
            </p>
          </HelpSection>

          {/* ── 16. Summarising a study ────────────────────────────── */}
          <HelpSection
            id="session-summary"
            title={HELP_SECTIONS["session-summary"]}
            icon={<Sparkles className="h-5 w-5 text-primary" />}
          >
            <p>
              After a team has run its sessions, the same problem usually
              appears in several of them, described differently each time.
              Pulling that together is the same work the inspection does across
              evaluators, with the evidence spread across sessions instead, and
              it can be proposed the same way. On the <em>Sessions</em> tab of a
              study, <strong>Summarise the sessions</strong> asks a model which
              observations point to one problem.
            </p>
            <p>
              It is off unless the organization has turned model suggestions on,
              and it refuses until your team has written at least one problem of
              its own. A summary is for what you might have missed, not a
              substitute for looking. Each proposal shows how many sessions it
              draws on, because a problem seen in four sessions is worth more
              than one seen once, and accepting it writes the problem you would
              have written by hand, marked as assisted, with those sessions
              attached as evidence.
            </p>
            <HelpScreenshot
              src="/help/26-session-summary.png"
              alt="The session summary card on a study's Sessions tab, with three proposed problems, how many sessions each draws on, and an Accept button beside each"
              caption="Three problems proposed across three sessions. The one seen in three matters more than the one seen in one, and nothing is written until someone accepts it."
            />
            <p>
              <strong>What is sent.</strong> Always: what your team wrote, the
              observer notes and the moderator's recorded corrections. Sessions
              are numbered 1, 2, 3, so no name, email, id or date goes with
              them.
            </p>
            <p>
              <strong>What participants wrote is different.</strong> Their
              answers are their words, given under a consent text that probably
              said nothing about a model, so sending them is off by default and
              decided per study rather than per organization, on the study's
              overview. It cannot be turned on until the consent text carries
              the sentence about automated processing, which <em>Build it</em>{" "}
              will add for you, and it then applies only to sessions whose
              participant accepted <em>after</em> that moment. A session that
              kept its consent text must also have kept the sentence, so
              removing it from the study's text later stops sending the answers
              of anyone who consents after the edit.
            </p>
            <p>
              That last point is the one worth knowing before you recruit.
              Turning this on stamps the moment it was turned on, so a study
              whose sessions have already run can never include their answers,
              however it is set afterwards. Switching it off and on again does
              not change that in either direction. The same card tells you where
              a study stands: how many sessions are eligible, how many consented
              before the clause, how many never consented, and how many are
              pilots.
            </p>
          </HelpSection>

          {/* ── 17. Numbers entered during a task ─────────────────── */}
          <HelpSection
            id="during-task"
            title={HELP_SECTIONS["during-task"]}
            icon={<ListOrdered className="h-5 w-5 text-primary" />}
          >
            <p>
              Some tasks are a list of steps, with one short number to note at
              each: the participant reads six meters, one after the other, and
              writes down each value. Instead of paper, the numbers can be
              entered on the participant’s own device while the task runs.
            </p>
            <div>
              <p className="font-medium">Creating the fields</p>
              <ol>
                <li>
                  In a task’s questions, add a question of type{" "}
                  <Badge variant="secondary">Number</Badge> and set it to{" "}
                  <em>During the task</em> (the other choice, <em>At the end</em>,
                  asks it after the task like any other question).
                </li>
                <li>
                  For several at once, press <em>Add step fields</em>, choose how
                  many (1 to 20) and a name, and it adds numbered fields. For six
                  meters, type 6 and <em>Meter</em> as the name (the default
                  is <em>Step</em>), and you get <em>Meter 1</em> to{" "}
                  <em>Meter 6</em>, each a number field during the task.
                </li>
              </ol>
            </div>
            <div>
              <p className="font-medium">What the participant sees</p>
              <p>
                While the evaluator is on that task, the participant’s screen
                shows all the fields at once, beside a keypad with 0 to 9, ½, ¼
                and ¾, and an <em>I didn’t catch it</em> key (<em>Não percebi</em> when
                the participant’s screen is in Portuguese). Each tap is saved
                at once, with no submit button. The fields close when the
                evaluator records the ease rating (SEQ) or skips the task, so the
                participant has time to finish the last step.
              </p>
              <HelpScreenshot
                src="/help/33-during-task-mobile.png"
                width={375}
                height={812}
                alt="A participant's phone with three number fields and a keypad"
                caption="The fields and the keypad on the participant's phone, while the task runs."
              />
            </div>
            <div>
              <p className="font-medium">What the evaluator sees</p>
              <p>
                In live mode, an <em>Answers during the task</em> panel lists
                the fields with each number as it arrives, and a dash for a field
                that is still blank. It appears only in sessions where the
                participant uses their own device. Without one, the same fields
                appear in the end-of-task dialog under <em>During the task</em>,
                and the evaluator types the numbers when the task ends. Fields
                left empty there are not saved.
              </p>
              <p>
                A participant who is still answering the previous task’s
                questions gets the fields after that. Until then the panel says{" "}
                <em>Not on the participant’s screen yet</em>.
              </p>
            </div>
            <div>
              <p className="font-medium">Three different results</p>
              <p>
                <em>I didn’t catch it</em>, 0 and a blank are not the same. A 0
                is a number the participant entered. <em>I didn’t catch it</em>{" "}
                says they could not read the value. A blank means they never
                filled the field. The <em>Answers</em> tab of the session shows
                the number, <em>Didn’t catch it</em> or <em>Blank</em>, and the
                export has an <code>answer_state</code> column that says{" "}
                <code>answered</code>, <code>not_understood</code> or{" "}
                <code>blank</code>. Opening the CSV directly in Excel can garble ½
                and accented letters, so import it as UTF-8, and use the{" "}
                <code>number_value</code> column for calculations, where 1½ is
                1.5.
              </p>
            </div>
            <div>
              <p className="font-medium">If the connection drops</p>
              <p>
                Answers given without a connection stay on the tablet and are
                sent when it returns. While the fields are open, the tablet
                shows{" "}
                <em>No connection. Your answers are kept on this device.</em>{" "}
                If some are still unsent when the fields close, the screens after
                them show{" "}
                <em>Some answers have not been sent yet. Keep this page open.</em>{" "}
                and the thank-you screen is held back. Keep the page open until
                that message is gone.
              </p>
            </div>
            <div>
              <p className="font-medium">Resetting and going back</p>
              <p>
                <em>Reset Task</em> asks for confirmation first. It then empties
                the fields on both sides, and the participant gets them again,
                blank. Going back to a task that is
                already closed does not reopen its fields.
              </p>
            </div>
            <div>
              <p className="font-medium">Correcting a number</p>
              <p>
                On the session’s <em>Edit Data</em> page, a number or{" "}
                <em>Didn’t catch it</em> can be corrected. The change is recorded
                as a correction (the export has a <code>corrected_at</code>{" "}
                column), but the session page shows the corrected number
                without any mark, and the times of the participant’s own answer are left
                as they were. If the participant’s tablet sends something later,
                the correction stands.
              </p>
            </div>
            <div>
              <p className="font-medium">Advice</p>
              <ul>
                <li>Use one browser tab per tablet.</li>
                <li>Do not edit the template while a session is running.</li>
              </ul>
            </div>
          </HelpSection>

          {/* ── 18. Screening and limits on shared links ─────────── */}
          <HelpSection
            id="screening"
            title={HELP_SECTIONS.screening}
            icon={<UserCheck className="h-5 w-5 text-primary" />}
          >
            <p>
              A shared link can ask a few questions before anyone joins, accept
              only some of the answers, and limit how many people join with each.
              For a ticket app, that could be twelve people, at most three of
              whom hardly ever take the bus.
            </p>
            <p>
              A shared link is for at least 2 people. For one person, use a
              personal link, which has no screening questions.
            </p>
            <div>
              <p className="font-medium">Setting it up</p>
              <ol>
                <li>
                  In the template’s <em>Edit</em> tab, under{" "}
                  <em>Participant Fields</em>, add each question as a{" "}
                  <Badge variant="secondary">Single Choice</Badge> field with at
                  least two answers. Participants see the field’s name as the
                  question, so write it for them.
                </li>
                <li>
                  In{" "}
                  <Link to="/sessions/new" className="text-primary hover:underline">
                    New Session
                  </Link>
                  , pick the template and open the <em>Shared Link</em> tab.
                  Under <em>Screening questions</em>, tick{" "}
                  <em>Ask before joining</em> on each question you want to ask.
                </li>
                <li>
                  Tick <em>Accept</em> beside each answer that can take part. To
                  limit how many people join with that answer, write the number
                  in the box beside it. An empty box means no limit.
                </li>
                <li>
                  In <em>Stop after</em>, write how many people the link takes in
                  all, or leave it empty for no total. This works without
                  screening questions too.
                </li>
                <li>
                  Press <em>Generate Shared Link</em>. Afterwards you can still
                  change the limit of an accepted answer. The questions, the
                  answers you accept and the total stay as they are, so to change
                  those, close the link and make a new one.
                </li>
              </ol>
              <HelpScreenshot
                src="/help/34-screening-setup.png"
                alt="The Shared Link tab: a question about how often people take the bus, with two of its three answers accepted and one of them limited to 3 people"
                caption="Accepting two answers out of three, with a limit on one of them."
              />
            </div>
            <div>
              <p className="font-medium">What the participant sees</p>
              <ol>
                <li>
                  The study’s name and tasks, then{" "}
                  <em>A few questions first</em>. Every question needs an answer
                  before <em>Continue</em>. If the link already has all its
                  people, they see <em>This study is full</em> instead.
                </li>
                <li>
                  If their answers fit and there is room, the consent text, when
                  the study has one, and the details you chose to collect. The
                  screening questions are not asked again.
                </li>
                <li>
                  <em>Join</em> checks again and takes the place. Until then
                  nothing is reserved, so somebody can pass the questions and
                  still find at <em>Join</em> that the last place has gone.
                </li>
              </ol>
              <p>
                Somebody whose answers do not fit is thanked and told that the
                study is looking for people with a different profile, or that it
                already has enough people who answered as they did. If the last
                place has gone, they are told that the study is full. The message
                does not say which question or answer decided it. All of this is
                in English or Portuguese, like the rest of the participant’s
                screens, but your questions and answers stay in the language you
                wrote them in.
              </p>
            </div>
            <div>
              <p className="font-medium">What is kept</p>
              <p>
                Of somebody turned away because of an answer or its limit, no
                answer, name or time is kept. Only a count goes up.
              </p>
              <p>
                The screening answers of somebody who joins are saved with their
                other participant fields, on their page under{" "}
                <em>Extra Info</em>. Somebody who joins without a name is not in
                your list of participants: open their page from the template’s{" "}
                <em>Participants</em> tab. The data export (CSV or JSON) lists
                them in <code>participant_fields</code>. The PDF report does not
                include them.
              </p>
              <p>
                Anonymizing a participant removes those fields. Anonymizing does not change the numbers on the link, so an answer
                to a screening question can sometimes still be worked out.
              </p>
            </div>
            <div>
              <p className="font-medium">Following a link</p>
              <p>
                The template’s <em>Sessions</em> tab has a{" "}
                <em>Shared links</em> card. Only the person who made a link sees
                it there: others in the team do not. For each link it
                shows how many have joined and, while the link is open,{" "}
                <em>Copy link</em> and <em>Close link</em>. Closing stops new people from joining and
                leaves the sessions already created as they are. Open links
                come first, then closed ones, the newest first in each. The card
                shows the first three, with a button for the others when there
                are more. An open link that turns people away because the
                template changed is always shown.
              </p>
              <HelpScreenshot
                src="/help/36-shared-links.png"
                alt="The Shared links card: 4 of 12 joined, and a table with how many joined with each answer, its limit and how many were turned away"
                caption="Four of twelve have joined, and the group that hardly ever takes the bus is full."
              />
              <ul>
                <li>
                  <strong>Joined</strong>: the places taken with each accepted
                  answer.
                </li>
                <li>
                  <strong>Limit</strong>: change it here while the link is open. It is saved when you
                  press Enter or leave the box.
                </li>
                <li>
                  <strong>Turned away, group full</strong>: how many times
                  somebody was refused because that answer had reached its limit.
                </li>
                <li>
                  <strong>Not eligible</strong>: how many times somebody gave an
                  answer you do not accept.
                </li>
              </ul>
              <p>
                The counts of refused people are attempts, not people: somebody
                who tries twice counts twice. Finding the whole study full, or the
                link closed, is not counted. A link that has reached its total
                still says <em>Open</em>, but takes nobody else.
              </p>
            </div>
            <div>
              <p className="font-medium">When somebody does not show up</p>
              <p>
                On a link with screening questions or a total, a place taken by
                somebody who then gives up, or who reloads the page after a{" "}
                <em>Join</em> that failed, stays taken. Deleting that person’s
                session does not free the place. To let somebody else in:
              </p>
              <ul>
                <li>
                  If the link has not reached its total, raise the limit of the
                  answer that is short.
                </li>
                <li>
                  If it has, make a new link with limits for only those still
                  missing, since it counts from zero.
                </li>
                <li>
                  For one missing person, use a personal link and check the
                  answers yourself, as it asks no screening questions.
                </li>
              </ul>
            </div>
            <div>
              <p className="font-medium">Good to know</p>
              <ul>
                <li>
                  It is a filter, not a lock. A refused person can open the link
                  again and give other answers, and somebody who has the link can
                  join more than once and fill its places.
                </li>
                <li>
                  Only <em>Single Choice</em> participant fields can screen, and
                  the questions and limits belong to one link: a new link starts
                  without them.
                </li>
                <li>
                  While a link is open, do not delete a question it asks or change
                  the wording of an answer it accepts. A deleted question makes
                  the link turn everyone away, and making the question again does
                  not bring it back. Nobody can be accepted with an answer the
                  question no longer has. The card says so when it happens, but
                  only on your own links: a teammate’s link may depend on the
                  question too.
                </li>
              </ul>
            </div>
          </HelpSection>

          {/* ── 19. Questionnaires you write ─────────────────────── */}
          <HelpSection
            id="questionnaires"
            title={HELP_SECTIONS.questionnaires}
            icon={<ListChecks className="h-5 w-5 text-primary" />}
          >
            <p>
              SUS, NASA-TLX and UEQ-S ask about usability, workload and user
              experience. When your study needs to know something they do not
              ask, such as whether people trust a payment step, write a
              questionnaire of your own. The example here is{" "}
              <em>Confidence with the ticket app</em>, four items about finding
              a ticket and trusting it.
            </p>
            <div>
              <p className="font-medium">Its score is not a benchmark</p>
              <p>
                A questionnaire you make up has not been validated. Its score
                describes how these participants answered these items. It cannot
                be compared with published results the way a SUS score can, so
                use it beside a validated questionnaire, not instead of one.
              </p>
              <p>
                You can also type in a published questionnaire. Its validation
                only holds if the items, scale and score match the original
                exactly. If anything differs, treat it as one you made up.
              </p>
            </div>
            <div>
              <p className="font-medium">Writing it</p>
              <ol>
                <li>
                  In the template editor, open <em>Questionnaires</em>. Under{" "}
                  <em>Questionnaires you write</em>, press{" "}
                  <em>Add a questionnaire</em> and give it a name.
                </li>
                <li>
                  <strong>Scale.</strong> Choose <em>1 to 5</em>,{" "}
                  <em>1 to 7</em>, <em>0 to 10</em> or <em>Other</em>. A scale
                  starts at 0 or 1 and has 2 to 11 points.
                </li>
                <li>
                  <strong>End labels.</strong> Name both ends of the scale, for
                  example “Strongly disagree” and “Strongly agree”. An item can
                  have end labels of its own.
                </li>
                <li>
                  <strong>Items.</strong> Write 2 to 50. Each one should ask one
                  thing: somebody who found the app quick but not easy cannot
                  answer “quick and easy to use”.
                </li>
                <li>
                  <strong>Reversed items.</strong> Tick <em>Reversed</em> when
                  agreeing means the opposite of what the other items measure,
                  such as “I was unsure whether my ticket was valid.” It is then
                  scored the other way round, so that a high score means the
                  same for every item: on a 1 to 5 scale, an answer of 5 counts
                  as 1. “I never got lost” is not reversed, because agreeing
                  with it is good.
                </li>
                <li>
                  <strong>Subscales.</strong> Items about the same thing can
                  share a subscale, such as “Finding” or “Trust”, which then has
                  a score of its own. Give each subscale at least two items. An
                  item without a subscale counts only in the overall score.
                </li>
                <li>
                  <strong>Average or total.</strong>{" "}
                  <em>Average of the items</em> keeps the score on the scale.{" "}
                  <em>Total of the items</em> adds them up. With four items from
                  1 to 5, the average runs from 1 to 5 and the total from 4 to
                  20. Choose the average, unless you are copying a published
                  questionnaire that uses a total. With a total, subscales with
                  different numbers of items cannot be compared.
                </li>
                <li>
                  <strong>Source.</strong> If you typed in a published
                  questionnaire, cite it here. Leave it empty for one you made
                  up.
                </li>
              </ol>
              <p>
                <em>What the participant sees</em> is a preview you can answer.
                It shows what each reversed item counts as, and the score once
                every item has an answer. After you save, the protocol review
                points out a subscale with only one item and items that may ask
                two things at once.
              </p>
              <p>
                When an instructor reviews the template, adding, changing or
                removing a questionnaire withdraws the approval, and the
                protocol goes back to draft. See{" "}
                <a href="#review" className="text-primary hover:underline">
                  section {helpNumber("review")}
                </a>
                .
              </p>
            </div>
            <HelpScreenshot
              src="/help/37-own-questionnaire.png"
              alt="The questionnaire editor: the scale and the items, two of them ticked as reversed, beside a preview that has been answered"
              caption="Writing a questionnaire, with the preview showing what a reversed answer counts as and the score."
            />
            <div>
              <p className="font-medium">What the participant sees</p>
              <p>
                Your questionnaires come last, after the interview questions,
                SUS, NASA-TLX and UEQ-S, whichever of them the study has. Each
                item has numbered buttons and its two end labels.{" "}
                <em>Submit</em> works once every item has an answer.
              </p>
              <p>
                Participants see your text exactly as you wrote it, whichever
                language their screen is in. Only the buttons and messages
                around it follow their language. Set{" "}
                <em>Language of the text</em> to the one you wrote in, so that a
                screen reader pronounces it correctly.
              </p>
              <p>
                When the participant answers on their own device, the cockpit
                waits after the last task while they finish. SUS counts as
                answered only when all ten items have an answer.{" "}
                <em>Skip waiting</em> leaves the cockpit.
              </p>
              <p>
                Write your questionnaires before the sessions start. If you add
                one after a session has started, a participant who had already
                joined is asked it only if they reload the page. The cockpit
                usually waits for it all the same. You can type the answers in
                later with <em>Edit Data</em>.
              </p>
            </div>
            <div>
              <p className="font-medium">Once somebody has answered it</p>
              <ul>
                <li>
                  Saving a change to it, even to its name or source, starts a
                  new version. The answers already given stay with the earlier
                  version and its wording.
                </li>
                <li>
                  The results show the two versions apart and never average them
                  together.
                </li>
                <li>
                  A session that answered the earlier version is not asked the
                  new one.
                </li>
                <li>
                  Going back to the original wording after a save still leaves
                  you on a newer version. The results keep it apart from the
                  first.
                </li>
                <li>
                  Removing it stops new sessions from asking it. Its answers are
                  kept.
                </li>
              </ul>
              <p>
                Let one person at a time change a questionnaire. Saving from a
                page that was opened before somebody else’s change can replace
                their wording.
              </p>
            </div>
            <div>
              <p className="font-medium">Reading its score</p>
              <p>
                On the session’s page and in Analytics, your questionnaires are
                marked <em>Written for this study</em>.{" "}
                <em>Earlier version</em> means a later version replaced it.{" "}
                <em>No longer asked</em> means it was removed. The report says
                the last two beside the name, but not that you wrote the
                questionnaire, so say that yourself when you share it.
              </p>
              <ul>
                <li>
                  <strong>The session’s page</strong>: the{" "}
                  <em>Questionnaires</em> tab shows the score, the subscales and
                  the answer to each item, with what a reversed one counts as.
                </li>
                <li>
                  <strong>Analytics</strong>: the <em>Questionnaires</em> table
                  has a row for the current version, and for each earlier or
                  removed one answered in a completed session that is not a
                  pilot, with how many sessions it counts, the mean score, its
                  95% interval (from two sessions on) and the subscales.
                </li>
                <li>
                  <strong>The report</strong>: each session lists the score and
                  the subscales, with the source when there is one.
                </li>
                <li>
                  <strong>Export Data</strong>:{" "}
                  <code>custom_questionnaire_items</code> has the wording of
                  every item in every version, and{" "}
                  <code>questionnaire_scores</code> has the overall and subscale
                  scores of each session, with NASA-TLX and UEQ-S too.
                </li>
                <li>
                  <strong>Comparing two versions of a design</strong> names your
                  questionnaires but does not compare them.
                </li>
              </ul>
            </div>
            <HelpScreenshot
              src="/help/38-own-questionnaire-result.png"
              alt="A session's Questionnaires tab: the score of a questionnaire written for the study, its subscales and the answer to each item, above the SUS score"
              caption="A questionnaire you wrote, on the session's page."
            />
            <div>
              <p className="font-medium">Who sees it, and copies</p>
              <p>
                Whoever can edit the template can read and change its
                questionnaires. If the template is public, anyone with an
                account can read them and copy them. The answers are seen by
                whoever ran the session and, when the study is shared with an
                organization, by its owners, its members and the students who
                have access to the study there.
              </p>
              <p>
                <em>Duplicate</em> copies the questionnaires as they are now,
                with their source, but no answers and no earlier versions.
                Changing the copy does not change the original.
              </p>
            </div>
            <div>
              <p className="font-medium">What is kept</p>
              <p>
                Each answer is a number on the scale, never text. Anonymizing a
                participant keeps their answers, as it keeps every other
                measurement. The answers are never sent to a model, whatever the
                study’s setting for participants’ text says.
              </p>
              <p>
                A number can still be personal. If an item asks about something
                personal, such as health or feelings, say so in the consent
                text.
              </p>
            </div>
          </HelpSection>

          {/* ── 20. Coding open answers ──────────────────────────── */}
          <HelpSection
            id="coding"
            title={HELP_SECTIONS.coding}
            icon={<Tags className="h-5 w-5 text-primary" />}
          >
            <p>
              A code is a short label you put on what somebody wrote, so that
              answers in different words can be counted together. With codes you
              can say that three of five people had trouble finding something,
              instead of quoting three sentences.
            </p>
            <div>
              <p className="font-medium">An example</p>
              <p>
                A study of a ticket app has the codes <code>NAV</code> (trouble
                finding something), <code>TERM</code> (a word was unclear) and{" "}
                <code>TRUST</code> (unsure whether it worked). Three answers:
              </p>
              <ul>
                <li>
                  “I couldn’t find the pay button” gets <code>NAV</code>.
                </li>
                <li>
                  “What is zone 2? And where do I change it?” gets{" "}
                  <code>TERM</code> and <code>NAV</code>.
                </li>
                <li>“Nothing, really” gets none.</li>
              </ul>
            </div>
            <div>
              <p className="font-medium">The three steps</p>
              <ol>
                <li>
                  <strong>Write the codes.</strong> In the template, open{" "}
                  <em>Coding</em>. Give each code a short name and say when it
                  applies. Read a few answers first: they show which codes you
                  need.
                </li>
                <li>
                  <strong>Tag the answers.</strong> On a session’s page, open{" "}
                  <em>Answers</em> and press <em>Add codes</em> under an open
                  answer. An answer can have several codes, or none.
                </li>
                <li>
                  <strong>Read the matrix.</strong> Back in <em>Coding</em>, the
                  table shows how often each code was used in each session.
                </li>
              </ol>
            </div>
            <HelpScreenshot
              src="/help/39-coding.png"
              alt="The Coding tab: the code book with four codes and what each one means, and below it the matrix of codes by session"
              caption="The code book, and how often each code was used."
            />
            <div>
              <p className="font-medium">Suggestions from a model on your computer</p>
              <p>
                <em>Suggest codes</em>, at the top of <em>Answers</em>, asks a
                model that runs on your own computer to propose codes from your
                code book. A proposal has a dashed border and counts only once
                you accept it. The model makes mistakes, for example with “it
                was not slow”, so read each answer. An accepted one is marked{" "}
                <em>suggested</em>, there and in the exported data.
              </p>
              <p>The button works when:</p>
              <ul>
                <li>somebody has coded an answer of the study by hand;</li>
                <li>
                  the study’s organization lets a model read participants’
                  answers, and this participant agreed to a consent text that
                  says so after that was turned on. See{" "}
                  <a href="#session-summary" className="text-primary hover:underline">
                    section {helpNumber("session-summary")}
                  </a>
                  . Pilots are left out.
                </li>
              </ul>
              <p>
                The model gets the question, the answer as it was written, and
                your codes. Avalux adds no names or dates. They go to your computer and nowhere else, and
                models that run on Ollama’s cloud are not offered.
              </p>
            </div>
            <HelpScreenshot
              src="/help/40-suggested-codes.png"
              alt="The Answers tab with codes suggested under two interview answers, each with a button to accept and one to dismiss"
              caption="Suggested codes, waiting to be accepted or dismissed."
            />
            <div>
              <p className="font-medium">Setting it up, once per computer</p>
              <ol>
                <li>
                  Install Ollama from ollama.com. The recommended model needs
                  about 6 GB of disk and is comfortable with a graphics card of
                  8 GB. Without one it is much slower.
                </li>
                <li>
                  In a terminal, run <code>ollama pull ministral-3:8b</code>.
                </li>
                <li>
                  Let this site use it. On Windows, run{" "}
                  <code>setx OLLAMA_ORIGINS "https://avalux.pt"</code>. On macOS,
                  run{" "}
                  <code>launchctl setenv OLLAMA_ORIGINS "https://avalux.pt"</code>
                  . Then quit Ollama from its icon and open it again. On Linux,
                  run <code>sudo systemctl edit ollama.service</code>, add{" "}
                  <code>Environment="OLLAMA_ORIGINS=https://avalux.pt"</code>{" "}
                  under <code>[Service]</code>, and run{" "}
                  <code>sudo systemctl restart ollama</code>. If you run
                  Avalux at another address, use that one.
                </li>
                <li>
                  Press <em>Suggest codes</em>. The browser asks whether the
                  site may reach your computer: allow it.
                </li>
              </ol>
              <p>
                It was tried in Chrome. Other browsers may refuse the
                connection.
              </p>
            </div>
          </HelpSection>
        </div>
      </div>
    </PageWrapper>
  );
}
