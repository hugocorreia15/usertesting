import { useEffect, useId, useRef, useState } from "react";
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Segmented } from "@/components/ui/segmented";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { CustomInstrumentPreview, UNTITLED } from "@/components/templates/custom-instrument-preview";
import { RemoveWithAnswers } from "@/components/templates/remove-with-answers";
import {
  SCALE_PRESETS,
  emptyDefinition,
  scoreRange,
  switchLanguage,
  validateDefinition,
} from "@/lib/custom-instruments";
import { cn } from "@/lib/utils";
import { newUuid } from "@/lib/uuid";
import type { CustomInstrumentDefinition, CustomItem } from "@/types/database";

export interface CustomInstrumentItem extends CustomInstrumentDefinition {
  key: string;
}

const LANGUAGES: { value: "en" | "pt"; label: string }[] = [
  { value: "en", label: "English" },
  { value: "pt", label: "Portuguese" },
];

const SCORINGS: { value: "mean" | "sum"; label: string }[] = [
  { value: "mean", label: "Average of the items" },
  { value: "sum", label: "Total of the items" },
];

const OTHER = "Other";
const SCALES = [...SCALE_PRESETS.map((p) => p.label), OTHER].map((label) => ({ value: label, label }));

/** For what the keyboard is sent to: the form's save bar covers the bottom of the page. */
const CLEAR_OF_SAVE_BAR = "scroll-mb-24";

const REVERSED_HELP =
  "Tick this when agreeing means the opposite of what the other items measure. On a 1 to 5 scale, an answer of 5 then counts as 1.";

function scoreHelp(d: CustomInstrumentDefinition): string {
  const mean = scoreRange({ ...d, scoring: "mean" }, 1);
  const average = `Average keeps the score on the scale, ${mean.low} to ${mean.high}.`;
  const n = d.items.length;
  if (n === 0) return average;
  const sum = scoreRange({ ...d, scoring: "sum" }, n);
  return `${average} Total runs from ${sum.low} to ${sum.high} with ${n === 1 ? "this 1 item" : `these ${n} items`}.`;
}

/** The questionnaires an evaluator writes, as part of a template's form. */
export function CustomInstrumentList({
  items,
  onChange,
  answerCounts,
  reveal,
}: {
  items: CustomInstrumentItem[];
  onChange: (items: CustomInstrumentItem[]) => void;
  /** How many sessions answered each questionnaire, by key. */
  answerCounts?: ReadonlyMap<string, number>;
  /** A card to open and move the focus to, each time a new object is given. */
  reveal?: { key: string };
}) {
  const id = useId();
  const addId = `${id}-add`;
  /** The control at the head of the nth card, or the button after the last one. */
  const headOrAdd = (index: number) => (index < items.length ? `${id}-${items[index].key}` : addId);

  // Removing a card takes the focus with it. It goes on to what came after, once
  // the card, and the dialog that held the keyboard, are gone. Adding one pushes
  // the button off the screen, so the focus goes to the new card's name.
  const focusNext = useRef<string | null>(null);
  useEffect(() => {
    if (focusNext.current) document.getElementById(focusNext.current)?.focus();
    focusNext.current = null;
  }, [items]);

  return (
    <div className="space-y-3">
      <h2 className="text-sm font-medium">Questionnaires you write</h2>
      <div className="max-w-prose space-y-2 text-sm text-muted-foreground">
        <p>
          A questionnaire you write here has not been validated. Its score describes how these
          participants answered these items. It cannot be compared with published results the way a
          SUS score can, so use it beside a validated questionnaire rather than instead of one.
        </p>
        <p>
          If an item asks about something personal, such as health or feelings, say so in the consent
          text. Anonymizing a participant keeps their answers.
        </p>
      </div>
      {items.length === 0 && (
        <p className="max-w-prose text-sm">
          None yet. Write one when the standard questionnaires do not ask about what your study
          needs, such as trust in a payment step.
        </p>
      )}
      {items.map((item, index) => (
        <InstrumentCard
          key={item.key}
          id={headOrAdd(index)}
          nextId={headOrAdd(index + 1)}
          item={item}
          reveal={reveal?.key === item.key ? reveal : undefined}
          sessions={answerCounts?.get(item.key) ?? 0}
          onChange={(patch) =>
            onChange(items.map((i) => (i.key === item.key ? { ...i, ...patch } : i)))
          }
          onRemove={() => {
            focusNext.current = headOrAdd(index + 1);
            onChange(items.filter((i) => i.key !== item.key));
          }}
        />
      ))}
      <Button
        id={addId}
        type="button"
        variant="outline"
        size="sm"
        className={CLEAR_OF_SAVE_BAR}
        onClick={() => {
          const key = newUuid();
          focusNext.current = `${id}-${key}-name`;
          onChange([...items, { ...emptyDefinition("en"), key }]);
        }}
      >
        <Plus className="mr-2 h-3 w-3" />
        Add a questionnaire
      </Button>
    </div>
  );
}

