import { describe, expect, it } from "vitest";
import { parseIssueLink, parseRepoUrl, type RepoTarget } from "../issue-repo";

const ticketApp: RepoTarget = {
  kind: "github",
  owner: "acme",
  repo: "ticket-app",
  webUrl: "https://github.com/acme/ticket-app",
};
const gitlab: RepoTarget = { kind: "other", webUrl: "https://gitlab.com/acme/ticket-app" };
const missing: RepoTarget = { kind: "none", reason: "missing" };
const notALink: RepoTarget = { kind: "none", reason: "not_a_link" };
const noRepository: RepoTarget = { kind: "none", reason: "no_repository" };

describe("parseRepoUrl", () => {
  it.each<[string | null | undefined, RepoTarget]>([
    [null, missing],
    [undefined, missing],
    ["", missing],
    ["  ", missing],
    ["https://github.com/acme/ticket-app", ticketApp],
    ["https://github.com/acme/ticket-app.git", ticketApp],
    ["https://github.com/acme/ticket-app/", ticketApp],
    ["https://www.github.com/acme/ticket-app/tree/main/web?tab=readme#top", ticketApp],
    ["http://github.com/acme/ticket-app", ticketApp],
    ["github.com/acme/ticket-app", ticketApp],
    ["git@github.com:acme/ticket-app.git", ticketApp],
    ["https://github.com/acme/ticket-app/issues/4", ticketApp],
    ["https://github.com/acme", noRepository],
    ["https://github.com/orgs/acme/repositories", noRepository],
    ["https://github.com/acme/.git", noRepository],
    ["https://gitlab.com/acme/ticket-app", gitlab],
    [
      "https://github.example.edu/acme/ticket-app",
      { kind: "other", webUrl: "https://github.example.edu/acme/ticket-app" },
    ],
    ["https://sam:secret@gitlab.com/acme/ticket-app", gitlab],
    ["javascript:alert(1)", notALink],
    ["ftp://github.com/acme/x", notALink],
    ["not a url", notALink],
    ["ticket-app", notALink],
    ["sam@example.test", notALink],
  ])("reads %j", (input, expected) => {
    expect(parseRepoUrl(input)).toEqual(expected);
  });
});

describe("parseIssueLink", () => {
  const issue12 = "https://github.com/acme/ticket-app/issues/12";
  const ok = (url: string, label: string) => ({ ok: true, url, label });
  const no = (reason: string) => ({ ok: false, reason });

  it.each<[string, RepoTarget, object]>([
    [issue12, ticketApp, ok(issue12, "#12")],
    [
      "https://github.com/ACME/Ticket-App/issues/12#issuecomment-1",
      ticketApp,
      ok("https://github.com/ACME/Ticket-App/issues/12", "#12"),
    ],
    ["http://github.com/acme/ticket-app/issues/12", ticketApp, ok(issue12, "#12")],
    [
      "https://github.com/acme/web-api/issues/3",
      ticketApp,
      ok("https://github.com/acme/web-api/issues/3", "acme/web-api#3"),
    ],
    ["https://github.com/acme/ticket-app/issues/new?title=x", ticketApp, no("new_issue_form")],
    ["https://github.com/acme/ticket-app/pull/5", ticketApp, no("not_an_issue")],
    ["https://github.com/acme/ticket-app/issues/new/choose", ticketApp, no("new_issue_form")],
    ["https://github.com/acme/ticket-app/issues/abc", ticketApp, no("not_an_issue")],
    ["https://github.com/acme/ticket-app/issues/0", ticketApp, no("not_an_issue")],
    ["https://github.com/acme/ticket-app/issues/12/extra", ticketApp, no("not_an_issue")],
    ["https://github.com/orgs/acme/issues/12", ticketApp, no("not_an_issue")],
    ["https://github.com/settings/acme/issues/12", ticketApp, no("not_an_issue")],
    ["https://github.com/acme/ticket-app/issues/1234567890", ticketApp, ok("https://github.com/acme/ticket-app/issues/1234567890", "#1234567890")],
    ["https://github.com/acme/ticket-app/issues/12345678901", ticketApp, no("not_an_issue")],
    ["https://tracker.example.com/7", ticketApp, no("not_an_issue")],
    ["  ", ticketApp, no("empty")],
    ["javascript:alert(1)", ticketApp, no("not_https")],
    [`https://${"a".repeat(500)}`, ticketApp, no("too_long")],
    [
      "https://gitlab.com/acme/ticket-app/-/issues/7",
      gitlab,
      ok("https://gitlab.com/acme/ticket-app/-/issues/7", "Issue"),
    ],
    ["http://tracker.example.com/7", gitlab, no("not_https")],
    // A user name can make one site look like another, so it is never kept.
    ["https://github.com@evil.example/acme/ticket-app/issues/12", ticketApp, no("not_an_issue")],
    [
      "https://github.com@evil.example/acme/ticket-app/issues/12",
      gitlab,
      ok("https://evil.example/acme/ticket-app/issues/12", "Issue"),
    ],
    [
      "https://sam:secret@evil.example/acme/ticket-app/issues/12",
      missing,
      ok("https://evil.example/acme/ticket-app/issues/12", "Issue"),
    ],
    ["data:text/html,x", gitlab, no("not_https")],
    // Short enough as typed, too long once encoded for the database.
    [`https://tracker.example.com/${"é".repeat(100)}`, gitlab, no("too_long")],
    [issue12, missing, ok(issue12, "acme/ticket-app#12")],
  ])("reads %j", (input, target, expected) => {
    expect(parseIssueLink(input, target)).toEqual(expected);
  });
});
