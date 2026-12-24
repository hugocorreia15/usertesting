import { useState, type CSSProperties } from "react";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { Cookie, FileText, LogOut, Menu, ShieldCheck, User } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Logo } from "@/components/layout/logo";
import { ShapeIcon, THING_COLOR } from "@/components/ui/shape-icon";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { CookieSettingsDialog } from "@/components/legal/cookie-settings";
import { useAuth } from "@/hooks/use-auth";
import { hasUnsavedChanges, UnsavedChangesDialog } from "@/hooks/use-unsaved-changes";
import { useSidebar } from "@/hooks/use-sidebar";
import { activeNavIndex, NAV_ITEMS } from "@/lib/constants";
import { cn } from "@/lib/utils";

/** Row height plus the gap under it: what the marker travels from row to row. */
const ROW_STEP = 44;

// The words fade while the bar narrows, and stay readable to screen readers.
const labelClass = (collapsed: boolean) =>
  cn("truncate transition-opacity duration-100", collapsed && "opacity-0");

function NavLinks({ collapsed, onNavigate }: { collapsed: boolean; onNavigate?: () => void }) {
  const { pathname } = useLocation();
  const active = activeNavIndex(pathname);
  const soft = active < 0 ? undefined : THING_COLOR[NAV_ITEMS[active].thing].soft;

  return (
    <nav aria-label="Main" className="relative flex flex-col gap-1">
      {/* One marker that slides to the page in use and takes its colour. */}
      <div
        aria-hidden="true"
        className="absolute inset-x-0 top-0 h-10 rounded-full transition-[translate,background-color,opacity] duration-200 ease-move motion-reduce:transition-none"
        style={{
          translate: `0 ${Math.max(active, 0) * ROW_STEP}px`,
          backgroundColor: soft,
          opacity: active < 0 ? 0 : 1,
        }}
      />
      {NAV_ITEMS.map((item, i) => {
        const current = i === active;
        return (
          <Link
            key={item.href}
            to={item.href}
            onClick={onNavigate}
            title={collapsed ? item.label : undefined}
            // Set here, not by the router, which calls only an exact match current.
            aria-current={current ? "page" : undefined}
            className={cn(
              "group relative flex h-10 shrink-0 items-center gap-3 overflow-hidden rounded-full px-[9px] text-[15px] transition-colors duration-150 hover:text-sidebar-accent-foreground focus-visible:outline-2 focus-visible:outline-ring",
              current
                ? "font-semibold text-sidebar-accent-foreground"
                : "font-medium text-sidebar-foreground",
            )}
          >
            <ShapeIcon
              thing={item.thing}
              className="transition-transform duration-200 ease-out motion-safe:group-hover:-rotate-6 motion-safe:group-hover:scale-112"
              ground={current ? soft : "var(--color-sidebar-background)"}
            />
            <span className={labelClass(collapsed)}>{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

function AccountMenu({ collapsed, onNavigate }: { collapsed: boolean; onNavigate?: () => void }) {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const [cookiesOpen, setCookiesOpen] = useState(false);
  const [askedToLeave, setAskedToLeave] = useState(false);
  const meta = user?.user_metadata;
  const displayName = meta?.first_name
    ? `${meta.first_name} ${meta.last_name || ""}`.trim()
    : null;
  const initial = (displayName ?? user?.email)?.[0]?.toUpperCase() ?? "?";

  const go = (to: "/profile" | "/legal/terms" | "/legal/privacy" | "/legal/cookies") => () => {
    navigate({ to });
    onNavigate?.();
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            title={collapsed ? "Account and legal" : undefined}
            className="mt-auto flex w-full shrink-0 cursor-pointer items-center gap-2.5 overflow-hidden rounded-md p-1.5 text-left transition-colors duration-150 hover:bg-sidebar-accent focus-visible:outline-2 focus-visible:outline-ring"
          >
            {meta?.avatar_url ? (
              <img src={meta.avatar_url} alt="" className="size-8 shrink-0 rounded-full object-cover" />
            ) : (
              <span
                aria-hidden="true"
                className="grid size-8 shrink-0 place-items-center rounded-full bg-linear-to-br from-[#4f46e5] to-[#0f766e] text-sm font-bold text-white"
              >
                {initial}
              </span>
            )}
            <span className={cn("min-w-0", labelClass(collapsed))}>
              <span className="block truncate text-sm font-semibold text-sidebar-accent-foreground">
                {displayName ?? user?.email ?? "Account"}
              </span>
              <span className="block truncate text-[13px] text-sidebar-foreground">
                Account and legal
              </span>
            </span>
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" align="start" className="w-56">
          <p className="truncate px-2 py-1.5 text-sm text-muted-foreground">{user?.email}</p>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={go("/profile")}>
            <User />
            View Profile
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={go("/legal/terms")}>
            <FileText />
            Terms of service
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={go("/legal/privacy")}>
            <ShieldCheck />
            Privacy policy
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={go("/legal/cookies")}>
            <Cookie />
            Cookie policy
          </DropdownMenuItem>
          {/* Opened by state: a menu item that triggered the dialog directly
              would close the menu, and the dialog with it. */}
          <DropdownMenuItem onSelect={() => setCookiesOpen(true)}>
            <Cookie />
            Cookie settings
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => (hasUnsavedChanges() ? setAskedToLeave(true) : void signOut())}>
            <LogOut />
            Sign out
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <CookieSettingsDialog open={cookiesOpen} onOpenChange={setCookiesOpen} />
      <UnsavedChangesDialog
        open={askedToLeave}
        onStay={() => setAskedToLeave(false)}
        onLeave={() => void signOut()}
      />
    </>
  );
}

function SidebarContents({ collapsed, onNavigate }: { collapsed: boolean; onNavigate?: () => void }) {
  return (
    <div className="flex h-full flex-col gap-5 overflow-y-auto overflow-x-hidden px-3 py-4">
      <div className="flex h-9 shrink-0 items-center gap-2.5 overflow-hidden pl-[5px]">
        <Logo className="size-[34px]" />
        <span className={cn("text-[19px] font-bold text-sidebar-accent-foreground", labelClass(collapsed))}>
          Avalux
        </span>
      </div>
      <NavLinks collapsed={collapsed} onNavigate={onNavigate} />
      <AccountMenu collapsed={collapsed} onNavigate={onNavigate} />
    </div>
  );
}

export function Sidebar() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const { collapsed } = useSidebar();

  return (
    <>
      <aside
        className="hidden w-(--bar) shrink-0 border-r border-sidebar-border bg-sidebar-background transition-[width] duration-200 ease-move motion-reduce:transition-none md:block"
        style={{ "--bar": collapsed ? "68px" : "232px" } as CSSProperties}
      >
        <SidebarContents collapsed={collapsed} />
      </aside>

      <div className="fixed left-3 top-[calc(0.625rem+var(--cookie-banner-h,0px))] z-40 md:hidden">
        <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
          <SheetTrigger asChild>
            <Button tooltip="Open navigation" variant="ghost" size="icon">
              <Menu className="size-5" />
            </Button>
          </SheetTrigger>
          <SheetContent side="left" aria-describedby={undefined} className="w-64 bg-sidebar-background p-0">
            <SheetTitle className="sr-only">Navigation</SheetTitle>
            <SidebarContents collapsed={false} onNavigate={() => setMobileOpen(false)} />
          </SheetContent>
        </Sheet>
      </div>
    </>
  );
}
