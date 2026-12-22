import { useRef, useState } from "react";
import { CheckCircle2, Lock, MessagesSquare, RotateCcw, Send } from "lucide-react";
import { toast } from "sonner";
import { HelpButton } from "@/components/help/help-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/hooks/use-auth";
import { useMyOrgs } from "@/hooks/use-orgs";
import { useSessionReflections } from "@/hooks/use-reflections";
import {
  useOnSessionTeam,
  usePostSessionReview,
  useSessionReview,
  useSessionReviewCount,
} from "@/hooks/use-session-review";
import type { OrgRole } from "@/lib/review-gate";
import {
  DECISION_LABEL,
  REVIEW_DECISIONS,
  canPost,
  canReadThread,
  currentDecision,
  formatMoment,
  parseMoment,
  reviewViewer,
  validateReviewPost,
  type ReviewViewer,
} from "@/lib/session-review";
import { cn } from "@/lib/utils";
import type {
  OrganizationMember,
  SessionReviewDecision,
  SessionReviewMessage,
  TaskResultWithRelations,
  TestSession,
} from "@/types";

const DECISION_ICON = {
  fine: CheckCircle2,
  redo: RotateCcw,
  discuss: MessagesSquare,
} as const;

const DECISION_TONE: Record<SessionReviewDecision, string> = {
  fine: "text-green-700 dark:text-green-400",
  redo: "text-amber-700 dark:text-amber-400",
  discuss: "text-primary",
};

/** Select has no empty value. */
const WHOLE_SESSION = "session";

interface Draft {
  body: string;
  /** A task id, or the whole session. */
  about: string;
  /** As typed. */
  time: string;
}
const EMPTY_DRAFT: Draft = { body: "", about: WHOLE_SESSION, time: "" };

interface CardProps {
  session: { id: string; status: TestSession["status"]; org_id: string | null };
  /** In the session's order, which numbers the tasks. */
  taskResults: TaskResultWithRelations[];
}

/**
 * The instructor's review of a completed session, and what the team answered.
 *
 * The instructor reads and writes at any time. Everyone else reads it once they
 * have submitted their own reflection, and until then learns only whether
 * something is there. The database holds these rules (migration 068); the card
 * explains them.
 */
export function SessionReviewCard(props: CardProps) {
  if (props.session.status !== "completed") return null;
  // Keyed, so a half-typed post never follows the reader to another session.
  return <ReviewCard key={props.session.id} {...props} />;
}

/**
 * No answer, and not for want of asking. A query that failed is "pending" again
 * while it is fetched once more, so its status alone would flicker.
 */
function unread(q: { data: unknown; isError: boolean; isFetched: boolean }): boolean {
  return q.data === undefined && (q.isError || q.isFetched);
}

/** Supabase errors are plain objects with a message, not always an Error. */
function messageOf(e: unknown): string | undefined {
  return (e as { message?: string } | null)?.message || undefined;
}

