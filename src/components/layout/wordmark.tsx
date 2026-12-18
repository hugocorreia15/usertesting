import { Logo } from "@/components/layout/logo";

/** The mark and the name, as text, so that both light and dark can show it. */
export function Wordmark() {
  return (
    <div className="mx-auto mb-2 flex items-center justify-center gap-3">
      <Logo className="size-14" />
      <span className="text-4xl font-bold tracking-[-0.01em]">Avalux</span>
    </div>
  );
}
