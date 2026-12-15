import { cn } from "@/lib/utils";

const groupClass = "inline-flex max-w-full flex-wrap gap-1";
const itemClass =
  "inline-flex h-9 cursor-pointer items-center rounded-md px-3.5 text-sm font-medium text-muted-foreground transition-colors duration-150 hover:bg-accent hover:text-accent-foreground focus-visible:outline-2 focus-visible:outline-ring";
const onClass = "bg-secondary font-semibold text-secondary-foreground hover:bg-secondary hover:text-secondary-foreground";

/** The look of one choice among a few, for links as for buttons. */
export const segmentClass = (on: boolean) => cn(itemClass, on && onClass);

/** One choice among a few, all of them in sight. */
export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  /** What is being chosen, for screen readers. */
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className={groupClass}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
          className={segmentClass(o.value === value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
