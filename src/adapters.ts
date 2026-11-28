// Optional adapters. Each reads one other plugin over its RPC when that
// plugin is installed and running; otherwise its section is "absent" and the
// briefing leaves it out. Schemas are loose on purpose: a field another
// plugin adds never breaks the read, and a field it drops makes only that
// section "unavailable".
import { z } from "zod";
import type { Collector } from "./digest";
import { clip, plural, type BriefItem, type SectionBody } from "./model";
import type { SdkLike } from "./sdk";

export const ADAPTER_IDS = ["admiral", "collective", "heatseeker", "vstack", "argus"] as const;

const HOUR = 3_600_000;

function minutes(ms: number): string {
  const total = Math.max(1, Math.round(ms / 60_000));
  if (total < 60) return `${total} min`;
  const h = Math.floor(total / 60);
  const m = total % 60;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

// --- Admiral: holds waiting on the person, orders, landings ---------------

const stripSchema = z
  .object({
    counts: z.object({ waiting: z.number(), running: z.number().optional(), orders: z.number().optional(), failed: z.number().optional() }).loose().nullable(),
  })
  .loose();
const insightsSchema = z
  .object({
    brief: z
      .object({
        shipped: z.object({ count: z.number() }).loose().optional(),
        landed: z.object({ count: z.number() }).loose().optional(),
        failed: z.object({ count: z.number() }).loose().optional(),
      })
      .loose()
      .nullable()
      .optional(),
  })
  .loose();

export function admiralSection(strip: z.infer<typeof stripSchema>, insights: z.infer<typeof insightsSchema> | null): SectionBody {
  const counts = strip.counts;
  if (counts === null) return { state: "quiet", headline: "Still counting", value: null, valueLabel: "Holds" };
  const landed = insights?.brief?.landed?.count ?? 0;
  const shipped = insights?.brief?.shipped?.count ?? 0;
  const failed = counts.failed ?? 0;
  const parts: string[] = [];
  if (counts.waiting > 0) parts.push(`${plural(counts.waiting, "hold")} ${counts.waiting === 1 ? "waits" : "wait"} for you`);
  if (failed > 0) parts.push(`${failed} failed`);
  if (counts.orders) parts.push(`${plural(counts.orders, "order")} in flight`);
  if (landed > 0) parts.push(`${landed} landed`);
  if (shipped > 0) parts.push(`${shipped} shipped`);
  const headline = parts.length === 0 ? "No orders in flight" : parts.join(", ");
  const items: BriefItem[] = [];
  if (counts.waiting > 0) items.push({ title: plural(counts.waiting, "hold"), detail: "Waiting for your answer in Admiral", tone: "warn" });
  if (failed > 0) items.push({ title: plural(failed, "failed order"), detail: "Open Admiral to retry or retire", tone: "bad" });
  return {
    state: parts.length === 0 ? "quiet" : "ok",
    tone: failed > 0 ? "bad" : counts.waiting > 0 ? "warn" : landed + shipped > 0 ? "good" : "neutral",
    headline,
    count: counts.waiting + failed,
    value: counts.waiting,
    valueLabel: "Holds",
    needsYou: counts.waiting + failed > 0,
    ask: [counts.waiting > 0 ? plural(counts.waiting, "Admiral hold") : null, failed > 0 ? plural(failed, "failed order") : null].filter(Boolean).join(", "),
    items,
  };
}

// --- Collective: drift, upgrades, inbox, security ------------------------

const waitingSchema = z
  .object({
    total: z.number(),
    plans: z.number().optional(),
    upgrades: z.number().optional(),
    inbox: z.number().optional(),
    security: z.number().optional(),
    failed: z.number().optional(),
  })
  .loose();

export function collectiveSection(w: z.infer<typeof waitingSchema>): SectionBody {
  const parts: string[] = [];
  const items: BriefItem[] = [];
  const add = (n: number | undefined, one: string, many: string, detail: string, tone: "warn" | "bad" | "info") => {
    if (!n) return;
    const text = n === 1 ? `1 ${one}` : `${n} ${many}`;
    parts.push(text);
    items.push({ title: text.charAt(0).toUpperCase() + text.slice(1), detail, tone });
  };
  add(w.plans, "machine drifted", "machines drifted", "A plan to review in Collective", "warn");
  add(w.upgrades, "upgrade", "upgrades", "Ready to apply in Collective", "info");
  add(w.inbox, "inbox proposal", "inbox proposals", "Waiting in the Collective inbox", "warn");
  add(w.security, "security finding", "security findings", "Listed in Collective", "bad");
  add(w.failed, "failed apply", "failed applies", "Open Collective to retry", "bad");
  if (w.total === 0 || parts.length === 0) return { state: "quiet", headline: "Every machine matches its setup", value: 0, valueLabel: "Waiting" };
  return {
    state: "ok",
    tone: w.security || w.failed ? "bad" : "warn",
    headline: parts.join(", "),
    count: w.total,
    value: w.total,
    valueLabel: "Waiting",
    needsYou: true,
    ask: `${plural(w.total, "machine change")} in Collective`,
    items,
  };
}

// --- Heatseeker: hot spells ----------------------------------------------

const hostsSchema = z.object({ hosts: z.array(z.object({ hostId: z.string(), name: z.string(), connected: z.boolean() }).loose()) }).loose();
const spellSchema = z
  .object({
    id: z.union([z.string(), z.number()]),
    hostName: z.string(),
    startedAt: z.number(),
    endedAt: z.number().nullable(),
    peakCpu: z.number(),
    culprits: z.array(z.object({ title: z.string().nullable() }).loose()).optional(),
  })
  .loose();
const historySchema = z.object({ spells: z.array(spellSchema) }).loose();
export type Spell = z.infer<typeof spellSchema>;

export function heatseekerSection(spells: Spell[], now: number, lookbackHours: number): SectionBody {
  const since = now - lookbackHours * HOUR;
  const recent = spells.filter((s) => (s.endedAt ?? now) >= since).sort((a, b) => b.startedAt - a.startedAt);
  if (recent.length === 0) return { state: "quiet", headline: `No hot spells in the last ${lookbackHours} h`, value: 0, valueLabel: "Hot spells" };
  const ongoing = recent.filter((s) => s.endedAt === null);
  const items = recent.map((s): BriefItem => {
    const culprit = s.culprits?.find((c) => c.title)?.title;
    const length = s.endedAt === null ? `ongoing, ${minutes(now - s.startedAt)}` : minutes(s.endedAt - s.startedAt);
    return {
      title: `${s.hostName}: ${length}`,
      detail: [`peak ${Math.round(s.peakCpu)}% CPU`, culprit ? clip(culprit, 50) : null].filter(Boolean).join(" · "),
      tone: s.endedAt === null ? "warn" : "neutral",
      at: s.startedAt,
    };
  });
  return {
    state: "ok",
    tone: ongoing.length > 0 ? "warn" : "neutral",
    headline: ongoing.length > 0 ? `${plural(ongoing.length, "machine")} running hot now` : `${plural(recent.length, "hot spell")} in the last ${lookbackHours} h`,
    count: ongoing.length,
    value: recent.length,
    valueLabel: "Hot spells",
    needsYou: ongoing.length > 0,
    ask: `${plural(ongoing.length, "machine")} running hot`,
    items,
  };
}

// --- vstack: flags, proposals, the latest eval ---------------------------

const inboxCountSchema = z.object({ flags: z.number(), proposals: z.number(), total: z.number().optional() }).loose();
const trendsSchema = z
  .object({ runs: z.array(z.object({ startedAt: z.number(), score: z.number().nullable() }).loose()) })
  .loose();

export function vstackSection(inbox: z.infer<typeof inboxCountSchema>, trends: z.infer<typeof trendsSchema> | null): SectionBody {
  const latest = trends?.runs.filter((r) => r.score !== null).sort((a, b) => b.startedAt - a.startedAt)[0];
  const parts: string[] = [];
  if (inbox.proposals > 0) parts.push(`${plural(inbox.proposals, "proposal")} to review`);
  if (inbox.flags > 0) parts.push(`${plural(inbox.flags, "open flag")}`);
  const score = latest?.score;
  const scoreText = score === undefined || score === null ? null : score <= 1 ? `${Math.round(score * 100)}%` : `${Math.round(score)}`;
  if (scoreText !== null) parts.push(`last eval ${scoreText}`);
  if (parts.length === 0) return { state: "quiet", headline: "No flags or proposals", value: 0, valueLabel: "To review" };
  const items: BriefItem[] = [];
  if (inbox.proposals > 0) items.push({ title: plural(inbox.proposals, "proposal"), detail: "Waiting for review in the vstack cockpit", tone: "warn" });
  if (inbox.flags > 0) items.push({ title: plural(inbox.flags, "open flag"), detail: "Skills that misfired or gave wrong advice", tone: "info" });
  return {
    state: "ok",
    tone: inbox.proposals > 0 ? "warn" : "neutral",
    headline: parts.join(", "),
    count: inbox.proposals,
    value: inbox.proposals,
    valueLabel: "To review",
    needsYou: inbox.proposals > 0,
    ask: `${plural(inbox.proposals, "vstack proposal")}`,
    items,
  };
}

// --- Argus: readiness, sleep, goals --------------------------------------

const glanceSchema = z
  .object({
    glance: z
      .object({
        today: z
          .object({
            readiness: z.object({ date: z.string().optional(), score: z.number().nullable(), has_data: z.boolean().optional() }).loose().nullable().optional(),
            sleep_sessions: z
              .array(
                z
                  .object({
                    id: z.string().optional(),
                    date: z.string().optional(),
                    asleep_minutes: z.number().nullable().optional(),
                    duration_minutes: z.number().nullable().optional(),
                  })
                  .loose(),
              )
              .optional(),
            summary: z
              .object({
                date: z.string().optional(),
                goals: z.array(z.object({ met: z.boolean() }).loose()).optional(),
              })
              .loose()
              .optional(),
          })
          .loose(),
      })
      .loose()
      .nullable(),
  })
  .loose();

export function argusSection(g: z.infer<typeof glanceSchema>): SectionBody {
  const today = g.glance?.today;
  if (!today) return { state: "quiet", headline: "No health data yet today", value: null, valueLabel: "Readiness" };
  const todayDate = today.summary?.date;
  const readiness = today.readiness;
  const score =
    readiness?.has_data !== false &&
    readiness?.score !== null &&
    readiness?.score !== undefined &&
    (!todayDate || !readiness.date || readiness.date === todayDate)
      ? readiness.score
      : null;
  const sessions = today.sleep_sessions ?? [];
  const hasSessionDates = sessions.some((s) => typeof s.date === "string" && s.date.length > 0);
  const todaySessions = hasSessionDates ? (todayDate ? sessions.filter((s) => s.date === todayDate) : []) : sessions.slice(0, 1);
  const seenIds = new Set<string>();
  const asleep = todaySessions.reduce((sum, s) => {
    if (s.id) {
      if (seenIds.has(s.id)) return sum;
      seenIds.add(s.id);
    }
    return sum + (s.asleep_minutes ?? s.duration_minutes ?? 0);
  }, 0);
  const goals = today.summary?.goals ?? [];
  const met = goals.filter((goal) => goal.met).length;
  const parts: string[] = [];
  if (score !== null) parts.push(`readiness ${Math.round(score)}`);
  if (asleep > 0) parts.push(`${minutes(asleep * 60_000)} asleep`);
  if (goals.length > 0) parts.push(`${met} of ${goals.length} goals met`);
  if (parts.length === 0) return { state: "quiet", headline: "No health data yet today", value: null, valueLabel: "Readiness" };
  const headline = parts.join(", ");
  return {
    state: "ok",
    tone: score === null ? "neutral" : score >= 70 ? "good" : score >= 50 ? "neutral" : "warn",
    headline: headline.charAt(0).toUpperCase() + headline.slice(1),
    count: 0,
    value: score === null ? null : Math.round(score),
    valueLabel: "Readiness",
    needsYou: false,
    items: [],
  };
}

function isPluginRpcRefused(error: unknown): boolean {
  if (typeof error === "object" && error !== null) {
    const rec = error as { code?: unknown; serverCode?: unknown };
    if (rec.code === "forbidden" || rec.serverCode === "wrong-role") return true;
  }
  const message =
    error instanceof Error
      ? error.message
      : typeof error === "object" && error !== null && typeof (error as { message?: unknown }).message === "string"
        ? (error as { message: string }).message
        : String(error);
  return /\bwrong-role\b|never another plugin|plugin\s+\S+\s+cannot call\s+strip_counts/i.test(message);
}

function isSchemaError(error: unknown): boolean {
  return error instanceof z.ZodError || (error instanceof Error && error.name === "ZodError");
}

export function adapterCollectors(sdk: SdkLike, options: { lookbackHours: number }): Collector[] {
  const call = <T>(pluginId: string, method: string, input: unknown, outputSchema: z.ZodType<T>, signal: AbortSignal) =>
    sdk.plugins.callRpc({ pluginId, method, input, outputSchema, signal });
  return [
    {
      id: "admiral",
      label: "Admiral",
      icon: "anchor",
      kind: "adapter",
      pluginId: "admiral",
      async collect({ signal }) {
        const offset = -new Date().getTimezoneOffset();
        let strip: z.infer<typeof stripSchema>;
        try {
          strip = await call("admiral", "strip_counts", null, stripSchema, signal);
        } catch (error) {
          // Admiral restricts its RPC door to bb's own clients, never other
          // plugins; omit the section cleanly instead of showing a permanent error.
          if (isPluginRpcRefused(error)) return { state: "absent", headline: "Not open to plugins", value: null };
          throw error;
        }
        const insights = await call("admiral", "board_insights", { utcOffsetMinutes: offset, days: 1, summaryOnly: true }, insightsSchema, signal).catch(() => null);
        return admiralSection(strip, insights);
      },
    },
    {
      id: "collective",
      label: "Collective",
      icon: "monitor-smartphone",
      kind: "adapter",
      pluginId: "collective",
      async collect({ signal }) {
        return collectiveSection(await call("collective", "badge", null, waitingSchema, signal));
      },
    },
    {
      id: "heatseeker",
      label: "Heatseeker",
      icon: "thermometer",
      kind: "adapter",
      pluginId: "heatseeker",
      async collect({ signal, now }) {
        const { hosts } = await call("heatseeker", "hosts", null, hostsSchema, signal);
        const targetHosts = hosts.slice(0, 8);
        const settled = await Promise.allSettled(
          targetHosts.map((h) =>
            call("heatseeker", "history", { hostId: h.hostId, range: options.lookbackHours > 24 ? "7d" : "24h" }, historySchema, signal),
          ),
        );
        const schemaFailure = settled.find((r): r is PromiseRejectedResult => r.status === "rejected" && isSchemaError(r.reason));
        if (schemaFailure) throw schemaFailure.reason;
        const fulfilled = settled.filter((r): r is PromiseFulfilledResult<z.infer<typeof historySchema>> => r.status === "fulfilled");
        if (targetHosts.length > 0 && fulfilled.length === 0) {
          const rejected = settled.find((r): r is PromiseRejectedResult => r.status === "rejected");
          throw rejected?.reason ?? new Error("could not read heatseeker history");
        }
        return heatseekerSection(fulfilled.flatMap((r) => r.value.spells), now, options.lookbackHours);
      },
    },
    {
      id: "vstack",
      label: "vstack",
      icon: "layers",
      kind: "adapter",
      pluginId: "vstack",
      async collect({ signal }) {
        const [inbox, trends] = await Promise.all([
          call("vstack", "inboxCount", null, inboxCountSchema, signal),
          call("vstack", "trends", { skill: null }, trendsSchema, signal).catch(() => null),
        ]);
        return vstackSection(inbox, trends);
      },
    },
    {
      id: "argus",
      label: "Argus",
      icon: "heart-pulse",
      kind: "adapter",
      pluginId: "argus",
      async collect({ signal }) {
        return argusSection(await call("argus", "glance", { refresh: false }, glanceSchema, signal));
      },
    },
  ];
}
