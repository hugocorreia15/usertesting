// The two versions of a comparison, Before and After, with a button that
// swaps them. Side by side from `sm` up, one above the other on a phone.

import { ArrowLeftRight, ArrowUpDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

interface Choice {
  id: string;
  name: string;
}

function Picker({
  id,
  label,
  value,
  templates,
  onValueChange,
}: {
  id: string;
  label: string;
  value?: string;
  templates: Choice[];
  onValueChange: (value: string) => void;
}) {
  return (
    <div className="min-w-0 space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Select value={value ?? ""} onValueChange={onValueChange}>
        <SelectTrigger id={id} className="w-full">
          <SelectValue placeholder="Pick a template" />
        </SelectTrigger>
        <SelectContent>
          {templates.map((t) => (
            <SelectItem key={t.id} value={t.id}>
              {t.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

export function VersionPicker({
  templates,
  before,
  after,
  onChange,
  onSwap,
}: {
  templates: Choice[];
  before?: string;
  after?: string;
  onChange: (next: { before?: string; after?: string }) => void;
  onSwap: () => void;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-[1fr_auto_1fr] sm:items-end">
      <Picker
        id="compare-before"
        label="Before"
        value={before}
        templates={templates}
        onValueChange={(id) => onChange({ before: id, after })}
      />
      <Button
        type="button"
        variant="outline"
        size="icon"
        aria-label="Swap before and after"
        className="justify-self-center"
        disabled={!before && !after}
        onClick={onSwap}
      >
        <ArrowUpDown className="sm:hidden" />
        <ArrowLeftRight className="hidden sm:block" />
      </Button>
      <Picker
        id="compare-after"
        label="After"
        value={after}
        templates={templates}
        onValueChange={(id) => onChange({ before, after: id })}
      />
    </div>
  );
}
