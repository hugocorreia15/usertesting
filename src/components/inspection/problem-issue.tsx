import { useId, useLayoutEffect, useRef, useState, type FormEvent, type MouseEvent } from "react";
import { Copy, Github, Link2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { buildIssueDraft, githubIssue, issueText, type IssueFacts } from "@/lib/issue-draft";
import { parseIssueLink, parseRepoUrl, type IssueLinkResult, type RepoTarget } from "@/lib/issue-repo";

export interface ProblemIssueProps {
  facts: IssueFacts;
  /** The study's repository link as typed, or its team's. */
  repoUrl: string | null;
  /** Names to keep out of the text. */
  people: readonly string[];
  linkedUrl: string | null;
  saving: boolean;
  /** Null removes the link. The caller reports errors. */
  onSaveLink: (url: string | null) => void;
  /** Why the dialog cannot be opened yet. Shown as the opener's tooltip. */
  disabledReason?: string | null;
}

const NEW_TAB = { target: "_blank", rel: "noopener noreferrer" };
const FOCUS_RING = "outline-hidden focus-visible:ring-[3px] focus-visible:ring-ring/50";
// Not `disabled` while something is awaited: that would drop the keyboard's place.
const WHILE_WAITING = "aria-disabled:cursor-not-allowed aria-disabled:opacity-50";

const CHANGE_LINK = "Change or remove the issue link";

const NO_REPOSITORY: Record<Extract<RepoTarget, { kind: "none" }>["reason"], string> = {
  missing:
    "This study has no repository link yet. Add one on the study's Edit tab, or copy the text into any issue tracker.",
  no_repository:
    "The repository link points to a GitHub account, not to one repository. On the study's Edit tab, change it to an address like https://github.com/acme/ticket-app.",
  not_a_link:
    "The repository link isn't a web address. Fix it on the study's Edit tab, or copy the text into your tracker.",
};

const REFUSED: Record<Extract<IssueLinkResult, { ok: false }>["reason"], string> = {
  empty: "Paste the issue's address here first.",
  new_issue_form:
    "That's the address of the form, not of an issue. Submit the issue on GitHub first, then copy its address.",
  not_an_issue: "That isn't an issue's address. It should end in /issues/ and a number.",
  not_https: "Paste the full address, starting with https://.",
  too_long: "That address is too long to be an issue link.",
};

/**
 * What to show for a stored address. One that no longer fits the study's
 * repository, which may have changed since, is still a link. One that is not
 * https never is.
 */
function linkedIssue(stored: string, target: RepoTarget): { label: string; href: string | null } {
  if (!/^https:\/\/\S+$/.test(stored)) return { label: "Issue", href: null };
  const read = parseIssueLink(stored, target);
  if (!read.ok) return { label: "Issue", href: stored };
  // The label is "#12", "acme/design#3", or "Issue" for another tracker.
  return { label: read.label.includes("#") ? `Issue ${read.label}` : read.label, href: read.url };
}

/**
 * Turns one problem into an issue in the team's repository: GitHub's own form,
 * filled in, which the person submits there. Then keeps the issue's address.
 */
export function ProblemIssue({
  facts,
  repoUrl,
  people,
  linkedUrl,
  saving,
  onSaveLink,
  disabledReason,
}: ProblemIssueProps) {
  const target = parseRepoUrl(repoUrl);
  const linked = linkedUrl ? linkedIssue(linkedUrl, target) : null;
  const waiting = { "aria-disabled": disabledReason ? true : undefined, className: WHILE_WAITING };
  const openUnlessWaiting = (event: MouseEvent) => {
    if (disabledReason) event.preventDefault();
  };

  return (
    <Dialog>
      {linked ? (
        <span className="inline-flex max-w-full items-center gap-1">
          {linked.href && (
            <Button asChild variant="outline" size="sm" className="min-w-0 shrink">
              <a href={linked.href} {...NEW_TAB}>
                <span className="truncate">{linked.label}</span>
              </a>
            </Button>
          )}
          <DialogTrigger asChild onClick={openUnlessWaiting}>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={CHANGE_LINK}
              tooltip={disabledReason || CHANGE_LINK}
              {...waiting}
            >
              <Link2 />
            </Button>
          </DialogTrigger>
        </span>
      ) : (
        <DialogTrigger asChild onClick={openUnlessWaiting}>
          <Button
            variant="outline"
            size="sm"
            tooltip={disabledReason || "Turn this problem into an issue in your team's repository"}
            {...waiting}
          >
            <Github />
            Open issue
          </Button>
        </DialogTrigger>
      )}
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Open an issue for this problem</DialogTitle>
          <DialogDescription>
            Check the text, then open it on GitHub. You can still edit it there before you submit it.
          </DialogDescription>
        </DialogHeader>
        <IssueToSend facts={facts} people={people} target={target} />
        <IssueAddress
          target={target}
          linkedLabel={linked?.label ?? null}
          linkedUrl={linkedUrl}
          saving={saving}
          onSaveLink={onSaveLink}
        />
      </DialogContent>
    </Dialog>
  );
}

function Destination({ target }: { target: RepoTarget }) {
  if (target.kind === "none") return <p className="text-sm">{NO_REPOSITORY[target.reason]}</p>;
  if (target.kind === "other") {
    return (
      <p className="text-sm">
        This study's repository isn't on GitHub, so the issue can't be filled in for you. Copy the text and
        paste it into a new issue there.{" "}
        <a
          href={target.webUrl}
          {...NEW_TAB}
          className={`rounded-sm text-primary underline underline-offset-4 ${FOCUS_RING}`}
        >
          Open the repository
        </a>
      </p>
    );
  }
  return (
    <p className="text-sm">
      Goes to{" "}
      <strong>
        {target.owner}/{target.repo}
      </strong>{" "}
      on GitHub. If the repository is public, anyone can read the issue.
    </p>
  );
}

/** Shows the very text that is sent or copied, and the ways to send it. */
function IssueToSend({
  facts,
  people,
  target,
}: Pick<ProblemIssueProps, "facts" | "people"> & { target: RepoTarget }) {
  const labelId = useId();
  const { url, draft } =
    target.kind === "github"
      ? githubIssue(target, facts, people)
      : { url: null, draft: buildIssueDraft(facts, people) };
  const text = issueText(draft);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Copied");
    } catch {
      toast.error("Couldn't copy. Select the text above and copy it yourself.");
    }
  };

  return (
    <div className="min-w-0 space-y-3 wrap-anywhere">
      <Destination target={target} />
      <div className="space-y-2">
        <p id={labelId} className="text-sm font-medium">
          What will be sent
        </p>
        <pre
          role="region"
          aria-labelledby={labelId}
          tabIndex={0}
          className={`max-h-72 overflow-auto rounded-md border bg-muted/50 p-3 text-xs whitespace-pre-wrap ${FOCUS_RING}`}
        >
          {text}
        </pre>
        <p className="text-xs text-muted-foreground">
          Only the text above leaves Avalux. Participants' names, answers, notes and recordings are never
          included.
        </p>
        {draft.removed > 0 && (
          <p className="text-sm">
            {draft.removed === 1
              ? "1 detail that looked personal was replaced"
              : `${draft.removed} details that looked personal were replaced`}
            , such as a name or an email address. Read the text before you submit it.
          </p>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {url && (
          <Button asChild>
            <a href={url} {...NEW_TAB}>
              <Github />
              Open on GitHub
            </a>
          </Button>
        )}
        <Button variant="outline" onClick={copy}>
          <Copy />
          Copy text
        </Button>
      </div>
    </div>
  );
}

/** Keeps, changes or removes the address of the issue. */
function IssueAddress({
  target,
  linkedLabel,
  linkedUrl,
  saving,
  onSaveLink,
}: Pick<ProblemIssueProps, "linkedUrl" | "saving" | "onSaveLink"> & {
  target: RepoTarget;
  linkedLabel: string | null;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [address, setAddress] = useState("");
  const [error, setError] = useState<string | null>(null);

  // Once a link is kept or removed, what was typed has done its work.
  const [shownFor, setShownFor] = useState(linkedUrl);
  if (shownFor !== linkedUrl) {
    setShownFor(linkedUrl);
    setAddress("");
    setError(null);
  }

  // "Remove link" goes away with the link, and would take the focus with it.
  const wasLinked = useRef(false);
  useLayoutEffect(() => {
    const removed = wasLinked.current && !linkedUrl;
    wasLinked.current = !!linkedUrl;
    if (removed && document.activeElement === document.body) input.current?.focus();
  }, [linkedUrl]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    const read = parseIssueLink(address, target);
    if (read.ok) {
      setError(null);
      onSaveLink(read.url);
    } else {
      setError(REFUSED[read.reason]);
      input.current?.focus();
    }
  };

  return (
    <form onSubmit={submit} className="min-w-0 space-y-2 border-t pt-4 wrap-anywhere">
      <div role="status" className="text-sm">
        {linkedLabel && <span>Linked to {linkedLabel}.</span>}
      </div>
      {linkedLabel && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-disabled={saving || undefined}
          className={WHILE_WAITING}
          onClick={() => {
            if (!saving) onSaveLink(null);
          }}
        >
          Remove link
        </Button>
      )}
      <Label htmlFor={`${id}-address`}>Issue address</Label>
      <div className="flex flex-wrap gap-2">
        <Input
          ref={input}
          id={`${id}-address`}
          inputMode="url"
          autoComplete="off"
          className="min-w-48 flex-1"
          placeholder={target.kind === "github" ? `${target.webUrl}/issues/12` : "https://"}
          value={address}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error ${id}-help` : `${id}-help`}
          onChange={(e) => {
            setAddress(e.target.value);
            setError(null);
          }}
        />
        <Button type="submit" variant="outline" aria-disabled={saving || undefined} className={WHILE_WAITING}>
          Link issue
        </Button>
      </div>
      {error && (
        <p id={`${id}-error`} role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
      <p id={`${id}-help`} className="text-xs text-muted-foreground">
        After you submit the issue, paste its address here, so your team can find it when you test again.
      </p>
    </form>
  );
}
