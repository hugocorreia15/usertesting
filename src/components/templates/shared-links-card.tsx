import { useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";
import { LimitInput } from "@/components/sessions/screening-editor";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  useDeactivateInvitation,
  useInvitationClaims,
  useTemplateInvitations,
  useUpdateAnswerCap,
} from "@/hooks/use-invitations";
import { answersOf, isSharedLink, joinedPerAnswer, limitError } from "@/lib/screening";
import type { InvitationAcceptedAnswer, TemplateParticipantField } from "@/types/database";

/** A study can have dozens of links, and the sessions are below this card. */
const FIRST = 3;

type Link = NonNullable<ReturnType<typeof useTemplateInvitations>["data"]>[number];

const FOCUS =
  "outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

/** Past its date a link admits nobody either (screen_invitation). */
const isOpen = (link: Link) =>
  link.is_active && !(link.expires_at && new Date(link.expires_at) <= new Date());

const offeredBy = (field: TemplateParticipantField) =>
  field.field_type === "select" ? answersOf(field) : [];

/** An open link with one of the warnings below: it turns away people it was made for. */
const hasWarning = (link: Link, fields: TemplateParticipantField[]) =>
  isOpen(link) &&
  (link.screening_field_ids ?? []).some((fieldId) => {
    const field = fields.find((f) => f.id === fieldId);
    const accepted = link.invitation_accepted_answers.filter((a) => a.field_id === fieldId);
    return (
      !field ||
      accepted.length === 0 ||
      accepted.some((a) => !offeredBy(field).includes(a.answer))
    );
  });

/** Columns narrow enough for a phone: long words wrap, the page never scrolls. */
const HEAD = "h-auto px-1 sm:px-1.5 py-2 align-bottom whitespace-normal";
const CELL = "px-1 whitespace-normal sm:px-1.5";

/**
 * The shared links of a study that the signed-in user made. Nothing at all
 * with none: somebody else in the team may have links that only they can see.
 */
