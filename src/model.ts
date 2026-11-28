// The briefing snapshot: one plain JSON object that the sidebar panel, the
// Iris feed, the Iris card and the CLI all read. Everything here is
// display-ready text and numbers; no surface computes its own facts.
import { z } from "zod";

export const TONES = ["neutral", "info", "good", "warn", "bad"] as const;
export type Tone = (typeof TONES)[number];

/** How many rows a section keeps; the count still says how many there were. */
export const MAX_ITEMS = 5;

export const itemSchema = z.object({
  title: z.string(),
  detail: z.string().optional(),
  tone: z.enum(TONES).optional(),
  /** Epoch ms the item happened or changed, when it has one. */
  at: z.number().optional(),
  /** A bb thread the item opens, when it belongs to one. */
  threadId: z.string().optional(),
  /** An https link the item opens, such as a pull request. */
  url: z.string().optional(),
});
export type BriefItem = z.infer<typeof itemSchema>;

/**
 * ok: read and has something to say. quiet: read, nothing to report.
 * absent: the optional plugin is not installed or is turned off.
 * unavailable: it is installed but could not be read this time.
 */
export const SECTION_STATES = ["ok", "quiet", "absent", "unavailable"] as const;
export type SectionState = (typeof SECTION_STATES)[number];

export const sectionSchema = z.object({
  id: z.string(),
  label: z.string(),
  /** A Lucide icon name (kebab case), shared by the panel and the card. */
  icon: z.string(),
  kind: z.enum(["core", "adapter"]),
  state: z.enum(SECTION_STATES),
  tone: z.enum(TONES),
  /** One short line, such as "2 threads wait for you". */
  headline: z.string(),
  /** How many things need the person here (0 when nothing does). */
  count: z.number().int().nonnegative(),
  /** The figure a summary tile shows, such as 3 or "12%"; null for none. */
  value: z.union([z.string(), z.number()]).nullable(),
  /** Short label for that figure, such as "Need you" or "Lowest left". */
  valueLabel: z.string(),
  /** True when the count is something the person has to act on. */
  needsYou: z.boolean(),
  /** What it asks of the person in a few words, such as "2 failed threads". */
  ask: z.string().nullable(),
  items: z.array(itemSchema).max(MAX_ITEMS),
});
export type Section = z.infer<typeof sectionSchema>;

export const KINDS = ["morning", "evening", "scheduled", "manual"] as const;
export type BriefingKind = (typeof KINDS)[number];

export const briefingSchema = z.object({
  version: z.literal(1),
  generatedAt: z.number(),
  kind: z.enum(KINDS),
  /** "Morning briefing", "Evening briefing", "Briefing". */
  title: z.string(),
  /** The one line that sums it up. */
  headline: z.string(),
  /** Total of the sections' counts that need the person. */
  needsYou: z.number().int().nonnegative(),
  /** When the next scheduled briefing is due, epoch ms, or null if none. */
  nextAt: z.number().nullable(),
  sections: z.array(sectionSchema),
});
export type Briefing = z.infer<typeof briefingSchema>;

/** What a collector returns; the digest adds id, label, icon and kind. */
export interface SectionBody {
  state: SectionState;
  tone?: Tone;
  headline: string;
  count?: number;
  value?: string | number | null;
  valueLabel?: string;
  needsYou?: boolean;
  /** A few words for the top line when it needs the person. */
  ask?: string;
  items?: BriefItem[];
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** Cut text to a length on a word boundary, with an ellipsis. */
export function clip(text: string, max = 90): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
}
