/** The pages that open without an account. Everything else asks to sign in first. */
export function isPublicPath(pathname: string): boolean {
  return (
    isShowcasePath(pathname) ||
    pathname === "/login" ||
    pathname.startsWith("/join") ||
    pathname.startsWith("/legal")
  );
}

/**
 * The pages that say what Avalux is. An account sees them inside the app: "/" is
 * its dashboard. Anyone else sees them in the frame of `public-shell.tsx`.
 */
export function isShowcasePath(pathname: string): boolean {
  return pathname === "/" || pathname === "/help" || pathname === "/help/";
}
