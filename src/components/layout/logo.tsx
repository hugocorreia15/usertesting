import { useId } from "react";
import { cn } from "@/lib/utils";

/**
 * The mark: an A cut out of three of the shapes of Avalux. What is behind it
 * shows through the A, and the colours follow the lamp, which a picture in an
 * `img` could not do. `public/logo.svg` is the same drawing as a file.
 */
export function Logo({ className }: { className?: string }) {
  // Its own for each copy: a mask taken from a copy that is hidden, such as
  // the sidebar of the other width, would leave this one without its drawing.
  const mask = useId();
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true" className={cn("shrink-0", className)}>
      <mask id={mask}>
        <rect width="64" height="64" fill="#fff" />
        <path
          d="M19 49L32 18L45 49M24 39H40"
          fill="none"
          stroke="#000"
          strokeWidth="7"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </mask>
      <g mask={`url(#${mask})`}>
        <circle cx="32" cy="19" r="17" className="fill-[#0d9488] dark:fill-[#2dd4bf]" />
        <path
          d="M17 26L31 34V52L17 60L3 52V34Z"
          strokeWidth="4"
          strokeLinejoin="round"
          className="fill-[#4f46e5] stroke-[#4f46e5] dark:fill-[#8b93ff] dark:stroke-[#8b93ff]"
        />
        <circle cx="46" cy="44" r="17" className="fill-[#c2410c] dark:fill-[#f08a4b]" />
      </g>
    </svg>
  );
}
