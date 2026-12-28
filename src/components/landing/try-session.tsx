import { useEffect, useRef, useState } from "react";
import { Undo2 } from "lucide-react";
import { SessionTape } from "@/components/sessions/session-tape";
import { Button } from "@/components/ui/button";

/** Seconds that fit on the tape. */
const LENGTH = 60;
const STARTS_AT = 23.9;

interface Mark {
  kind: "error" | "hesitation";
  label: string;
  second: number;
}

/** Somebody was already being observed, so that the tape is never empty. */
const BEFORE: Mark[] = [
  { kind: "hesitation", label: "Hesitation", second: 8.2 },
  { kind: "error", label: "Wrong button", second: 14.6 },
];

const ERRORS = [
  { code: "WB", label: "Wrong button" },
  { code: "MIS", label: "Misread a label" },
];

export function clock(seconds: number): string {
  const tenths = Math.floor(seconds * 10 + 1e-6);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${two(Math.floor(tenths / 600))}:${two(Math.floor(tenths / 10) % 60)}.${tenths % 10}`;
}

/** A session to log, in small: what is pressed lands on the tape at its second. */
export function TrySession() {
  const [marks, setMarks] = useState(BEFORE);
  const [now, setNow] = useState(STARTS_AT);
  const [running, setRunning] = useState(false);
  /** When the clock would have read zero. */
  const zero = useRef(0);
  const over = now >= LENGTH;

  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => {
      const second = Math.min((performance.now() - zero.current) / 1000, LENGTH);
      setNow(second);
      if (second >= LENGTH) setRunning(false);
    }, 100);
    return () => clearInterval(timer);
  }, [running]);

  const log = (kind: Mark["kind"], label: string) => {
    let second = now;
    if (running) {
      second = Math.min((performance.now() - zero.current) / 1000, LENGTH);
    } else {
      zero.current = performance.now() - now * 1000;
      setRunning(true);
    }
    setMarks((m) => [...m, { kind, label, second }]);
  };

  const again = () => {
    setMarks([]);
    setNow(0);
    zero.current = performance.now();
    setRunning(true);
  };

  const last: Mark | undefined = marks[marks.length - 1];
  const count = (kind: Mark["kind"]) => marks.filter((m) => m.kind === kind).length;

  return (
    <section
      aria-label="Try logging a session"
      className="rounded-2xl border bg-card p-5 text-card-foreground shadow-[0_24px_60px_rgb(27_26_58/0.14)] dark:shadow-none sm:p-7"
    >
      <p className="font-bold">Buy a single ticket to the airport</p>
      <p className="text-sm text-muted-foreground">
        You are watching someone try. Press what you see them do.
      </p>

      <p className="mt-5 font-mono text-5xl font-bold tabular-nums tracking-tight text-sessions sm:text-6xl">
        {clock(now)}
      </p>

      <div className="relative mt-4">
        <SessionTape
          tape={{
            marks: marks.map((m) => ({ kind: m.kind, at: (m.second / LENGTH) * 100 })),
            errors: count("error"),
            hesitations: count("hesitation"),
            unplaced: 0,
            tasks: 1,
            closed: 0,
            next: null,
            sus: null,
          }}
        />
        <span
          aria-hidden="true"
          className="absolute inset-y-0 w-px bg-foreground/40"
          style={{ left: `${(now / LENGTH) * 100}%` }}
        />
      </div>
      <p aria-live="polite" className="mt-2 min-h-5 text-sm text-muted-foreground">
        {over ? "The minute is over. " : ""}
        {last ? `${last.label} at ${clock(last.second)}` : "Nothing logged yet"}
      </p>

      {over ? (
        <Button variant="outline" className="mt-5 h-12 w-full" onClick={again}>
          Watch from the start
        </Button>
      ) : (
        <div className="mt-5 grid grid-cols-2 gap-2.5">
          {ERRORS.map((e) => (
            <Button
              key={e.code}
              variant="outline"
              className="h-12 justify-start gap-2.5 px-3 text-left"
              onClick={() => log("error", e.label)}
            >
              <span aria-hidden="true" className="h-5 w-[3px] rounded-[2px] bg-mark-error" />
              <span className="truncate">{e.label}</span>
            </Button>
          ))}
          <Button
            variant="outline"
            className="h-12 justify-start gap-2.5 px-3"
            onClick={() => log("hesitation", "Hesitation")}
          >
            <span aria-hidden="true" className="h-2.5 w-[3px] rounded-[2px] bg-mark-hesitation" />
            Hesitation
          </Button>
          <Button
            variant="ghost"
            className="h-12 justify-start px-3 text-muted-foreground"
            disabled={marks.length === 0}
            onClick={() => setMarks((m) => m.slice(0, -1))}
          >
            <Undo2 />
            Undo
          </Button>
        </div>
      )}
    </section>
  );
}
