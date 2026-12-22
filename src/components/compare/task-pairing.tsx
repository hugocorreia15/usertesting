// How the tasks of two versions were paired. By name first, which pairs a
// copy made with Duplicate completely; a task renamed or added in one
// version is listed here, to be paired by hand or left out. Never by
// position: one inserted task would shift every pair after it.

import type { JSX } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { ComparableTask, TaskMatch, TaskPair } from "@/lib/compare-versions";

/** A Select item cannot have an empty value, so leaving a task out has its own. */
const LEAVE_OUT = "leave-out";

const tasks = (n: number) => (n === 1 ? "1 task" : `${n} tasks`);

/** "5 tasks paired by name.", with the pairs made by hand after it. */
export function pairingLine(match: TaskMatch): string {
  const byName = match.pairs.filter((p) => p.by === "name").length;
  const byHand = match.pairs.length - byName;
  if (byName === 0) return byHand === 0 ? "No tasks paired by name." : `${tasks(byHand)} paired by hand.`;
  return byHand === 0 ? `${tasks(byName)} paired by name.` : `${tasks(byName)} paired by name, ${byHand} by hand.`;
}

function Group({ title, children }: { title: string; children: JSX.Element[] }) {
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-semibold">{title}</h3>
      <ul className="divide-y">{children}</ul>
    </div>
  );
}

const rowClass = "flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2";

function HandRow({ pair, onUnpair }: { pair: TaskPair; onUnpair: (beforeId: string) => void }) {
  return (
    <li className={rowClass}>
      <div className="min-w-0">
        <p className="break-words text-sm font-medium">{pair.before.name}</p>
        <p className="break-words text-xs text-muted-foreground">In After: {pair.after.name}</p>
      </div>
      <div className="flex items-center gap-3">
        <span className="text-xs text-muted-foreground">Paired by hand</span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-label={`Unpair ${pair.before.name}`}
          onClick={() => onUnpair(pair.before.id)}
        >
          Unpair
        </Button>
      </div>
    </li>
  );
}

function BeforeRow({
  task,
  partners,
  onPair,
}: {
  task: ComparableTask;
  partners: ComparableTask[];
  onPair: (beforeId: string, afterId: string) => void;
}) {
  const id = `pair-${task.id}`;
  return (
    <li className={rowClass}>
      <Label htmlFor={id} className="min-w-0 break-words font-medium">
        {task.name}
      </Label>
      <Select
        value={LEAVE_OUT}
        onValueChange={(afterId) => {
          if (afterId !== LEAVE_OUT) onPair(task.id, afterId);
        }}
      >
        <SelectTrigger id={id} className="w-full sm:w-64">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={LEAVE_OUT}>Leave out</SelectItem>
          {partners.map((a) => (
            <SelectItem key={a.id} value={a.id}>
              {a.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </li>
  );
}

/**
 * The line that says how many tasks were paired, and, when some were not
 * paired by name, a list of them: a task only in Before has a picker of the
 * After tasks without a partner, and a pair made by hand can be undone.
 */
export function TaskPairing({
  match,
  onPair,
  onUnpair,
}: {
  match: TaskMatch;
  onPair: (beforeId: string, afterId: string) => void;
  onUnpair: (beforeId: string) => void;
}): JSX.Element {
  const byHand = match.pairs.filter((p) => p.by === "hand");
  const listed = byHand.length + match.onlyBefore.length + match.onlyAfter.length > 0;
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">{pairingLine(match)}</p>
      {listed && (
        <Card>
          <CardContent className="space-y-4">
            {byHand.length > 0 && (
              <ul className="divide-y">
                {byHand.map((pair) => (
                  <HandRow key={pair.before.id} pair={pair} onUnpair={onUnpair} />
                ))}
              </ul>
            )}
            {match.onlyBefore.length > 0 && (
              <Group title="Only in Before">
                {match.onlyBefore.map((task) => (
                  <BeforeRow key={task.id} task={task} partners={match.onlyAfter} onPair={onPair} />
                ))}
              </Group>
            )}
            {match.onlyAfter.length > 0 && (
              <Group title="Only in After">
                {match.onlyAfter.map((task) => (
                  <li key={task.id} className={rowClass}>
                    <span className="min-w-0 break-words text-sm font-medium">{task.name}</span>
                    <span className="text-xs text-muted-foreground">Left out</span>
                  </li>
                ))}
              </Group>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
