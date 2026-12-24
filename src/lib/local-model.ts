/**
 * Talking to Ollama on the computer this page is open on.
 *
 * The host is written here and only the port can change: a free address would
 * let what participants wrote leave the computer without anybody noticing. For
 * the same reason a redirect is an error, not something to follow.
 */

export const RECOMMENDED_MODEL = "ministral-3:8b";
export const DEFAULT_PORT = 11434;

export type LocalFailure =
  /** The browser was told not to let this site reach the computer. */
  | "denied"
  /** No reply. Ollama closed and this site not allowed in it look the same from here. */
  | "unreachable"
  /** It replied, and has no model that is known to run on this computer. */
  | "no-model"
  /** A reply says that it was made on another computer, so an answer was sent there. */
  | "elsewhere"
  /** It replied with something else than an answer. */
  | "failed";

export class LocalModelError extends Error {
  constructor(readonly kind: LocalFailure) {
    super(kind);
  }
}

export interface LocalModelSettings {
  port: number;
  /** The model chosen on this device, or null to take the recommended one. */
  model: string | null;
}

const KEY = "avalux-local-model";

export function validPort(port: unknown): port is number {
  return typeof port === "number" && Number.isInteger(port) && port >= 1 && port <= 65535;
}

export function loadSettings(): LocalModelSettings {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? "null");
    return {
      port: validPort(kept?.port) ? kept.port : DEFAULT_PORT,
      model: typeof kept?.model === "string" && kept.model ? kept.model : null,
    };
  } catch {
    return { port: DEFAULT_PORT, model: null };
  }
}

export function saveSettings(settings: LocalModelSettings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // Storage is blocked: the choice lasts until the page is closed.
  }
}

/** The model to use: the chosen one if it is there, else the recommended one, else any. */
export function pickModel(local: string[], chosen: string | null): string | null {
  if (chosen && local.includes(chosen)) return chosen;
  return local.includes(RECOMMENDED_MODEL) ? RECOMMENDED_MODEL : (local[0] ?? null);
}

/** Chrome renamed the permission, so both names are tried; other browsers know neither. */
async function permissionDenied(): Promise<boolean> {
  for (const name of ["loopback-network", "local-network-access"]) {
    try {
      const status = await navigator.permissions.query({ name: name as PermissionName });
      if (status.state === "denied") return true;
    } catch {
      // Not a permission this browser has.
    }
  }
  return false;
}

/** One call to Ollama. Rejects with a LocalModelError, or the AbortError when stopped. */
export async function callOllama(
  port: number,
  path: "/api/tags" | "/api/chat",
  signal: AbortSignal,
  body?: unknown,
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(`http://localhost:${port}${path}`, {
      signal,
      redirect: "error",
      credentials: "omit",
      ...(body === undefined
        ? {}
        : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    });
  } catch (e) {
    if (signal.aborted) throw e;
    throw new LocalModelError((await permissionDenied()) ? "denied" : "unreachable");
  }
  if (!response.ok) throw new LocalModelError("failed");
  try {
    return await response.json();
  } catch (e) {
    if (signal.aborted) throw e;
    throw new LocalModelError("failed");
  }
}
