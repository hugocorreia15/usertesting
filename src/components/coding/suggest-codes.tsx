import type { ReactNode } from "react";
import { Loader2, Sparkles, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { HelpLink } from "@/components/help/help-link";
import { useSuggestionGate, type CodeSuggestions, type SuggestionGate } from "@/hooks/use-code-suggestions";
import { MAX_ANSWER_CHARS } from "@/lib/code-suggestions";
import { RECOMMENDED_MODEL, validPort } from "@/lib/local-model";

const BLOCKED: Record<NonNullable<SuggestionGate["blocked"]>, string> = {
  "no-codes": "This study has no codes yet. Write them in the Coding tab of the template.",
  "none-by-hand": "Code at least one answer of this study by hand first, so that the model does not set the frame.",
  "no-consent":
    "Not available for this session. The study has to allow a model to read participants' answers, and this participant has to have agreed to it afterwards. Pilots are left out.",
  unknown: "Could not check whether this session may be read by a model. Reload the page to try again.",
};

/**
 * The button that asks a model on this computer to propose codes, what it is
 * doing, and what to do when it cannot. The proposals show beside each answer.
 */
export function SuggestCodes({
  sessionId,
  templateId,
  hasCodes,
  suggestions: s,
}: {
  sessionId: string;
  templateId: string;
  hasCodes: boolean;
  suggestions: CodeSuggestions;
}) {
  const gate = useSuggestionGate(sessionId, templateId, hasCodes, s.total > 0);
  const waiting = !s.ready || gate.loading;
  // Until the codes are read, having none is not known.
  const blocked = s.ready ? gate.blocked : null;
  const partly = s.done > 0 && s.done < s.total;
  const finished = s.done === s.total;

  return (
    <section aria-label="Suggested codes" className="space-y-3 rounded-md border bg-muted/40 p-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {s.running ? (
          <Button variant="outline" size="sm" onClick={s.stop}>
            <Square className="mr-1.5 h-3.5 w-3.5" />
            Stop
          </Button>
        ) : (
          <Button
            variant="outline"
            size="sm"
            disabled={waiting || gate.blocked !== null}
            aria-describedby="suggest-codes-status"
            onClick={() => void s.start()}
          >
            <Sparkles className="mr-1.5 h-3.5 w-3.5" />
            {partly ? "Continue" : finished ? "Suggest again" : "Suggest codes"}
          </Button>
        )}
        <p id="suggest-codes-status" role="status" className="min-w-0 flex-1 basis-56 text-sm text-muted-foreground">
          {s.running ? (
            <Status s={s} />
          ) : blocked ? (
            BLOCKED[blocked]
          ) : waiting ? (
            "Checking whether codes can be suggested."
          ) : (
            <Status s={s} />
          )}
        </p>
      </div>
      {!s.running && s.failure && <Failure s={s} />}
      {!blocked && (s.models.length > 0 || (s.failure && s.failure !== "consent")) && <Settings s={s} />}
    </section>
  );
}

function Status({ s }: { s: CodeSuggestions }) {
  if (s.running) {
    return (
      <>
        <Loader2 aria-hidden className="mr-1.5 inline h-3.5 w-3.5 animate-spin" />
        {!s.connected
          ? "Connecting to Ollama. If the browser asks whether this site may reach your computer, allow it."
          : s.done === 0
            ? "Loading the model. The first answer can take a minute or two."
            : `Read ${s.done} of ${s.total} answers.`}
      </>
    );
  }
  if (s.done === 0) return "Uses a model on this computer.";
  const parts = [
    s.done < s.total ? `Stopped after ${s.done} of ${s.total} answers.` : null,
    s.pending > 0
      ? `${s.pending} ${s.pending === 1 ? "suggestion" : "suggestions"} to review. Those you do not accept are lost when you leave or reload the page.`
      : "No suggestions left to review.",
    s.tooLong > 0
      ? `Skipped ${s.tooLong} longer than ${MAX_ANSWER_CHARS.toLocaleString("en")} characters.`
      : null,
    s.unreadable > 0 ? `The model's reply could not be read for ${s.unreadable}.` : null,
  ];
  return parts.filter(Boolean).join(" ");
}

