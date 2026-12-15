import { createContext, useContext, useEffect, useState, useCallback, type ReactNode } from "react";

type Theme = "light" | "dark";

interface ThemeContextValue {
  theme: Theme;
  /** From a point of the window, the change spreads outwards from there. */
  toggleTheme: (from?: { x: number; y: number }) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>(() => {
    if (typeof window !== "undefined") {
      return (localStorage.getItem("theme") as Theme) || "light";
    }
    return "light";
  });

  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove("light", "dark");
    root.classList.add(theme);
    localStorage.setItem("theme", theme);
  }, [theme]);

  const toggleTheme = useCallback((from?: { x: number; y: number }) => {
    const newTheme: Theme = theme === "light" ? "dark" : "light";

    // If View Transitions API is available, use circular clip-path reveal
    if (document.startViewTransition && from) {
      document.documentElement.style.setProperty("--reveal-x", `${from.x}px`);
      document.documentElement.style.setProperty("--reveal-y", `${from.y}px`);

      const transition = document.startViewTransition(() => {
        setTheme(newTheme);
        // Apply immediately so the new "snapshot" has the right theme
        const root = document.documentElement;
        root.classList.remove("light", "dark");
        root.classList.add(newTheme);
        localStorage.setItem("theme", newTheme);
      });
      // A transition started while another is running skips the earlier one,
      // whose `ready` then rejects with AbortError. The theme change itself
      // still applies, so this is not a failure, and leaving the promise
      // unhandled is what turned it into a Sentry report.
      transition.ready.catch(() => {});
      transition.finished.catch(() => {});
    } else {
      setTheme(newTheme);
    }
  }, [theme]);

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used within ThemeProvider");
  return ctx;
}