function ReviewCard({ session, taskResults }: CardProps) {
  const { user } = useAuth();
  const inOrg = session.org_id !== null;
  const orgs = useMyOrgs({ enabled: inOrg });
  const reflections = useSessionReflections(session.id);
  // Here, above everything that decides what to draw, so nothing read again
  // can lose it.
  const [draft, setDraft] = useState(EMPTY_DRAFT);

  const members = orgs.data?.find((o) => o.id === session.org_id)?.organization_members;
  const orgRole: OrgRole = members?.find((m) => m.user_id === user?.id)?.role ?? "none";
  const roleKnown = !!user && (!inOrg || orgs.data !== undefined);
  // An owner is the instructor whoever is on the team, so theirs neither waits
  // for this answer nor fails with it.
  const isOwner = orgRole === "owner";
  const onTeam = useOnSessionTeam(session.id, !!user && !isOwner);
  const viewer =
    roleKnown && (isOwner || onTeam.data !== undefined)
      ? reviewViewer({ orgRole, onTeam: onTeam.data ?? false })
      : null;

  const submitted = reflections.data?.filter((r) => r.submitted_at);
  const reflected = !!submitted?.some((r) => r.user_id === user?.id);
  const readable = viewer !== null && canReadThread(viewer, reflected);
  const locked = viewer !== null && !readable && submitted !== undefined;

  const thread = useSessionReview(session.id, readable);
  const count = useSessionReviewCount(session.id, locked);

  // What decides which card this is. The instructor's does not depend on the
  // reflections: when they cannot be read, only their number is missing.
  const deciding = [
    ...(inOrg ? [orgs] : []),
    ...(roleKnown && !isOwner ? [onTeam] : []),
    ...(viewer === null || viewer === "instructor" ? [] : [reflections]),
  ];
  const undecided = deciding.find(unread);
  if (undecided) {
    return (
      <Frame>
        <LoadError error={undecided.error} />
      </Frame>
    );
  }
  if (!user || viewer === null || (!readable && !locked)) return null;

  const shown = readable ? thread : count;
  const failed = shown.isError || unread(shown);
  // Outside an organization there is no instructor to wait for, so the card is
  // there only when it holds posts.
  const hasPosts = readable ? !!thread.data?.length : !!count.data;
  if (!inOrg && !hasPosts && !failed) return null;

  const messages = readable ? thread.data : undefined;
  const loading = shown.data === undefined && !failed;

  return (
    <Frame badge={messages && <DecisionBadge messages={messages} />}>
      {loading && <p className="text-muted-foreground">Loading...</p>}
      {failed && <LoadError error={shown.error} />}
      {locked && count.data !== undefined && (
        <p className="flex items-start gap-2 text-muted-foreground">
          <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            {count.data > 0
              ? "There is a review thread on this session. Submit your reflection above to read it."
              : `Your instructor's review of this session will appear here. You can read it${
                  viewer === "team" ? ", and ask about the session," : ""
                } once you have submitted your reflection.`}
          </span>
        </p>
      )}
      {messages && messages.length > 0 && (
        <Thread
          messages={messages}
          viewer={viewer}
          userId={user.id}
          members={members}
          taskResults={taskResults}
        />
      )}
      {messages?.length === 0 && !failed && (
        <p className="text-muted-foreground">
          {viewer === "instructor"
            ? "No review yet. Comment on the whole session or on one task, and give a decision when you are ready."
            : "No review yet."}
        </p>
      )}
      {!loading && canPost(viewer, reflected, session) && (
        <Composer
          sessionId={session.id}
          instructor={viewer === "instructor"}
          asking={!!messages && !messages.some((m) => m.author_role === "instructor")}
          reflectionsSubmitted={submitted?.length}
          taskResults={taskResults}
          draft={draft}
          setDraft={setDraft}
        />
      )}
    </Frame>
  );
}

function Frame({ badge, children }: { badge?: React.ReactNode; children: React.ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2 text-base">
          <MessagesSquare className="h-4 w-4 text-muted-foreground" />
          <h2>Session review</h2>
          <HelpButton section="reflection" />
          {badge}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">{children}</CardContent>
    </Card>
  );
}

function LoadError({ error }: { error: unknown }) {
  const message = messageOf(error);
  return (
    <p role="alert" className="text-destructive">
      {message ? `Could not load this review: ${message}` : "Could not load this review."}
    </p>
  );
}

function DecisionBadge({ messages }: { messages: SessionReviewMessage[] }) {
  const decision = currentDecision(messages)?.decision;
  if (!decision) return <Badge variant="outline">No decision yet</Badge>;
  const Icon = DECISION_ICON[decision];
  return (
    <Badge variant="outline" className="gap-1">
      <Icon className={cn("h-3 w-3", DECISION_TONE[decision])} />
      {DECISION_LABEL[decision]}
    </Badge>
  );
}

