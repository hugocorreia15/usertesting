export type RepoTarget =
  | { kind: "github"; owner: string; repo: string; webUrl: string } // webUrl = https://github.com/<owner>/<repo>
  | { kind: "other"; webUrl: string }
  | { kind: "none"; reason: "missing" | "not_a_link" | "no_repository" };
export type GitHubTarget = Extract<RepoTarget, { kind: "github" }>;

export const MAX_ISSUE_LINK = 500;
export type IssueLinkResult =
  | { ok: true; url: string; label: string }
  | { ok: false; reason: "empty" | "not_https" | "too_long" | "new_issue_form" | "not_an_issue" };

const OWNER = /^[A-Za-z0-9-]{1,39}$/;
const REPO = /^[A-Za-z0-9._-]{1,100}$/;
// First path segments of github.com that are GitHub's own pages, not accounts.
const NOT_OWNERS = new Set(
  (
    "orgs users settings features topics marketplace explore sponsors apps login about pricing " +
    "enterprise collections notifications new organizations search trending pulls issues codespaces"
  ).split(" "),
);

function toUrl(text: string): URL | null {
  try {
    return new URL(text);
  } catch {
    return null;
  }
}

function isGitHub(url: URL): boolean {
  return url.hostname === "github.com" || url.hostname === "www.github.com";
}

function repoFromPath(segments: string[]): { owner: string; repo: string } | null {
  const [owner = "", name = ""] = segments;
  const repo = name.replace(/\.git$/i, "");
  if (!OWNER.test(owner) || NOT_OWNERS.has(owner.toLowerCase())) return null;
  if (!REPO.test(repo) || repo === "." || repo === "..") return null;
  return { owner, repo };
}

/** A web address for a link as typed: with a scheme, without one, or in git's SSH form. */
function webAddress(text: string): URL | null {
  const ssh = /^git@([^/:\s]+):(.+)$/.exec(text);
  if (ssh) return toUrl(`https://${ssh[1]}/${ssh[2]}`);
  if (/^https?:/i.test(text)) return toUrl(text);
  // No scheme: only "host.tld/..." counts, so a word or an email is not a link.
  const host = text.split(/[/?#]/)[0];
  if (!host.includes(".") || host.includes("@")) return null;
  return toUrl(`https://${text}`);
}

export function parseRepoUrl(raw: string | null | undefined): RepoTarget {
  const text = raw?.trim();
  if (!text) return { kind: "none", reason: "missing" };

  const url = webAddress(text);
  if (!url) return { kind: "none", reason: "not_a_link" };

  if (!isGitHub(url)) {
    url.username = "";
    url.password = "";
    return { kind: "other", webUrl: url.href };
  }

  const found = repoFromPath(url.pathname.split("/").filter(Boolean));
  if (!found) return { kind: "none", reason: "no_repository" };
  return { kind: "github", ...found, webUrl: `https://github.com/${found.owner}/${found.repo}` };
}

/** Checks a pasted issue address. What it accepts fits the CHECK of migration 069. */
export function parseIssueLink(raw: string, target: RepoTarget): IssueLinkResult {
  const text = raw.trim();
  if (!text) return { ok: false, reason: "empty" };
  if (text.length > MAX_ISSUE_LINK) return { ok: false, reason: "too_long" };

  const url = toUrl(text);
  // GitHub serves everything over https, so an http address of it is upgraded.
  if (url?.protocol === "http:" && isGitHub(url)) url.protocol = "https:";
  if (url?.protocol !== "https:") return { ok: false, reason: "not_https" };

  if (!isGitHub(url)) {
    // A team whose repository is on GitHub links GitHub issues only.
    if (target.kind === "github") return { ok: false, reason: "not_an_issue" };
    url.username = "";
    url.password = "";
    if (url.href.length > MAX_ISSUE_LINK) return { ok: false, reason: "too_long" };
    return { ok: true, url: url.href, label: "Issue" };
  }

  const segments = url.pathname.split("/").filter(Boolean);
  const found = repoFromPath(segments);
  const [, , section, number = "", ...rest] = segments;
  if (!found || section !== "issues") return { ok: false, reason: "not_an_issue" };
  if (number === "new") return { ok: false, reason: "new_issue_form" };
  if (!/^[1-9]\d{0,9}$/.test(number) || rest.length > 0) return { ok: false, reason: "not_an_issue" };

  const same =
    target.kind === "github" &&
    target.owner.toLowerCase() === found.owner.toLowerCase() &&
    target.repo.toLowerCase() === found.repo.toLowerCase();
  return {
    ok: true,
    url: `https://github.com/${found.owner}/${found.repo}/issues/${number}`,
    label: same ? `#${number}` : `${found.owner}/${found.repo}#${number}`,
  };
}