export function SharedLinksCard({
  templateId,
  fields,
}: {
  templateId: string;
  fields: TemplateParticipantField[];
}) {
  const { data, isError, refetch } = useTemplateInvitations(templateId);
  const [showAll, setShowAll] = useState(false);
  // Links seen open, and seen with a warning, since the list was last opened or
  // shut. They keep their place until then: one that is closed meanwhile must
  // not move from under the pointer, or take the keyboard away with it.
  const [seenOpen, setSeenOpen] = useState<string[]>([]);
  const [seenWarned, setSeenWarned] = useState<string[]>([]);
  const shared = data?.filter(isSharedLink) ?? [];
  const idsOf = (links: Link[]) => links.map((l) => l.id);
  const openNow = idsOf(shared.filter(isOpen));
  const warnedNow = idsOf(shared.filter((l) => hasWarning(l, fields)));
  const newlyOpen = openNow.filter((id) => !seenOpen.includes(id));
  const newlyWarned = warnedNow.filter((id) => !seenWarned.includes(id));
  if (newlyOpen.length > 0) setSeenOpen([...seenOpen, ...newlyOpen]);
  if (newlyWarned.length > 0) setSeenWarned([...seenWarned, ...newlyWarned]);

  // Read newest first, and each part stays so.
  const links = [
    ...shared.filter((l) => seenOpen.includes(l.id)),
    ...shared.filter((l) => !seenOpen.includes(l.id)),
  ];
  const first = links.filter((l, i) => i < FIRST || seenWarned.includes(l.id));
  const toggle = () => {
    setShowAll(!showAll);
    setSeenOpen(openNow);
    setSeenWarned(warnedNow);
  };
  const failed = !data && isError;
  if (!failed && links.length === 0) return null;

  return (
    <Card>
      <CardHeader className="px-4 sm:px-6">
        <CardTitle>Shared links</CardTitle>
        <CardDescription>Who has joined through each link, and who was turned away.</CardDescription>
      </CardHeader>
      <CardContent className="divide-y px-4 sm:px-6">
        {isError && (
          <div className="pb-4 last:pb-0">
            <LoadError
              message={
                data
                  ? "The shared links could not be refreshed, so this may be out of date."
                  : "The shared links could not be loaded."
              }
              onRetry={refetch}
            />
          </div>
        )}
        {/* The others are not rendered, so their counts are not asked for. */}
        {(showAll ? links : first).map((link) => (
          <SharedLink key={link.id} link={link} fields={fields} />
        ))}
        {links.length > first.length && (
          <div className="pt-4">
            <Button
              variant="outline"
              size="sm"
              aria-expanded={showAll}
              onClick={toggle}
            >
              {showAll ? "Show fewer links" : `Show all ${links.length} links`}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-2">
      <p className="text-sm text-destructive">{message}</p>
      <Button variant="outline" size="sm" onClick={() => onRetry()}>
        Try again
      </Button>
    </div>
  );
}

function SharedLink({ link, fields }: { link: Link; fields: TemplateParticipantField[] }) {
  const id = useId();
  const asked = link.screening_field_ids ?? [];
  const screened = asked.length > 0;
  // Only a screened link counts by answer.
  const counts = useInvitationClaims(screened ? link.id : undefined);
  const joined = counts.data && joinedPerAnswer(counts.data);
  const close = useDeactivateInvitation();
  const [confirming, setConfirming] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);

  const open = isOpen(link);
  const questions = asked.map((fieldId) => fields.find((f) => f.id === fieldId));
  const deleted = open && questions.some((f) => !f);

  const copy = async () => {
    // The clipboard is missing outside a secure context and can be refused.
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/join/${link.code}`);
      toast.success("Link copied");
    } catch {
      toast.error("Could not copy to clipboard");
    }
  };

  return (
    <section aria-labelledby={id} className="space-y-3 py-4 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 id={id} ref={heading} tabIndex={-1} className={`rounded-sm font-medium ${FOCUS}`}>
              {link.max_responses === null
                ? `${link.response_count} joined`
                : `${link.response_count} of ${link.max_responses} joined`}
            </h3>
            <Badge variant={open ? "secondary" : "outline"}>{open ? "Open" : "Closed"}</Badge>
          </div>
          <p id={`${id}-address`} className="text-xs break-all text-muted-foreground">
            /join/{link.code} · created {new Date(link.created_at).toLocaleDateString()}
          </p>
        </div>
        {open && (
          <div className="flex gap-2">
            <Button variant="outline" size="sm" aria-describedby={`${id}-address`} onClick={copy}>
              Copy link
            </Button>
            <Button
              variant="outline"
              size="sm"
              aria-describedby={`${id}-address`}
              // Offline the request waits for the connection: say it is coming.
              disabled={close.isPending}
              onClick={(e) => {
                returnFocus.current = e.currentTarget;
                setConfirming(true);
              }}
            >
              {close.isPending ? "Closing..." : "Close link"}
            </Button>
          </div>
        )}
      </div>

      {deleted && (
        <p className="text-sm text-destructive">
          A screening question was deleted from the template, so this link turns everyone away.
          Close it and create a new one.
        </p>
      )}

      {screened && counts.isError && (
        <LoadError
          message={
            counts.data
              ? "How many joined with each answer could not be refreshed, so it may be out of date."
              : "How many joined with each answer could not be loaded."
          }
          onRetry={counts.refetch}
        />
      )}

      {questions.map(
        (field) =>
          field && (
            <Question
              key={field.id}
              field={field}
              accepted={link.invitation_accepted_answers.filter((a) => a.field_id === field.id)}
              joined={joined}
              open={open}
            />
          ),
      )}

      {screened && (
        <div>
          <p className="text-sm">Not eligible: {link.screened_out_count}</p>
          <p className="text-xs text-muted-foreground">
            People whose answers you don't accept. Each attempt counts, so one person who tries
            twice counts twice.
          </p>
        </div>
      )}

      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Close this link?"
        description="Nobody new can join with it. Sessions already created are not affected."
        confirmLabel="Close link"
        cancelLabel="Keep open"
        returnFocus={returnFocus}
        onConfirm={() => {
          // The button that opened this goes away with the link.
          returnFocus.current = heading.current;
          close.mutate(link.id);
        }}
      />
    </section>
  );
}

function Question({
  field,
  accepted,
  joined,
  open,
}: {
  field: TemplateParticipantField;
  accepted: InvitationAcceptedAnswer[];
  joined: Map<string, number> | undefined;
  open: boolean;
}) {
  if (accepted.length === 0) {
    return open ? (
      <div className="space-y-1">
        <p className="text-sm font-medium break-words">{field.label}</p>
        <p className="text-sm text-destructive">
          This link has no accepted answers, so it turns everyone away. Close it and create a new
          one.
        </p>
      </div>
    ) : null;
  }
  const offered = offeredBy(field);
  // In the order of the options, the ones no longer offered last.
  const place = (answer: string) => {
    const i = offered.indexOf(answer);
    return i === -1 ? offered.length : i;
  };
  const rows = [...accepted].sort((a, b) => place(a.answer) - place(b.answer));

  return (
    <div className="space-y-1">
      {/* Equal columns where there is room, so that the tables of a link line up. */}
      <Table className="sm:table-fixed">
        <TableCaption className="caption-top mt-0 mb-1 text-left font-medium break-words text-foreground">
          {field.label}
        </TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead className={HEAD}>Answer</TableHead>
            <TableHead className={HEAD}>Joined</TableHead>
            <TableHead className={HEAD}>Limit</TableHead>
            <TableHead className={HEAD}>Turned away, group full</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.id}>
              <th scope="row" className="px-1 py-2.5 text-left sm:px-1.5 font-normal break-words">
                {row.answer}
              </th>
              <TableCell className={CELL}>{joined ? (joined.get(row.id) ?? 0) : "…"}</TableCell>
              <TableCell className={CELL}>
                <Limit row={row} open={open} />
              </TableCell>
              <TableCell className={CELL}>{row.full_count}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {open &&
        rows
          .filter((row) => !offered.includes(row.answer))
          .map((row) => (
            <p key={row.id} className="text-sm break-words text-destructive">
              “{row.answer}” is no longer an option of this question, so nobody can be accepted with
              it.
            </p>
          ))}
    </div>
  );
}

/** A limit, saved on leaving the box or on Enter: half a number is no limit. */
function Limit({ row, open }: { row: InvitationAcceptedAnswer; open: boolean }) {
  const id = useId();
  const update = useUpdateAnswerCap();
  // What was typed and is not saved yet; undefined when the box shows the row.
  const [draft, setDraft] = useState<number | null | undefined>(undefined);
  // LimitInput keeps its own text: a new one shows what the server holds.
  const [saves, setSaves] = useState(0);
  // The server's limit as last looked at, and the one the box shows.
  const [seen, setSeen] = useState(row.cap);
  const [boxed, setBoxed] = useState(row.cap);
  if (draft === undefined && seen !== row.cap) {
    setSeen(row.cap);
    // Changed to something the box does not show: a new one does.
    if (boxed !== row.cap) {
      setBoxed(row.cap);
      setSaves((n) => n + 1);
    }
  }
  // A closed link's limits change no more: what was typed goes.
  if (!open && draft !== undefined) {
    setDraft(undefined);
    setSaves((n) => n + 1);
  }
  // A new box must not drop the keyboard of somebody who is in the old one.
  const box = useRef<HTMLDivElement>(null);
  const focused = useRef(false);
  useEffect(() => {
    if (focused.current) box.current?.querySelector("input")?.focus();
  }, [saves]);
  const error = draft === undefined ? null : limitError(draft);

  const save = () => {
    if (draft === undefined || error || update.isPending) return;
    if (draft === row.cap) return setDraft(undefined);
    update.mutate(
      { id: row.id, cap: draft },
      {
        // The box already shows it, and keeps the keyboard.
        onSuccess: () => {
          setBoxed(draft);
          setDraft(undefined);
        },
        onError: () => {
          setDraft(undefined);
          setSaves((n) => n + 1);
        },
      },
    );
  };

  return (
    <div
      ref={box}
      onFocus={() => (focused.current = true)}
      onBlur={() => (focused.current = false)}
    >
      <LimitInput
        key={saves}
        className="w-22 px-2 sm:w-24"
        aria-label={`Limit for ${row.answer}`}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? id : undefined}
        readOnly={update.isPending}
        disabled={!open}
        cap={row.cap}
        onCap={setDraft}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === "Enter") save();
        }}
      />
      {error && (
        <p id={id} className="mt-1 max-w-32 text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
