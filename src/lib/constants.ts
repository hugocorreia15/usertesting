import type { Thing } from "@/components/ui/shape-icon";

export type NavItem = {
  label: string;
  href: string;
  /** Which shape stands for it. */
  thing: Thing;
  /** Other addresses that belong under it, so its place stays lit there. */
  also?: string[];
};

export const NAV_ITEMS: NavItem[] = [
  { label: "Dashboard", href: "/", thing: "dashboard" },
  { label: "Templates", href: "/templates", thing: "templates", also: ["/my-templates", "/inspections"] },
  { label: "Sessions", href: "/sessions", thing: "sessions", also: ["/my-sessions"] },
  { label: "Participants", href: "/participants", thing: "participants" },
  { label: "Analytics", href: "/analytics", thing: "analytics" },
  { label: "Organizations", href: "/organizations", thing: "organizations" },
  { label: "Help", href: "/help", thing: "help" },
];

/** Position in NAV_ITEMS of the page at this address, or -1 (profile, legal). */
export function activeNavIndex(pathname: string): number {
  const under = (base: string) => pathname === base || pathname.startsWith(`${base}/`);
  return NAV_ITEMS.findIndex((item) =>
    item.href === "/" ? pathname === "/" : [item.href, ...(item.also ?? [])].some(under),
  );
}

/** What the page at this address is about, whose colour it takes. */
export function pageThing(pathname: string): Thing | undefined {
  return NAV_ITEMS[activeNavIndex(pathname)]?.thing;
}

export const COMPLETION_STATUS = ["success", "partial", "failure", "skipped"] as const;
export type CompletionStatus = (typeof COMPLETION_STATUS)[number];

export const SEQ_SCALE = [1, 2, 3, 4, 5, 6, 7] as const;

export const SESSION_STATUS = ["planned", "in_progress", "completed"] as const;
export type SessionStatus = (typeof SESSION_STATUS)[number];
