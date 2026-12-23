// The questionnaires a template asks, as one line of short names.

const NAMES: Record<string, string> = { sus: "SUS", nasa_tlx: "NASA-TLX", ueq_s: "UEQ-S" };

export function questionnaireNames(
  instruments: readonly string[] | null | undefined,
  own:
    | readonly { name: string; archived_at?: string | null; sort_order?: number }[]
    | null
    | undefined,
): string {
  const names = [
    ...(instruments ?? []).map((key) => NAMES[key] ?? key.toUpperCase()),
    ...(own ?? [])
      .filter((q) => !q.archived_at)
      .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
      .map((q) => q.name),
  ];
  return names.join(", ") || "None";
}
