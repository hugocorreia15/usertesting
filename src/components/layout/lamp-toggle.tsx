import { useRef, type CSSProperties, type MouseEvent, type PointerEvent } from "react";
import { useTheme } from "@/hooks/use-theme";

/** How far the cord stretches, and how far it has to be pulled to count. */
const LONGEST_PULL = 16;
const ENOUGH_PULL = 8;

/**
 * Light and dark, as a lamp. A click, a key press or a pull on the cord
 * switches it, and the page changes outwards from the bulb.
 */
export function LampToggle() {
  const { theme, toggleTheme } = useTheme();
  const button = useRef<HTMLButtonElement>(null);
  const cord = useRef<SVGGElement>(null);
  const startY = useRef<number | null>(null);
  const pull = useRef(0);
  const pulled = useRef(false);
  const isOn = theme === "light";

  const stretch = (px: number) => {
    pull.current = px;
    if (cord.current) cord.current.style.translate = `0 ${px}px`;
  };

  const change = () => {
    const at = button.current?.getBoundingClientRect();
    toggleTheme(at && { x: at.left + at.width / 2, y: at.top + at.height / 3 });
  };

  const down = (e: PointerEvent<HTMLButtonElement>) => {
    pulled.current = false;
    startY.current = e.clientY;
    e.currentTarget.setPointerCapture(e.pointerId);
    if (cord.current) cord.current.style.transitionDuration = "0s";
  };

  const move = (e: PointerEvent<HTMLButtonElement>) => {
    if (startY.current === null) return;
    stretch(Math.max(0, Math.min(e.clientY - startY.current, LONGEST_PULL)));
  };

  const release = () => {
    if (startY.current === null) return;
    startY.current = null;
    const far = pull.current > ENOUGH_PULL;
    if (cord.current) cord.current.style.transitionDuration = "";
    stretch(0);
    if (far) {
      // The browser also sends a click when this pointer is released. Without
      // this mark a pull would switch the lamp twice.
      pulled.current = true;
      change();
    }
  };

  const click = (e: MouseEvent) => {
    // detail is 0 for a key press, which never follows a pull.
    if (pulled.current && e.detail !== 0) {
      pulled.current = false;
      return;
    }
    change();
  };

  return (
    <button
      ref={button}
      type="button"
      aria-label="Light mode"
      aria-pressed={isOn}
      title={isOn ? "Switch to dark mode" : "Switch to light mode"}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={release}
      onPointerCancel={() => {
        startY.current = null;
        stretch(0);
      }}
      onClick={click}
      className="relative grid h-14 w-12 shrink-0 cursor-pointer touch-none select-none place-items-start justify-center rounded-md focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
    >
      <svg viewBox="0 0 32 40" width="45" height="56" aria-hidden="true" className="overflow-visible">
        <path d="M16 0v4" stroke="#777" />
        <rect x="12" y="4" width="8" height="4" rx="1" fill="#666" />
        <path
          d="M12 8C12 8 9 12 9 16c0 4 3 6 7 6s7-2 7-6c0-4-3-8-3-8z"
          stroke="#a58f55"
          strokeWidth={0.6}
          className="fill-lamp transition-[fill] duration-200 dark:fill-[#4a4766]"
        />
        <path
          d="M14 18l.5-6 1.5 3 1.5-3 .5 6"
          fill="none"
          stroke="#b45309"
          className="transition-opacity duration-200 dark:opacity-40"
        />
        <g
          ref={cord}
          className="transition-[translate] duration-300"
          // Past the mark and back, as a cord let go of does.
          style={{ transitionTimingFunction: "cubic-bezier(0.34, 1.9, 0.64, 1)" } as CSSProperties}
        >
          <path d="M16 22v10" stroke="#777" strokeWidth={1.2} />
          <circle cx="16" cy="32.5" r="2.2" fill="#888" />
        </g>
      </svg>
    </button>
  );
}
