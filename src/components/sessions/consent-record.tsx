import { useState } from "react";
import { ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useRecordConsent } from "@/hooks/use-sessions";
import {
  ConsentTextChangedError,
  consentLine,
  consentRecordKind,
  consentTextChanged,
  hasConsentText,
} from "@/lib/consent-record";
import type { TestSessionWithRelations } from "@/types";

const BADGE_CLASS = "h-6 gap-1 px-2 text-xs";
/** A text of any length scrolls inside the dialog and can be scrolled by keyboard. */
const TEXT_CLASS =
  "whitespace-pre-wrap rounded bg-muted/50 p-3 text-sm max-h-[50vh] overflow-y-auto";

/**
 * A session's consent. Participants who join by link tick the study's consent
 * text; for a session run in person, consent was given on paper or out loud and
 * the evaluator records it here. Either way the database keeps the study's text
 * as it read at that moment (migration 066), and this shows that copy, never
 * the study's current text, which may have been edited since.
 */
export function ConsentRecord({ session }: { session: TestSessionWithRelations }) {
  // Here rather than in RecordConsent: once consent is recorded the session
  // reads as recorded and RecordConsent goes away, and a mutation whose
  // component has gone away no longer calls back, so "Consent recorded" would
  // never be said.
  const record = useRecordConsent();
  return consentRecordKind(session) === "none" ? (
    <RecordConsent session={session} record={record} />
  ) : (
    <ViewConsent session={session} />
  );
}

function ViewConsent({ session }: { session: TestSessionWithRelations }) {
  const [open, setOpen] = useState(false);
  const kind = consentRecordKind(session);
  const byJoinForm = session.consent_method === "join_form";
  const at = new Date(session.consent_accepted_at!).toLocaleString();
  const kept = session.consent_text ?? "";
  const editedSince =
    kind === "kept" &&
    !!session.templates &&
    consentTextChanged(session.consent_text, session.templates.consent_text);

  // The clipboard is missing outside a secure context and can be refused.
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(kept);
      toast.success("Copied");
    } catch {
      toast.error("Couldn't copy the text.");
    }
  };

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        className={BADGE_CLASS}
        tooltip="See the consent text this session kept"
        onClick={() => setOpen(true)}
      >
        <ShieldCheck className="h-3 w-3 text-green-700 dark:text-green-400" />
        {consentLine(session)}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Consent for this session</DialogTitle>
            <DialogDescription>
              {byJoinForm
                ? `Accepted by the participant on the join form on ${at}.`
                : `Recorded by the evaluator on ${at}, for consent given on paper or out loud.`}
            </DialogDescription>
          </DialogHeader>
          {kind === "kept" && (
            <div className="space-y-2">
              <p className="text-sm font-medium">
                {byJoinForm
                  ? "Text the participant accepted"
                  : "The study's consent text when consent was recorded"}
              </p>
              {editedSince && (
                <p className="text-sm text-muted-foreground">
                  The study's consent text has been edited since. This is the version that applied
                  to this session.
                </p>
              )}
              <div className={TEXT_CLASS} tabIndex={0} role="region" aria-label="Consent text">
                {kept}
              </div>
            </div>
          )}
          {kind === "kept_without_text" && (
            <p className="text-sm text-muted-foreground">
              This study had no consent text in Avalux when consent was recorded, so there is no
              text to show.
            </p>
          )}
          {kind === "not_kept" && (
            <p className="text-sm text-muted-foreground">
              Avalux did not keep consent texts when this consent was recorded, so the exact
              wording is not on file. The study's current text may be different.
            </p>
          )}
          <DialogFooter>
            {kind === "kept" && (
              <Button variant="outline" onClick={copy}>
                Copy text
              </Button>
            )}
            <DialogClose asChild>
              <Button variant="outline">Close</Button>
            </DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function RecordConsent({
  session,
  record,
}: {
  session: TestSessionWithRelations;
  record: ReturnType<typeof useRecordConsent>;
}) {
  const [open, setOpen] = useState(false);
  // The study's text as it was when the dialog opened, "" when it has none. A
  // read of the session while the dialog is open must not change the text
  // under the button: what is sent is exactly what was read then, and the
  // database refuses it if the study's text has changed since. It is sent raw;
  // hasText only decides what is displayed.
  const [shown, setShown] = useState("");
  const hasText = hasConsentText(shown);

  const openDialog = () => {
    setShown(session.templates?.consent_text ?? "");
    setOpen(true);
  };

  const confirm = () =>
    record.mutate(
      { sessionId: session.id, shownText: shown },
      {
        onSuccess: () => {
          toast.success("Consent recorded");
          setOpen(false);
        },
        onError: (e) => {
          if (e instanceof ConsentTextChangedError) {
            // The session has been read again, so opening the dialog again
            // takes the study's text as it is now.
            toast.error(
              "The study's consent text changed while this was open. Check it and record again.",
            );
            setOpen(false);
            return;
          }
          toast.error("Couldn't record consent. Try again.");
        },
      },
    );

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        className={BADGE_CLASS}
        tooltip="For a session run in person: records now that the participant gave consent on paper or out loud"
        onClick={openDialog}
      >
        <ShieldCheck className="h-3 w-3" />
        Record consent obtained
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Record consent for this session?</DialogTitle>
            <DialogDescription>
              {hasText
                ? "Use this when the participant agreed on paper or out loud. Avalux keeps the study's consent text with this session, as it reads now:"
                : "Use this when the participant agreed on paper or out loud."}
            </DialogDescription>
          </DialogHeader>
          {hasText ? (
            <div className={TEXT_CLASS} tabIndex={0} role="region" aria-label="Consent text">
              {shown}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              This study has no consent text in Avalux, so only the date and time are kept. To
              keep the wording too, add it on the study's Basics tab first.
            </p>
          )}
          <p className="text-sm">Once recorded, consent can't be changed or removed.</p>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline">Cancel</Button>
            </DialogClose>
            <Button onClick={confirm} disabled={record.isPending}>
              Record consent
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
