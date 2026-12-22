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
  /**
   * Why no text may be shown or sent. The opener shows it as its tooltip, and a
   * dialog already open shows it in place of the text.
   */
  disabledReason?: string | null;
  /** Called when the dialog opens, to read again whatever the text is checked against. */
  onOpen?: () => void;
  /** The way out of a `disabledReason` that is a failure. It stays while the new try is awaited. */
  retry?: Retry | null;
  /** A model worded the problem, and may have read participants' answers to do so. */
  assisted?: boolean;
}

interface Retry {
  waiting: boolean;
  run: () => void;
}

const NEW_TAB = { target: "_blank", rel: "noopener noreferrer" };
const FOCUS_RING =
  "outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";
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
const ALREADY_LINKED = "This problem is already linked to that issue.";

/** Its focus stays where it is while the new try is awaited. */
export function TryAgain({ waiting, run }: Retry) {
  return (
    <Button
      variant="outline"
      size="sm"
      aria-disabled={waiting || undefined}
      className={WHILE_WAITING}
      onClick={() => !waiting && run()}
    >
      Try again
    </Button>
  );
}

type LinkedIssue = { label: string; href: string | null };

function httpsUrl(address: string): URL | null {
  try {
    const url = new URL(address);
    url.username = "";
    url.password = "";
    return url.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

/** GitHub reads owner and repository in any case; other hosts may not. */
function sameIssue(a: string, b: string): boolean {
  const gitHub = a.startsWith("https://github.com/");
  return gitHub ? a.toLowerCase() === b.toLowerCase() : a === b;
}

/**
 * What to show for a stored address. One that no longer fits the study's
 * repository, which may have changed since, is still a link, without any user
 * name in it. One that is not https never is.
 */
function linkedIssue(stored: string, target: RepoTarget): LinkedIssue {
  const url = httpsUrl(stored);
  if (!url) return { label: "Issue", href: null };
  const read = parseIssueLink(stored, target);
  if (!read.ok) return { label: "Issue", href: url.href };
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
  onOpen,
  retry,
  assisted = false,
}: ProblemIssueProps) {
  const [isOpen, setOpen] = useState(false);
  const target = parseRepoUrl(repoUrl);
  const linked = linkedUrl ? linkedIssue(linkedUrl, target) : null;
  const waiting = { "aria-disabled": disabledReason ? true : undefined, className: WHILE_WAITING };
  const openUnlessWaiting = (event: MouseEvent) => {
    if (disabledReason) event.preventDefault();
  };

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        setOpen(open);
        if (open) onOpen?.();
      }}
    >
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
      <DialogContent
        className="flex max-h-[calc(100dvh-2rem)] flex-col gap-2"
        onOpenAutoFocus={(event) => {
          // Without the text, the first thing to focus would be the address field.
          if (!disabledReason) return;
          event.preventDefault();
          (event.currentTarget as HTMLElement).focus();
        }}
      >
        <DialogHeader className="px-6 sm:pl-0">
          <DialogTitle className="leading-tight">Open an issue for this problem</DialogTitle>
        </DialogHeader>
        {/* Only this part scrolls, so Close stays in view. It reaches the dialog's edges. */}
        <div className="-mx-6 -mb-6 min-h-0 space-y-4 overflow-y-auto px-6 pb-6">
          <DialogDescription aria-live="polite" className="text-center sm:text-left">
            {disabledReason ||
              (target.kind === "github"
                ? "Check the text, then open it on GitHub. You can still edit it there, but GitHub has the text as soon as its form opens."
                : "Check the text, then copy it into your tracker.")}
          </DialogDescription>
          {retry && <TryAgain {...retry} />}
          {!disabledReason && (
            <IssueToSend facts={facts} people={people} target={target} assisted={assisted} />
          )}
          <IssueAddress target={target} linked={linked} linkedUrl={linkedUrl} saving={saving} onSaveLink={onSaveLink} />
        </div>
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
  assisted,
}: Pick<ProblemIssueProps, "facts" | "people"> & { target: RepoTarget; assisted: boolean }) {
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
      {assisted && (
        <p className="text-sm font-medium">
          This wording was suggested by a model that may have read participants' answers. Check that it quotes
          nobody.
        </p>
      )}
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
          Only the text above {url ? "goes to GitHub" : "is copied"}. The names Avalux recognises are replaced,
          but not everything can be caught, so read it before you {url ? "open it" : "share it"}.
        </p>
        {draft.removed > 0 && (
          <p className="text-sm">
            {draft.removed === 1
              ? "1 detail that looked personal was replaced"
              : `${draft.removed} details that looked personal were replaced`}
            , such as a name or an email address.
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

/** How long a press counts as sent while `saving` has not turned true yet. */
const PRESS_MS = 1000;

/** Keeps, changes or removes the address of the issue. */
function IssueAddress({
  target,
  linked,
  linkedUrl,
  saving,
  onSaveLink,
}: Pick<ProblemIssueProps, "linkedUrl" | "saving" | "onSaveLink"> & {
  target: RepoTarget;
  linked: LinkedIssue | null;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [address, setAddress] = useState("");
  // `attempt` makes the same refusal a new message, so it is announced again.
  const [error, setError] = useState<{ text: string; attempt: number } | null>(null);
  const [removed, setRemoved] = useState(false);

  // The address just kept has done its work. Anything else is still being typed.
  const [shownFor, setShownFor] = useState(linkedUrl);
  if (shownFor !== linkedUrl) {
    setShownFor(linkedUrl);
    setRemoved(!linkedUrl);
    setError(null);
    const typed = parseIssueLink(address, target);
    if (typed.ok && linked?.href && sameIssue(typed.url, linked.href)) setAddress("");
  }

  // "Remove link" goes away with the link, and would take the focus with it.
  const wasLinked = useRef(false);
  useLayoutEffect(() => {
    const goneNow = wasLinked.current && !linkedUrl;
    wasLinked.current = !!linkedUrl;
    if (goneNow && document.activeElement === document.body) input.current?.focus();
  }, [linkedUrl]);

  // A second press can come before the caller's `saving` does.
  const sentAt = useRef(-PRESS_MS);
  useLayoutEffect(() => {
    if (!saving) sentAt.current = -PRESS_MS;
  }, [saving, linkedUrl]);
  const save = (url: string | null) => {
    const now = performance.now();
    if (saving || now - sentAt.current < PRESS_MS) return;
    sentAt.current = now;
    onSaveLink(url);
  };

  const refuse = (text: string) => {
    setError((last) => ({ text, attempt: (last?.attempt ?? 0) + 1 }));
    input.current?.focus();
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    const read = parseIssueLink(address, target);
    if (!read.ok) return refuse(REFUSED[read.reason]);
    if (linked?.href && sameIssue(read.url, linked.href)) return refuse(ALREADY_LINKED);
    setError(null);
    save(read.url);
  };

  return (
    <form onSubmit={submit} className="min-w-0 space-y-2 border-t pt-4 wrap-anywhere">
      <div role="status" className="text-sm">
        {linked && `Linked to ${linked.label === "Issue" ? "an issue" : linked.label}.`}
        {removed && "Link removed."}
      </div>
      {linked && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-disabled={saving || undefined}
          className={WHILE_WAITING}
          onClick={() => save(null)}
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
        <p key={error.attempt} id={`${id}-error`} role="alert" className="text-xs text-destructive">
          {error.text}
        </p>
      )}
      <p id={`${id}-help`} className="text-xs text-muted-foreground">
        After you submit the issue, paste its address here, so your team can find it when you test again.
      </p>
    </form>
  );
}
