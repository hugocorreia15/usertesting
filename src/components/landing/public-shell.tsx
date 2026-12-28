import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { LampToggle } from "@/components/layout/lamp-toggle";
import { LegalMenu } from "@/components/layout/legal-menu";
import { Logo } from "@/components/layout/logo";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const SOURCE_URL = "https://github.com/hugocorreia15/usertesting";

const quiet = "rounded-sm text-sm font-medium underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-4";

/**
 * The frame of the pages shown to someone without an account. As in the app,
 * <main> is what scrolls: the list on the help page follows it.
 */
export function PublicShell({
  edgeToEdge,
  children,
}: {
  /** The page brings its own margins, for grounds that reach both sides. */
  edgeToEdge: boolean;
  children: ReactNode;
}) {
  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <header className="shrink-0 px-4 md:px-6">
        <div className="mx-auto flex max-w-6xl items-center gap-4 md:gap-6">
          <Link
            to="/"
            className="flex items-center gap-2.5 rounded-md py-2 text-xl font-bold tracking-[-0.01em] focus-visible:outline-2"
          >
            <Logo className="size-9" />
            Avalux
          </Link>
          <nav aria-label="Main" className="ml-auto flex items-center gap-4 md:gap-6">
            <Link to="/help" className={cn(quiet, "hidden sm:block")}>
              Help
            </Link>
            <a href={SOURCE_URL} target="_blank" rel="noreferrer" className={cn(quiet, "hidden sm:block")}>
              Source code
            </a>
            <Link to="/login" className={quiet}>
              Sign in
            </Link>
            <Button asChild>
              <Link to="/login" search={{ mode: "signup" }}>
                Sign up
              </Link>
            </Button>
          </nav>
          <div className="self-start">
            <LampToggle />
          </div>
        </div>
      </header>
      <main className={cn("flex-1 overflow-y-auto", !edgeToEdge && "p-4 pt-2 md:p-6 md:pt-2")}>
        {children}
        <footer className={edgeToEdge ? "px-4 md:px-6" : "mt-8"}>
          <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-3 border-t py-6">
            <Link to="/help" className={quiet}>
              Help
            </Link>
            <a href={SOURCE_URL} target="_blank" rel="noreferrer" className={quiet}>
              Source code
            </a>
            <div className="ml-auto">
              <LegalMenu />
            </div>
          </div>
        </footer>
        <div aria-hidden="true" className="h-[var(--cookie-banner-below,0px)]" />
      </main>
    </div>
  );
}
