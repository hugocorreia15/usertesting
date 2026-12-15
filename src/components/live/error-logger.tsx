import { useState, type CSSProperties } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import type { TemplateErrorType } from "@/types";

interface ErrorLoggerProps {
  errorTypes: TemplateErrorType[];
  errorCounts: Record<string, number>;
  onLogError: (errorTypeId: string) => void;
}

/**
 * Lights a button for a moment when its count goes up, so that a press, a key
 * and a word said aloud are all seen to arrive in the same place.
 */
export function LoggedFlash({ count, color }: { count: number; color: string }) {
  const [seen, setSeen] = useState(count);
  const [flash, setFlash] = useState(0);
  if (count !== seen) {
    setSeen(count);
    if (count > seen) setFlash(flash + 1);
  }
  if (flash === 0) return null;
  return (
    <span
      key={flash}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 animate-flash rounded-[inherit] bg-transparent"
      style={{ "--flash": `color-mix(in srgb, ${color} 45%, transparent)` } as CSSProperties}
    />
  );
}

export function ErrorLogger({
  errorTypes,
  errorCounts,
  onLogError,
}: ErrorLoggerProps) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm">Errors</CardTitle>
      </CardHeader>
      <CardContent>
        {errorTypes.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No error types defined.
          </p>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            {errorTypes.map((et) => (
              <Button
                key={et.id}
                variant="outline"
                className="relative min-h-[48px] justify-start"
                onClick={() => onLogError(et.id)}
              >
                <LoggedFlash count={errorCounts[et.id] || 0} color="var(--color-mark-error)" />
                <span className="relative font-mono text-xs">{et.code}</span>
                <span className="relative ml-2 truncate text-xs">{et.label}</span>
                {(errorCounts[et.id] || 0) > 0 && (
                  <Badge
                    variant="destructive"
                    className="absolute -right-1 -top-1 h-5 min-w-5 rounded-full px-1 text-[11px] tabular-nums"
                  >
                    {errorCounts[et.id]}
                  </Badge>
                )}
              </Button>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