function Failure({ s }: { s: CodeSuggestions }) {
  return (
    <div role="alert" className="space-y-2 text-sm">
      {s.failure === "denied" && (
        <p>
          The browser is not letting this site reach your computer. Open the site settings, from the icon beside
          the address, allow access to apps on this device or to the local network, and try again.
        </p>
      )}
      {s.failure === "unreachable" && <Unreachable port={s.settings.port} />}
      {s.failure === "no-model" && (
        <>
          <p>Ollama has no model that runs on this computer. Install the recommended one, then try again:</p>
          <Command>{`ollama pull ${RECOMMENDED_MODEL}`}</Command>
        </>
      )}
      {s.failure === "elsewhere" && (
        <p>
          The reply says that it was made on another computer, so one answer may have left this one. The run was
          stopped. Choose another model before you try again.
        </p>
      )}
      {s.failure === "failed" && <p>The model stopped with an error. Check Ollama and try again.</p>}
      {s.failure === "consent" && (
        <p>This session's answers may not be read by a model, or that could not be checked. No more answers were sent.</p>
      )}
      <HelpLink section="coding" />
    </div>
  );
}

function Unreachable({ port }: { port: number }) {
  const origin = window.location.origin;
  return (
    <>
      <p>
        No reply from Ollama on this computer (port {port}). Install it from ollama.com and open it. If it is already
        open, it has to be told to accept this site:
      </p>
      <dl className="space-y-2">
        <div>
          <dt className="font-medium">Windows</dt>
          <dd>
            <Command>{`setx OLLAMA_ORIGINS "${origin}"`}</Command>
          </dd>
        </div>
        <div>
          <dt className="font-medium">macOS</dt>
          <dd>
            <Command>{`launchctl setenv OLLAMA_ORIGINS "${origin}"`}</Command>
          </dd>
        </div>
        <div>
          <dt className="font-medium">Linux</dt>
          <dd>
            Run <code>sudo systemctl edit ollama.service</code>, add these lines, save, and run{" "}
            <code>sudo systemctl restart ollama</code>.
            <Command>{`[Service]\nEnvironment="OLLAMA_ORIGINS=${origin}"`}</Command>
          </dd>
        </div>
      </dl>
      <p className="text-muted-foreground">On Windows and macOS, quit Ollama from its icon and open it again afterwards.</p>
    </>
  );
}

function Command({ children }: { children: ReactNode }) {
  return (
    <code className="block w-fit max-w-full overflow-x-auto rounded bg-muted px-2 py-1 font-mono text-xs whitespace-pre select-all">
      {children}
    </code>
  );
}

function Settings({ s }: { s: CodeSuggestions }) {
  return (
    <details className="text-sm" open={s.failure === "unreachable" || undefined}>
      <summary className="w-fit cursor-pointer text-muted-foreground">
        {s.model ? `Model: ${s.model}` : "Port"}
      </summary>
      <div className="mt-2 flex flex-wrap items-end gap-3">
      {s.model && (
        <div className="space-y-1">
          <Label htmlFor="local-model">Model</Label>
          <Select
            value={s.model}
            disabled={s.running}
            onValueChange={(model) => s.changeSettings({ ...s.settings, model })}
          >
            <SelectTrigger id="local-model" className="w-56">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {s.models.map((m) => (
                <SelectItem key={m} value={m}>
                  {m}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      <div className="space-y-1">
        <Label htmlFor="local-model-port">Port</Label>
        <Input
          id="local-model-port"
          key={s.settings.port}
          type="number"
          min={1}
          max={65535}
          className="w-28"
          defaultValue={s.settings.port}
          disabled={s.running}
          onBlur={(e) => {
            const port = Number(e.target.value);
            if (validPort(port)) s.changeSettings({ ...s.settings, port });
            else e.target.value = String(s.settings.port);
          }}
        />
      </div>
      </div>
    </details>
  );
}