function InstrumentCard({
  id,
  nextId,
  item: d,
  sessions,
  reveal,
  onChange,
  onRemove,
}: {
  /** Of the button that opens the card. */
  id: string;
  /** Of what follows the card. */
  nextId: string;
  item: CustomInstrumentItem;
  sessions: number;
  reveal?: object;
  onChange: (patch: Partial<CustomInstrumentDefinition>) => void;
  onRemove: () => void;
}) {
  // One just added has no name yet and opens, ready to be written.
  const [open, setOpen] = useState(!d.name.trim());
  useEffect(() => {
    if (!reveal) return;
    setOpen(true);
    const head = document.getElementById(id);
    // Centred, so that it does not end up under the form's save bar.
    head?.scrollIntoView?.({ block: "center" });
    // The ring is asked for: after a click on Save the browser would not draw
    // it, and it is what tells two cards without a name apart.
    const focus: FocusOptions & { focusVisible: boolean } = {
      preventScroll: true,
      focusVisible: true,
    };
    head?.focus(focus);
  }, [reveal, id]);
  const preset = SCALE_PRESETS.find((p) => p.min === d.scale_min && p.max === d.scale_max);
  // "Other" stays chosen while its numbers pass a ready-made scale, such as the
  // 1 of "10" does. Only choosing a ready-made one closes it.
  const [other, setOther] = useState(!preset);
  const scale = other || !preset ? OTHER : preset.label;
  const scaleIssue = validateDefinition(d).find((issue) => issue.where === "scale");
  const name = d.name.trim() || UNTITLED;

  const chooseScale = (label: string) => {
    const chosen = SCALE_PRESETS.find((p) => p.label === label);
    setOther(!chosen);
    if (chosen) onChange({ scale_min: chosen.min, scale_max: chosen.max });
  };

  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      role="group"
      aria-labelledby={`${id}-title`}
      className="rounded-md border"
    >
      <div className="flex items-center gap-2 p-3">
        <CollapsibleTrigger
          id={id}
          className={cn(
            "flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md text-left outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
            CLEAR_OF_SAVE_BAR,
          )}
        >
          {open ? (
            <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
          ) : (
            <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
          )}
          <span className="min-w-0">
            <span id={`${id}-title`} className="block text-sm font-medium break-words">
              {name}
            </span>{" "}
            <span className="block text-xs text-muted-foreground">
              {`${d.items.length} ${d.items.length === 1 ? "item" : "items"}`}
              {!scaleIssue && `, scale ${d.scale_min} to ${d.scale_max}`}
              {d.scoring === "sum" ? ", total" : ", average"}
            </span>
          </span>
        </CollapsibleTrigger>
        <RemoveWithAnswers label={name} noun="response" count={sessions} onRemove={onRemove} />
      </div>

      {/* overflow-clip, because inside overflow-hidden the preview cannot stick. */}
      <CollapsibleContent className="overflow-clip">
        <div className="grid gap-6 border-t p-3 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="min-w-0 space-y-4">
            {sessions > 0 && (
              <p className="rounded-md bg-muted px-3 py-2 text-sm">
                {`Answered in ${sessions} ${sessions === 1 ? "session" : "sessions"}. `}
                Those answers stay with this version. Saving a change starts a new version for the
                sessions after it, and results show the two apart.
              </p>
            )}

            <div className="space-y-1.5">
              <Label htmlFor={`${id}-name`}>Name</Label>
              <Input
                id={`${id}-name`}
                className={CLEAR_OF_SAVE_BAR}
                lang={d.language}
                value={d.name}
                onChange={(e) => onChange({ name: e.target.value })}
              />
            </div>

            <div className="space-y-1.5">
              <p className="text-sm font-medium">Language of the text</p>
              <Segmented
                label="Language of the text"
                options={LANGUAGES}
                value={d.language}
                onChange={(language) => onChange(switchLanguage(d, language))}
              />
              <p className="text-xs text-muted-foreground">
                Participants see your text exactly as you write it, whichever language their screen
                is in.
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor={`${id}-instructions`}>Instructions (optional)</Label>
              <Textarea
                id={`${id}-instructions`}
                lang={d.language}
                rows={2}
                value={d.instructions ?? ""}
                onChange={(e) => onChange({ instructions: e.target.value })}
              />
            </div>

            <div className="space-y-1.5">
              <p className="text-sm font-medium">Scale</p>
              <Segmented label="Scale" options={SCALES} value={scale} onChange={chooseScale} />
              {scale === OTHER && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  <div className="flex items-center gap-2">
                    <span className="text-sm text-muted-foreground">Starts at</span>
                    <Segmented
                      label="Starts at"
                      options={[
                        { value: "0", label: "0" },
                        { value: "1", label: "1" },
                      ]}
                      value={String(d.scale_min)}
                      onChange={(min) => onChange({ scale_min: Number(min) })}
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <Label htmlFor={`${id}-max`} className="font-normal text-muted-foreground">
                      Ends at
                    </Label>
                    <Input
                      id={`${id}-max`}
                      type="number"
                      aria-invalid={scaleIssue ? true : undefined}
                      aria-describedby={scaleIssue ? `${id}-scale-issue` : undefined}
                      value={Number.isFinite(d.scale_max) ? d.scale_max : ""}
                      onChange={(e) =>
                        onChange({ scale_max: e.target.value === "" ? NaN : Number(e.target.value) })
                      }
                      className="w-20"
                    />
                  </div>
                </div>
              )}
              {scaleIssue && (
                <p id={`${id}-scale-issue`} className="text-xs text-destructive">
                  {scaleIssue.message}
                </p>
              )}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor={`${id}-low`}>Low end label</Label>
                <Input
                  id={`${id}-low`}
                  lang={d.language}
                  value={d.low_anchor}
                  onChange={(e) => onChange({ low_anchor: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`${id}-high`}>High end label</Label>
                <Input
                  id={`${id}-high`}
                  lang={d.language}
                  value={d.high_anchor}
                  onChange={(e) => onChange({ high_anchor: e.target.value })}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <p className="text-sm font-medium">Score</p>
              <Segmented
                label="Score"
                options={SCORINGS}
                value={d.scoring}
                onChange={(scoring) => onChange({ scoring })}
              />
              {!scaleIssue && <p className="text-xs text-muted-foreground">{scoreHelp(d)}</p>}
            </div>

            <ItemRows definition={d} onChange={(items) => onChange({ items })} />

            <div className="space-y-1.5">
              <Label htmlFor={`${id}-source`}>Source (optional)</Label>
              <Input
                id={`${id}-source`}
                aria-describedby={`${id}-source-help`}
                value={d.source ?? ""}
                onChange={(e) => onChange({ source: e.target.value })}
              />
              <p id={`${id}-source-help`} className="text-xs text-muted-foreground">
                If you typed in a published questionnaire, cite it here. Its validation only holds if
                the items, scale and score match the original exactly.
              </p>
            </div>
          </div>

          <div className="-mx-2.5 min-w-0 self-start lg:sticky lg:top-4 lg:mx-0">
            <CustomInstrumentPreview definition={d} skipTo={nextId} />
          </div>
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

type Labels = Pick<CustomItem, "low_anchor" | "high_anchor">;

/**
 * The items, each row known by its place: every control shows the item's data
 * and holds nothing of its own, so a move only changes what the rows show.
 */
function ItemRows({
  definition: d,
  onChange,
}: {
  definition: CustomInstrumentDefinition;
  onChange: (items: CustomItem[]) => void;
}) {
  const id = useId();
  const rows = useRef<HTMLDivElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const { items } = d;
  /** The names in use on the other items: the field's own text is no suggestion. */
  const subscales = (index: number) => [
    ...new Set(items.flatMap((i, at) => (at !== index && i.subscale?.trim()) || [])),
  ];
  // The labels of an item whose box was unticked, by its place, for when it is
  // ticked again. They are gone once the card closes.
  const [unticked, setUnticked] = useState<(Labels | undefined)[]>([]);

  const replace = (next: CustomItem[]) =>
    onChange(next.map((item, index) => ({ ...item, number: index + 1 })));
  const update = (index: number, patch: Partial<CustomItem>) =>
    replace(items.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  const button = (label: string) =>
    rows.current?.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);

  // The focus goes with the item, so that pressing again moves it further.
  const move = (index: number, by: -1 | 1) => {
    const to = index + by;
    if (to < 0 || to >= items.length) return;
    const next = [...items];
    [next[index], next[to]] = [next[to], next[index]];
    replace(next);
    setUnticked((kept) => {
      const moved = items.map((_, i) => kept[i]);
      [moved[index], moved[to]] = [moved[to], moved[index]];
      return moved;
    });
    button(`Move item ${to + 1} ${by < 0 ? "up" : "down"}`)?.focus();
  };

  const remove = (index: number) => {
    replace(items.filter((_, i) => i !== index));
    setUnticked((kept) => items.map((_, i) => kept[i]).filter((_, i) => i !== index));
    // The last row is the one that goes, and the focus would go with it.
    if (index === items.length - 1) (button(`Remove item ${index}`) ?? addButton.current)?.focus();
  };

  const setOwnLabels = (index: number, on: boolean) => {
    const { low_anchor, high_anchor } = items[index];
    if (on) {
      update(index, unticked[index] ?? { low_anchor: "", high_anchor: "" });
    } else {
      setUnticked((kept) => items.map((_, i) => (i === index ? { low_anchor, high_anchor } : kept[i])));
      update(index, { low_anchor: null, high_anchor: null });
    }
  };

  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">Items</p>
      <span id={`${id}-reversed`} hidden>
        {REVERSED_HELP}
      </span>

      <div ref={rows} className="space-y-2">
        {items.map((item, index) => {
          const n = index + 1;
          const ownLabels = item.low_anchor != null || item.high_anchor != null;
          return (
            <div key={index} className="space-y-2 rounded-md border bg-muted/20 p-3">
              <div className="flex gap-2">
                <span className="mt-2 text-sm text-muted-foreground tabular-nums">{n}.</span>
                <Textarea
                  aria-label={`Item ${n} text`}
                  placeholder="Item text"
                  lang={d.language}
                  rows={1}
                  className="min-h-9 flex-1 py-1.5"
                  value={item.text}
                  onChange={(e) => update(index, { text: e.target.value })}
                />
              </div>

              {/* The labels are relative: a checkbox in a form brings a hidden input,
                  placed absolutely, that would otherwise lengthen the page. */}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                {/* On the label: on the checkbox it would replace its data-state. */}
                <Tooltip>
                  <TooltipTrigger asChild>
                    <label className="relative flex min-h-9 cursor-pointer items-center gap-2 text-sm">
                      <Checkbox
                        aria-label={`Item ${n} reversed`}
                        aria-describedby={`${id}-reversed`}
                        checked={item.reversed}
                        onCheckedChange={(checked) => update(index, { reversed: checked === true })}
                      />
                      Reversed
                    </label>
                  </TooltipTrigger>
                  <TooltipContent>{REVERSED_HELP}</TooltipContent>
                </Tooltip>
                <label className="relative flex min-h-9 cursor-pointer items-center gap-2 text-sm">
                  <Checkbox
                    aria-label={`Item ${n} own end labels`}
                    checked={ownLabels}
                    onCheckedChange={(checked) => setOwnLabels(index, checked === true)}
                  />
                  Own end labels
                </label>
                {/* Wide enough for a name: with less room it goes to a line of its own.
                    A rem more, and at 1280 the buttons after it would do so. */}
                <div className="flex min-w-[min(10.5rem,100%)] flex-1 items-center gap-2">
                  <Label htmlFor={`${id}-${index}-subscale`} className="font-normal">
                    Subscale
                  </Label>
                  <Input
                    id={`${id}-${index}-subscale`}
                    aria-label={`Item ${n} subscale`}
                    list={`${id}-${index}-subscales`}
                    lang={d.language}
                    value={item.subscale ?? ""}
                    onChange={(e) => update(index, { subscale: e.target.value })}
                  />
                  <datalist id={`${id}-${index}-subscales`}>
                    {subscales(index).map((name) => (
                      <option key={name} value={name} />
                    ))}
                  </datalist>
                </div>
                {/* The last icon, not the space around it, ends where the text does. */}
                <div className="-mr-2 ml-auto flex">
                  {/* aria-disabled at the ends: a disabled button would drop the focus. */}
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Move item ${n} up`}
                    aria-disabled={index === 0}
                    className="text-muted-foreground aria-disabled:cursor-default aria-disabled:opacity-50"
                    onClick={() => move(index, -1)}
                  >
                    <ArrowUp />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Move item ${n} down`}
                    aria-disabled={index === items.length - 1}
                    className="text-muted-foreground aria-disabled:cursor-default aria-disabled:opacity-50"
                    onClick={() => move(index, 1)}
                  >
                    <ArrowDown />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove item ${n}`}
                    className="text-muted-foreground hover:text-destructive"
                    onClick={() => remove(index)}
                  >
                    <Trash2 />
                  </Button>
                </div>
              </div>

              {ownLabels && (
                <div className="grid gap-2 sm:grid-cols-2">
                  <Input
                    aria-label={`Item ${n} low end label`}
                    placeholder={d.low_anchor}
                    lang={d.language}
                    value={item.low_anchor ?? ""}
                    onChange={(e) => update(index, { low_anchor: e.target.value })}
                  />
                  <Input
                    aria-label={`Item ${n} high end label`}
                    placeholder={d.high_anchor}
                    lang={d.language}
                    value={item.high_anchor ?? ""}
                    onChange={(e) => update(index, { high_anchor: e.target.value })}
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>

      <Button
        ref={addButton}
        type="button"
        variant="outline"
        size="sm"
        onClick={() =>
          replace([
            ...items,
            { number: 0, text: "", reversed: false, subscale: null, low_anchor: null, high_anchor: null },
          ])
        }
      >
        <Plus className="mr-2 h-3 w-3" />
        Add item
      </Button>
    </div>
  );
}
