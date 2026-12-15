import { Button } from "@/components/ui/button";
import { Play, Pause, RotateCcw } from "lucide-react";

interface TimerDisplayProps {
  seconds: number;
  isRunning: boolean;
  onStart: () => void;
  onPause: () => void;
  onReset: () => void;
}

export function TimerDisplay({
  seconds,
  isRunning,
  onStart,
  onPause,
  onReset,
}: TimerDisplayProps) {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  const ms = Math.floor((seconds % 1) * 10);

  return (
    <div className="flex flex-col items-center gap-3">
      <span
        className={`font-mono text-6xl font-bold tabular-nums tracking-tight ${isRunning ? "text-primary" : "text-foreground"}`}
      >
        {String(mins).padStart(2, "0")}:{String(secs).padStart(2, "0")}.
        {ms}
      </span>
      <div className="flex gap-2">
        {isRunning ? (
          <Button tooltip="Pause the timer" variant="outline" size="icon" onClick={onPause}>
            <Pause className="h-5 w-5" />
          </Button>
        ) : (
          <Button tooltip="Start the timer" size="icon" onClick={onStart}>
            <Play className="h-5 w-5" />
          </Button>
        )}
        <Button tooltip="Reset the timer to zero" variant="ghost" size="icon" onClick={onReset}>
          <RotateCcw className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}
