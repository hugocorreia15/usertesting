import { useRouteContext } from "@tanstack/react-router";
import { useAuth } from "@/hooks/use-auth";

/**
 * Whether the visitor has no account open. The session takes a moment to reach
 * React on a reload, and until then the answer is the router's, which has
 * already read it: so nobody sees the front page flash before their dashboard,
 * nor the app's frame before the front page.
 */
export function useSignedOut(): boolean {
  const { session, isLoading } = useAuth();
  const signedIn = useRouteContext({ from: "__root__", select: (context) => context.signedIn });
  return isLoading ? !signedIn : !session;
}
