import { useLayoutEffect } from "react";
import { pageThing } from "@/lib/constants";

/**
 * Says on the root what the page is about, and index.css gives it the colour.
 * On the root and not around the page, because dialogs and menus open outside
 * it. Before the paint, so that no page shows first in another colour.
 */
export function usePageColour(pathname: string) {
  const thing = pageThing(pathname);
  useLayoutEffect(() => {
    if (!thing) return;
    const root = document.documentElement;
    root.dataset.page = thing;
    return () => {
      delete root.dataset.page;
    };
  }, [thing]);
}
