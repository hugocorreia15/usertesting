import {
  createRootRouteWithContext,
  Link,
  Outlet,
  redirect,
  useNavigate,
  useLocation,
} from "@tanstack/react-router";
import { useEffect } from "react";
import type { QueryClient } from "@tanstack/react-query";
import { useQueryClient } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { LegalMenu } from "@/components/layout/legal-menu";
import { CookieBanner } from "@/components/legal/cookie-settings";
import { LegalGate } from "@/components/legal/legal-gate";
import { useLegalAcceptance } from "@/hooks/use-legal-acceptance";
import { shouldBlockUntilAccepted } from "@/lib/legal";
import { Sidebar } from "@/components/layout/sidebar";
import { Header } from "@/components/layout/header";
import { ThemeProvider } from "@/hooks/use-theme";
import { useAuth } from "@/hooks/use-auth";
import { usePageColour } from "@/hooks/use-page-colour";
import { ErrorBoundary } from "@/components/layout/error-boundary";
import { SkaterGame } from "@/components/layout/skater-game";
import { PublicShell } from "@/components/landing/public-shell";
import { AnimatedBackground } from "@/components/layout/animated-background";
import { SidebarProvider } from "@/hooks/use-sidebar";
import ClickSpark from "@/components/ClickSpark";
import { useSignedOut } from "@/hooks/use-signed-out";
import { isPublicPath, isShowcasePath } from "@/lib/public-pages";
import { clearParticipantCodes, supabase } from "@/lib/supabase";

interface RouterContext {
  queryClient: QueryClient;
}

export const Route = createRootRouteWithContext<RouterContext>()({
  beforeLoad: async ({ location }) => {
    // Root runs before the matched child, so the join route re-sets these
    // immediately after. Anywhere else, a code left over from a join link
    // visited earlier in this tab stops being sent.
    if (!location.pathname.startsWith("/join")) {
      clearParticipantCodes();
    }

    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session && !isPublicPath(location.pathname)) {
      throw redirect({
        to: "/login",
        search: { redirect: location.href },
      });
    }
    return { signedIn: !!session };
  },
  component: RootLayout,
  notFoundComponent: () => <SkaterGame title="404" message="Page not found" />,
});

function RootLayout() {
  const { session, isLoading: authLoading } = useAuth();
  const signedOut = useSignedOut();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  usePageColour(location.pathname);

  const isJoinPage = location.pathname.startsWith("/join");
  const isLoginPage = location.pathname === "/login";
  const isCompleteProfilePage = location.pathname === "/complete-profile";
  // The legal pages themselves stay reachable while the gate is up: requiring
  // someone to accept documents they cannot open would be absurd.
  const isLegalPage = location.pathname.startsWith("/legal");
  const isBarePage = isJoinPage || isLoginPage || isCompleteProfilePage;

  // Participants joining by link have their own consent step in the join flow
  // and never hold an account, so this asks only signed-in users.
  const { data: acceptedLegal, isLoading: legalLoading } = useLegalAcceptance(
    !!session && !isBarePage,
  );

  useEffect(() => {
    // No session yet is not signed out: on a reload the page can be drawn before
    // the session is read, and whoever was running a session landed on the
    // dashboard, by way of the sign-in page.
    if (authLoading || session || isBarePage) return;
    // Also when signing out on a page that stays open, such as a legal one.
    queryClient.clear();
    if (!isPublicPath(location.pathname)) navigate({ to: "/login" });
  }, [authLoading, session, queryClient, navigate, isBarePage, location.pathname]);

  // Redirect to complete-profile if OAuth user is missing required fields
  useEffect(() => {
    if (
      session?.user &&
      !isCompleteProfilePage &&
      !isLoginPage &&
      !session.user.user_metadata?.first_name
    ) {
      navigate({ to: "/complete-profile" });
    }
  }, [session, isCompleteProfilePage, isLoginPage, navigate]);


  if (signedOut && isShowcasePath(location.pathname)) {
    return (
      <ThemeProvider>
        <TooltipProvider>
          <AnimatedBackground />
          <div className="lamp-light" aria-hidden="true" />
          <PublicShell edgeToEdge={location.pathname === "/"}>
            <ErrorBoundary>
              <Outlet />
            </ErrorBoundary>
          </PublicShell>
          <CookieBanner />
          <Toaster />
        </TooltipProvider>
      </ThemeProvider>
    );
  }

  const isPublicLegalPage = isLegalPage && !session && !authLoading;
  if (isBarePage || isPublicLegalPage) {
    return (
      <ThemeProvider>
        <TooltipProvider>
          <AnimatedBackground />
          {/* Sign-in and the participant's session have no header, and they
              are exactly where someone agrees to something, so the legal menu
              sits in the same top right corner it occupies in the app. */}
          <div className="fixed right-3 top-[calc(0.75rem+var(--cookie-banner-h,0px))] z-40">
            <LegalMenu />
          </div>
          {/* min-h-screen is taller than what a tablet shows while its toolbars are
              out, which would add a page scroll under the keypad. */}
          <main className="min-h-screen p-4 md:p-6 [html[data-keypad=on]_&]:min-h-dvh">
            <ErrorBoundary>
              {isPublicLegalPage && (
                <Link
                  to="/login"
                  className="mb-6 block w-fit text-sm font-medium text-primary hover:underline"
                >
                  Go to sign in
                </Link>
              )}
              <Outlet />
            </ErrorBoundary>
            <UnderCookieBanner />
          </main>
          <CookieBanner />
          <Toaster />
        </TooltipProvider>
      </ThemeProvider>
    );
  }

  // Nothing of the application renders until the account has accepted: not the
  // sidebar, not the header, not the page behind it.
  if (
    shouldBlockUntilAccepted({
      signedIn: !!session,
      onBarePage: isBarePage,
      onLegalPage: isLegalPage,
      loading: legalLoading,
      accepted: acceptedLegal,
    })
  ) {
    return (
      <ThemeProvider>
        <TooltipProvider>
          <AnimatedBackground />
          <LegalGate />
          <Toaster />
        </TooltipProvider>
      </ThemeProvider>
    );
  }

  return (
    <ThemeProvider>
      <ClickSpark
        sparkColor="var(--color-drift-3)"
        sparkSize={10}
        sparkRadius={15}
        sparkCount={8}
        duration={400}
        easing="ease-out"
        extraScale={1}
      >
        <AnimatedBackground />
        <div className="lamp-light" aria-hidden="true" />
        <TooltipProvider>
        <SidebarProvider>
          <div className="flex h-dvh overflow-hidden">
            <Sidebar />
            <div className="flex flex-1 flex-col overflow-hidden">
              <Header />
              <main className="flex-1 overflow-y-auto p-4 pt-2 md:p-6 md:pt-2">
                <ErrorBoundary>
                  <Outlet />
                </ErrorBoundary>
                <UnderCookieBanner />
              </main>
            </div>
          </div>
        </SidebarProvider>
        </TooltipProvider>
        <CookieBanner />
        <Toaster />
      </ClickSpark>
    </ThemeProvider>
  );
}

/** Room at the end of the page, so that its last button is never under the banner. */
function UnderCookieBanner() {
  return <div aria-hidden="true" className="h-[var(--cookie-banner-below,0px)]" />;
}