function Thread({
  messages,
  viewer,
  userId,
  members,
  taskResults,
}: {
  messages: SessionReviewMessage[];
  viewer: ReviewViewer;
  userId: string;
  /** Undefined when there is no list: no organization, or not one of the viewer's. */
  members: OrganizationMember[] | undefined;
  taskResults: TaskResultWithRelations[];
}) {
  const authorOf = (m: SessionReviewMessage) => {
    if (m.author_id === userId) return "You";
    if (m.author_role === "instructor" && viewer !== "instructor") return "Your instructor";
    if (!members) return "A member";
    const member = members.find((x) => x.user_id === m.author_id);
    if (!member) return "A former member";
    return member.member_email?.split("@")[0] || "A member";
  };

  return (
    <ol className="ml-1 space-y-4 border-l pl-4">
      {[...messages]
        .sort((a, b) => a.seq - b.seq)
        .map((m) => {
          const moment = momentOf(m, taskResults);
          const Icon = m.decision && DECISION_ICON[m.decision];
          return (
            <li key={m.id} className="relative space-y-1">
              <span
                aria-hidden
                className={cn(
                  "absolute top-1 -left-[1.3rem] h-2 w-2 rounded-full",
                  m.author_role === "instructor"
                    ? "bg-primary"
                    : "border border-muted-foreground bg-card",
                )}
              />
              <p className="text-xs text-muted-foreground">
                <span data-slot="author" className="font-medium text-foreground">
                  {authorOf(m)}
                </span>
                {`, ${new Date(m.created_at).toLocaleString()}`}
              </p>
              {moment && <p className="text-xs break-words text-muted-foreground">{moment}</p>}
              {m.decision && Icon && (
                <p className="flex items-center gap-1.5 font-medium">
                  <Icon className={cn("h-4 w-4 shrink-0", DECISION_TONE[m.decision])} />
                  {`Decision: ${DECISION_LABEL[m.decision]}`}
                </p>
              )}
              {m.body && (
                <p data-slot="body" className="break-words whitespace-pre-wrap">
                  {m.body}
                </p>
              )}
            </li>
          );
        })}
    </ol>
  );
}

const taskLabel = (index: number, tr: TaskResultWithRelations) =>
  `Task ${index + 1}: ${tr.template_tasks.name}`;

/** The task, and the time in it, that a post is about; null for the whole session. */
function momentOf(m: SessionReviewMessage, taskResults: TaskResultWithRelations[]): string | null {
  if (m.task_id === null && m.timer_seconds === null) return null;
  const i = taskResults.findIndex((tr) => tr.task_id === m.task_id);
  const task = i >= 0 ? taskLabel(i, taskResults[i]) : "A task no longer in the protocol";
  return m.timer_seconds === null ? task : `${task}, at ${formatMoment(m.timer_seconds)}`;
}

