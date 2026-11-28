// Runs every collector side by side, each under its own time limit, and
// folds what came back into one Briefing. A collector that throws or runs
// out of time becomes an "unavailable" section; it never stops the rest.
import {
  MAX_ITEMS,
  clip,
  plural,
  type Briefing,
  type BriefingKind,
  type Section,
  type SectionBody,
} from "./model";

export interface CollectContext {
  now: number;
  /** Ids of plugins that are installed and running. */
  running: ReadonlySet<string>;
  signal: AbortSignal;
}

export interface Collector {
  id: string;
  label: string;
  icon: string;
  kind: "core" | "adapter";
  /** For an adapter: the plugin it reads. Absent when not running. */
  pluginId?: string;
  /** Its own time limit, for a source known to be slow. */
  timeoutMs?: number;
  collect(ctx: CollectContext): Promise<SectionBody>;
}

export const COLLECT_TIMEOUT_MS = 8_000;

async function withTimeout<T>(work: (signal: AbortSignal) => Promise<T>, ms: number): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work(controller.signal),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new Error(`timed out after ${ms} ms`));
        }, ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export interface CollectFailure {
  id: string;
  message: string;
}

export async function collectSections(
  collectors: readonly Collector[],
  ctx: Omit<CollectContext, "signal">,
  timeoutMs = COLLECT_TIMEOUT_MS,
): Promise<{ sections: Section[]; failures: CollectFailure[] }> {
  const failures: CollectFailure[] = [];
  const sections = await Promise.all(
    collectors.map(async (collector): Promise<Section> => {
      const base = { id: collector.id, label: collector.label, icon: collector.icon, kind: collector.kind };
      if (collector.pluginId !== undefined && !ctx.running.has(collector.pluginId)) {
        return { ...base, state: "absent", tone: "neutral", headline: "Not installed", count: 0, value: null, valueLabel: collector.label, needsYou: false, ask: null, items: [] };
      }
      try {
        const body = await withTimeout((signal) => collector.collect({ ...ctx, signal }), collector.timeoutMs ?? timeoutMs);
        return normalize(base, body);
      } catch (error) {
        failures.push({ id: collector.id, message: error instanceof Error ? error.message : String(error) });
        return { ...base, state: "unavailable", tone: "neutral", headline: "Could not read this time", count: 0, value: null, valueLabel: collector.label, needsYou: false, ask: null, items: [] };
      }
    }),
  );
  return { sections, failures };
}

function normalize(base: Pick<Section, "id" | "label" | "icon" | "kind">, body: SectionBody): Section {
  const count = Math.max(0, Math.round(body.count ?? body.items?.length ?? 0));
  return {
    ...base,
    state: body.state,
    tone: body.tone ?? "neutral",
    headline: clip(body.headline, 140),
    count,
    value: body.value === undefined ? count : body.value,
    valueLabel: body.valueLabel ?? base.label,
    needsYou: body.state === "ok" && body.needsYou === true && count > 0,
    ask: body.state === "ok" && body.needsYou === true && count > 0 ? (body.ask ?? body.headline) : null,
    // Text comes from other plugins and threads: keep every line short.
    items: (body.items ?? []).slice(0, MAX_ITEMS).map((item) => {
      const short = { ...item, title: clip(item.title, 100) };
      if (item.detail !== undefined) short.detail = clip(item.detail, 120);
      return short;
    }),
  };
}

/** The one line at the top: what needs the person, else that all is calm. */
export function headlineFor(sections: readonly Section[]): string {
  const asks = sections.filter((s) => s.needsYou);
  if (asks.length === 0) {
    const read = sections.filter((s) => s.state === "ok" || s.state === "quiet").length;
    return read === 0 ? "Nothing could be read this time." : "Nothing needs you right now.";
  }
  const parts = asks.slice(0, 3).map((s) => (s.ask ?? s.headline).replace(/\.$/, ""));
  const rest = asks.length - parts.length;
  const listed = parts.length === 1 ? parts[0]! : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
  const line = `${listed}${rest > 0 ? `, plus ${plural(rest, "more area")}` : ""}.`;
  return line.charAt(0).toUpperCase() + line.slice(1);
}

export function buildBriefing(args: {
  sections: Section[];
  kind: BriefingKind;
  title: string;
  now: number;
  nextAt: number | null;
}): Briefing {
  const needsYou = args.sections.filter((s) => s.needsYou).reduce((sum, s) => sum + s.count, 0);
  return {
    version: 1,
    generatedAt: args.now,
    kind: args.kind,
    title: args.title,
    headline: headlineFor(args.sections),
    needsYou,
    nextAt: args.nextAt,
    sections: args.sections,
  };
}