function Composer({
  sessionId,
  instructor,
  asking,
  reflectionsSubmitted,
  taskResults,
  draft,
  setDraft,
}: {
  sessionId: string;
  instructor: boolean;
  /** The instructor has not written yet, so the team's post is a question. */
  asking: boolean;
  /** Undefined when the reflections could not be read. */
  reflectionsSubmitted: number | undefined;
  taskResults: TaskResultWithRelations[];
  draft: Draft;
  setDraft: React.Dispatch<React.SetStateAction<Draft>>;
}) {
  const post = usePostSessionReview();
  // `isPending` is known only at the next render, and two clicks can come
  // before it.
  const sending = useRef(false);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const [timeLeft, setTimeLeft] = useState(false);
  const taskId = draft.about === WHOLE_SESSION ? null : draft.about;
  const moment = parseMoment(draft.time);
  const input = { body: draft.body, taskId, timerSeconds: moment.seconds };

  // "Fine as it is" needs no text, so what it is refused for is the length or
  // the time, each asked about alone.
  const tooLong = validateReviewPost({ ...input, decision: "fine", timerSeconds: null });
  const badTime = moment.valid
    ? validateReviewPost({ ...input, decision: "fine", body: "" })
    : "Write the time as minutes and seconds, like 1:05.";
  const refusal = (decision: SessionReviewDecision | null) =>
    badTime ?? validateReviewPost({ ...input, decision });

  // A button that becomes disabled drops the keyboard on the page's body. It
  // goes back to the text, unless the person has moved on to something else.
  const returnFocus = () => {
    const text = textRef.current;
    const at = document.activeElement;
    const lost = !at || at === document.body;
    if (text && (lost || text.closest("[data-slot=card]")?.contains(at))) {
      text.focus({ preventScroll: true });
    }
  };

  const send = (decision: SessionReviewDecision | null) => {
    if (sending.current) return;
    sending.current = true;
    const done = decision
      ? "Decision posted"
      : instructor || asking
        ? "Comment posted"
        : "Reply posted";
    post.mutate(
      { sessionId, decision, ...input },
      {
        onSuccess: () => {
          setDraft(EMPTY_DRAFT);
          toast.success(done);
        },
        onSettled: () => {
          sending.current = false;
          returnFocus();
        },
      },
    );
  };

  const placeholder = asking
    ? "Ask your instructor about this session"
    : "Reply to your instructor";
  const sendLabel = instructor ? "Post comment" : asking ? "Ask your instructor" : "Post reply";

  return (
    <div className="space-y-3">
      {instructor && (
        <p className="text-xs text-muted-foreground">
          Owners of the organization aside, everyone who can open this session reads this
          only after submitting their own reflection, so your review cannot shape what they
          write.
          {reflectionsSubmitted !== undefined &&
            ` Reflections submitted: ${reflectionsSubmitted}.`}
        </p>
      )}

      {instructor && (
        <div className="flex flex-wrap gap-3">
          <div className="max-w-full min-w-0 space-y-1.5">
            <Label htmlFor="review-about">About</Label>
            <Select
              value={draft.about}
              disabled={post.isPending}
              // A time belongs to a task, and goes when the task does.
              onValueChange={(about) =>
                setDraft((d) => ({ ...d, about, time: about === WHOLE_SESSION ? "" : d.time }))
              }
            >
              <SelectTrigger id="review-about" className="max-w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={WHOLE_SESSION}>The whole session</SelectItem>
                {taskResults.map((tr, i) => (
                  <SelectItem key={tr.id} value={tr.task_id}>
                    {taskLabel(i, tr)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {taskId && (
            <div className="space-y-1.5">
              <Label htmlFor="review-time">Time in the task</Label>
              <Input
                id="review-time"
                className="w-28"
                placeholder="1:05"
                value={draft.time}
                readOnly={post.isPending}
                aria-invalid={!!badTime}
                aria-describedby={badTime ? "review-time-error" : undefined}
                onBlur={() => setTimeLeft(true)}
                onChange={(e) => {
                  setTimeLeft(false);
                  setDraft((d) => ({ ...d, time: e.target.value }));
                }}
              />
            </div>
          )}
        </div>
      )}
      {badTime && (
        // Shown while typing and read out once the field is left. The key puts
        // it in the page anew then, which is what makes an alert speak.
        <p
          key={timeLeft ? "left" : "typing"}
          id="review-time-error"
          role={timeLeft ? "alert" : undefined}
          className="text-xs text-destructive"
        >
          {badTime}
        </p>
      )}

      <Textarea
        ref={textRef}
        rows={3}
        aria-label={instructor ? "Your comment" : placeholder}
        placeholder={instructor ? undefined : placeholder}
        value={draft.body}
        readOnly={post.isPending}
        aria-invalid={!!tooLong}
        aria-describedby={tooLong ? "review-text-error" : undefined}
        onChange={(e) => setDraft((d) => ({ ...d, body: e.target.value }))}
      />
      {tooLong && (
        <p id="review-text-error" className="text-xs text-destructive">
          {tooLong}
        </p>
      )}

      <Button
        size="sm"
        tooltip={refusal(null)}
        disabled={post.isPending || refusal(null) !== null}
        onClick={() => send(null)}
      >
        <Send className="h-4 w-4" />
        {sendLabel}
      </Button>

      {instructor && (
        <div
          role="group"
          aria-labelledby="review-decision"
          aria-describedby="review-decision-text"
          className="space-y-1.5"
        >
          <p id="review-decision" className="font-medium">
            Decision
          </p>
          <div className="flex flex-wrap gap-2">
            {REVIEW_DECISIONS.map(({ value, label, hint }) => {
              const Icon = DECISION_ICON[value];
              const refused = refusal(value);
              return (
                <Button
                  key={value}
                  size="sm"
                  variant="outline"
                  tooltip={refused ?? hint}
                  disabled={post.isPending || refused !== null}
                  onClick={() => send(value)}
                >
                  <Icon className={cn("h-4 w-4", DECISION_TONE[value])} />
                  {label}
                </Button>
              );
            })}
          </div>
          <p id="review-decision-text" className="text-xs text-muted-foreground">
            To run it again, say what to do differently. To discuss it in class, say what you
            want to discuss.
          </p>
        </div>
      )}

      <p className="text-xs text-muted-foreground">
        Posts stay as written, so leave out the participant's name.
        {instructor && " To change a decision, give a new one."}
      </p>
    </div>
  );
}
