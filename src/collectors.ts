// Core collectors: what every bb has. Threads that need the person, pull
// requests on those threads, account headroom, and automations that failed.
// Each one only reads.
import { z } from "zod";
import type { Collector } from "./digest";
import { clip, plural, type BriefItem, type SectionBody, type Tone } from "./model";
import { threadTitle, type SdkLike, type ThreadRow } from "./sdk";

export interface CoreOptions {
  /** How far back "finished" and "failed" reach, in hours. */
  lookbackHours: number;
}

const HOUR = 3_600_000;

function isUnreadFinished(thread: ThreadRow, since: number): boolean {
  if (thread.status !== "idle" || thread.hasPendingInteraction) return false;
  const attention = thread.latestAttentionAt ?? thread.updatedAt ?? 0;
  if (attention < since) return false;
  return thread.lastReadAt === null || thread.lastReadAt === undefined || attention > thread.lastReadAt;
}

function isFailed(thread: ThreadRow): boolean {
  return thread.status === "error" || thread.queuedWork === "failed";
}

async function openThreads(sdk: SdkLike): Promise<ThreadRow[]> {
  const threads = await sdk.threads.list({ archived: false, limit: 500 });
  return threads.filter((t) => !t.archivedAt && t.visibility !== "hidden");
}

async function projectNames(sdk: SdkLike): Promise<Map<string, string>> {
  try {
    const projects = await sdk.projects.list({ includePersonal: true });
    return new Map(projects.map((p) => [p.id, p.name]));
  } catch {
    return new Map();
  }
}

export function threadsSection(threads: ThreadRow[], names: Map<string, string>, now: number, options: CoreOptions): SectionBody {
  const since = now - options.lookbackHours * HOUR;
  const recent = (t: ThreadRow) => -(t.latestAttentionAt ?? t.updatedAt ?? 0);
  const waiting = threads.filter((t) => t.hasPendingInteraction).sort((a, b) => recent(a) - recent(b));
  const failed = threads.filter((t) => !t.hasPendingInteraction && isFailed(t)).sort((a, b) => recent(a) - recent(b));
  const unread = threads.filter((t) => !isFailed(t) && isUnreadFinished(t, since)).sort((a, b) => recent(a) - recent(b));
  const item = (t: ThreadRow, what: string, tone?: Tone): BriefItem => {
    const project = names.get(t.projectId);
    const row: BriefItem = { title: clip(threadTitle(t), 80), detail: project ? `${what} · ${project}` : what, threadId: t.id };
    const at = t.latestAttentionAt ?? t.updatedAt;
    if (at !== undefined) row.at = at;
    if (tone !== undefined) row.tone = tone;
    return row;
  };
  const items = [
    ...waiting.map((t) => item(t, "Waiting for you", "warn")),
    ...failed.map((t) => item(t, "Failed", "bad")),
    ...unread.map((t) => item(t, "Finished, unread")),
  ];
  const count = waiting.length + failed.length;
  const parts: string[] = [];
  if (waiting.length > 0) parts.push(`${plural(waiting.length, "thread")} ${waiting.length === 1 ? "waits" : "wait"} for you`);
  if (failed.length > 0) parts.push(`${failed.length} failed`);
  if (unread.length > 0) parts.push(`${unread.length} finished to read`);
  if (parts.length === 0) {
    return { state: "quiet", headline: "No thread is waiting for you", count: 0, value: 0, valueLabel: "Threads need you" };
  }
  return {
    state: "ok",
    tone: failed.length > 0 ? "bad" : waiting.length > 0 ? "warn" : "info",
    headline: parts.join(", "),
    count,
    value: count,
    valueLabel: "Threads need you",
    needsYou: count > 0,
    ask: [waiting.length > 0 ? plural(waiting.length, "thread") + " waiting" : null, failed.length > 0 ? plural(failed.length, "failed thread") : null].filter(Boolean).join(", "),
    items,
  };
}

// --- Pull requests, through bb's GitHub PR Status plugin -----------------

const PR_ATTENTION = {
  checks_failed: { label: "Checks failing", tone: "bad", act: true },
  changes_requested: { label: "Changes requested", tone: "warn", act: true },
  conflicts: { label: "Merge conflicts", tone: "warn", act: true },
  ready_to_merge: { label: "Ready to merge", tone: "good", act: true },
  review_requested: { label: "Review requested", tone: "info", act: false },
  checks_pending: { label: "Checks running", tone: "neutral", act: false },
  blocked: { label: "Blocked", tone: "warn", act: false },
  draft: { label: "Draft", tone: "neutral", act: false },
  queued: { label: "In merge queue", tone: "neutral", act: false },
  none: { label: "Open", tone: "neutral", act: false },
} as const satisfies Record<string, { label: string; tone: Tone; act: boolean }>;

const prSchema = z
  .object({
    number: z.number(),
    title: z.string(),
    state: z.string(),
    url: z.string(),
    attention: z.string().optional(),
    checks: z.object({ state: z.string() }).loose().optional(),
  })
  .loose();
const prResultSchema = z.record(
  z.string(),
  z.union([
    z.object({ outcome: z.literal("available"), pullRequest: prSchema }).loose(),
    z.object({ outcome: z.string() }).loose(),
  ]),
);
export type PrResult = z.infer<typeof prResultSchema>;

export function prsSection(threads: ThreadRow[], results: PrResult): SectionBody {
  const byEnv = new Map<string, ThreadRow>();
  for (const t of threads) if (t.environmentId) byEnv.set(t.environmentId, t);
  const seen = new Set<string>();
  const open: Array<{ pr: z.infer<typeof prSchema>; thread?: ThreadRow }> = [];
  for (const [env, result] of Object.entries(results)) {
    if (result.outcome !== "available" || !("pullRequest" in result)) continue;
    const pr = prSchema.safeParse(result.pullRequest);
    if (!pr.success || (pr.data.state !== "open" && pr.data.state !== "draft")) continue;
    if (seen.has(pr.data.url)) continue;
    seen.add(pr.data.url);
    const thread = byEnv.get(env);
    open.push(thread === undefined ? { pr: pr.data } : { pr: pr.data, thread });
  }
  const meta = (attention?: string) => PR_ATTENTION[(attention ?? "none") as keyof typeof PR_ATTENTION] ?? PR_ATTENTION.none;
  const act = open.filter((o) => meta(o.pr.attention).act);
  const failing = open.filter((o) => o.pr.attention === "checks_failed");
  if (open.length === 0) return { state: "quiet", headline: "No open pull requests", count: 0, value: 0, valueLabel: "PRs to act on" };
  const order = (o: (typeof open)[number]) => (meta(o.pr.attention).act ? 0 : 1);
  const items = [...open].sort((a, b) => order(a) - order(b)).map((o): BriefItem => {
    const m = meta(o.pr.attention);
    const row: BriefItem = { title: clip(`#${o.pr.number} ${o.pr.title}`, 80), detail: m.label, url: o.pr.url };
    if (m.tone !== "neutral") row.tone = m.tone;
    if (o.thread) row.threadId = o.thread.id;
    return row;
  });
  const parts = [`${plural(open.length, "open PR")}`];
  if (act.length > 0) parts.push(`${act.length} to act on`);
  if (failing.length > 0) parts.push(`${failing.length} failing checks`);
  return {
    state: "ok",
    tone: failing.length > 0 ? "bad" : act.length > 0 ? "warn" : "neutral",
    headline: parts.join(", "),
    count: act.length,
    value: act.length,
    valueLabel: "PRs to act on",
    needsYou: act.length > 0,
    ask: `${plural(act.length, "PR")} to act on`,
    items,
  };
}

// --- Account headroom ----------------------------------------------------

const windowSchema = z
  .object({ label: z.string().optional(), kind: z.string().optional(), usedPercent: z.number(), resetsAt: z.string().nullable().optional() })
  .loose();
const okUsageSchema = z.object({ status: z.literal("ok"), windows: z.array(windowSchema) }).loose();
const usageSchema = z.object({ status: z.string() }).loose();
const resourcesSchema = z
  .object({
    resources: z.array(z.object({ id: z.string(), providerId: z.string(), label: z.string().nullable().optional() }).loose()),
  })
  .loose();
const resourceSchema = z.object({ usage: usageSchema }).loose();

export interface Account {
  name: string;
  windows: Array<{ label: string; left: number; resetsAt: string | null }>;
}

/** "someone@example.com" becomes "so…@example.com": the card can travel. */
export function maskAccount(label: string): string {
  const at = label.indexOf("@");
  if (at <= 0) return label;
  return `${label.slice(0, Math.min(2, at))}…${label.slice(at)}`;
}

const PROVIDER_NAMES: Record<string, string> = { "claude-code": "Claude Code", codex: "Codex" };

function resetText(resetsAt: string | null): string | null {
  if (resetsAt === null) return null;
  const date = new Date(resetsAt);
  if (Number.isNaN(date.getTime())) return null;
  return `resets ${date.toLocaleString("en-US", { weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false })}`;
}

export function poolSection(accounts: Account[], source: "pool" | "providers"): SectionBody {
  const rated = accounts
    .filter((a) => a.windows.length > 0)
    .map((a) => {
      const tightest = a.windows.reduce((low, w) => (w.left < low.left ? w : low));
      return { name: a.name, tightest };
    })
    .sort((a, b) => a.tightest.left - b.tightest.left);
  if (rated.length === 0) {
    return { state: "quiet", headline: source === "pool" ? "No account reports usage yet" : "No provider reports usage yet", value: null, valueLabel: "Lowest left" };
  }
  const lowest = rated[0]!.tightest.left;
  const low = rated.filter((r) => r.tightest.left < 10);
  const tight = rated.filter((r) => r.tightest.left < 25);
  const toneFor = (left: number): Tone => (left < 10 ? "bad" : left < 25 ? "warn" : "good");
  const items = rated.map((r): BriefItem => {
    const reset = resetText(r.tightest.resetsAt);
    return {
      title: r.name,
      detail: [`${Math.round(r.tightest.left)}% left`, r.tightest.label, reset].filter(Boolean).join(" · "),
      tone: toneFor(r.tightest.left),
    };
  });
  const noun = source === "pool" ? "account" : "provider";
  const headline =
    low.length > 0
      ? `${plural(low.length, noun)} under 10% left`
      : tight.length > 0
        ? `${plural(tight.length, noun)} under 25% left`
        : `${plural(rated.length, noun)}, all above 25% left`;
  return {
    state: "ok",
    tone: toneFor(lowest),
    headline,
    count: low.length,
    value: `${Math.round(lowest)}%`,
    valueLabel: "Lowest left",
    needsYou: low.length > 0,
    ask: `${plural(low.length, noun)} almost out`,
    items,
  };
}

function windowsOf(usage: unknown): Account["windows"] {
  const ok = okUsageSchema.safeParse(usage);
  if (!ok.success) return [];
  return ok.data.windows.map((w) => ({
    label: w.label ?? w.kind ?? "window",
    left: Math.max(0, 100 - w.usedPercent),
    resetsAt: w.resetsAt ?? null,
  }));
}

async function poolAccounts(sdk: SdkLike, signal: AbortSignal): Promise<Account[]> {
  const { resources } = await sdk.plugins.callRpc({
    pluginId: "account-pool",
    method: "provider-usage.v1.listResources",
    input: {},
    outputSchema: resourcesSchema,
    signal,
  });
  const accounts = await Promise.all(
    resources.slice(0, 20).map(async (r): Promise<Account | null> => {
      try {
        const { usage } = await sdk.plugins.callRpc({
          pluginId: "account-pool",
          method: "provider-usage.v1.getResource",
          input: { resourceId: r.id, refresh: false },
          outputSchema: resourceSchema,
          signal,
        });
        const provider = PROVIDER_NAMES[r.providerId] ?? r.providerId;
        return { name: r.label ? `${provider} · ${maskAccount(r.label)}` : provider, windows: windowsOf(usage) };
      } catch {
        return null;
      }
    }),
  );
  return accounts.filter((a): a is Account => a !== null);
}

async function providerAccounts(sdk: SdkLike): Promise<Account[]> {
  const limits = await sdk.system.usageLimits({ refresh: false });
  return Object.entries(limits).map(([providerId, raw]) => {
    return { name: PROVIDER_NAMES[providerId] ?? providerId, windows: windowsOf(raw) };
  });
}

// --- Automations ---------------------------------------------------------

const automationSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    enabled: z.boolean(),
    lastRunStatus: z.string().nullable().optional(),
    lastRunAt: z.number().nullable().optional(),
    lastRunThreadId: z.string().nullable().optional(),
    lastError: z.string().nullable().optional(),
  })
  .loose();
const automationsSchema = z
  .object({
    automations: z.array(
      z
        .object({
          automation: z.union([automationSchema, z.object({ id: z.string(), problem: z.string() }).loose()]),
          project: z.object({ name: z.string() }).loose().optional(),
        })
        .loose(),
    ),
  })
  .loose();
export type AutomationsOverview = z.infer<typeof automationsSchema>;

export function automationsSection(overview: AutomationsOverview): SectionBody {
  const all = overview.automations;
  if (all.length === 0) return { state: "quiet", headline: "No automations", value: 0, valueLabel: "Failed automations" };
  const failed: BriefItem[] = [];
  let paused = 0;
  for (const entry of all) {
    const parsed = automationSchema.safeParse(entry.automation);
    const where = entry.project?.name;
    if (!parsed.success) {
      const name = "name" in entry.automation && typeof entry.automation.name === "string" ? entry.automation.name : "An automation";
      failed.push({ title: name, detail: ["Needs fixing", where].filter(Boolean).join(" · "), tone: "bad" });
      continue;
    }
    const a = parsed.data;
    if (!a.enabled) paused += 1;
    if (a.lastRunStatus === "failed") {
      const row: BriefItem = { title: clip(a.name, 80), detail: ["Last run failed", where].filter(Boolean).join(" · "), tone: "bad" };
      if (a.lastRunAt) row.at = a.lastRunAt;
      if (a.lastRunThreadId) row.threadId = a.lastRunThreadId;
      failed.push(row);
    }
  }
  const active = all.length - paused;
  if (failed.length === 0) {
    return {
      state: "quiet",
      headline: `${plural(active, "automation")} running fine${paused > 0 ? `, ${paused} paused` : ""}`,
      value: 0,
      valueLabel: "Failed automations",
    };
  }
  return {
    state: "ok",
    tone: "bad",
    headline: `${failed.length} failed${paused > 0 ? `, ${paused} paused` : ""}`,
    count: failed.length,
    value: failed.length,
    valueLabel: "Failed automations",
    needsYou: true,
    ask: plural(failed.length, "failed automation"),
    items: failed,
  };
}

export function coreCollectors(sdk: SdkLike, options: CoreOptions): Collector[] {
  // Threads and PRs share one thread list per briefing.
  let threads: Promise<ThreadRow[]> | null = null;
  const sharedThreads = () => (threads ??= openThreads(sdk));
  return [
    {
      id: "attention",
      label: "Threads",
      icon: "messages-square",
      kind: "core",
      async collect({ now }) {
        const [list, names] = await Promise.all([sharedThreads(), projectNames(sdk)]);
        return threadsSection(list, names, now, options);
      },
    },
    {
      id: "prs",
      label: "Pull requests",
      icon: "git-pull-request",
      kind: "core",
      async collect({ running, signal }) {
        if (!running.has("bb--github-pr-status")) {
          return { state: "absent", headline: "GitHub PR Status is off" };
        }
        const list = await sharedThreads();
        const keys = [...new Set(list.map((t) => t.environmentId).filter((e): e is string => typeof e === "string" && e !== ""))].slice(0, 200);
        if (keys.length === 0) return prsSection(list, {});
        const results = await sdk.plugins.callRpc({
          pluginId: "bb--github-pr-status",
          method: "pullRequests",
          input: { keys },
          outputSchema: prResultSchema,
          signal,
        });
        return prsSection(list, results);
      },
    },
    {
      id: "pool",
      label: "Accounts",
      icon: "gauge",
      kind: "core",
      // Provider limits can take a while when bb refreshes them.
      timeoutMs: 20_000,
      async collect({ running, signal }) {
        if (running.has("account-pool")) return poolSection(await poolAccounts(sdk, signal), "pool");
        return poolSection(await providerAccounts(sdk), "providers");
      },
    },
    {
      id: "automations",
      label: "Automations",
      icon: "calendar-clock",
      kind: "core",
      async collect({ running, signal }) {
        if (!running.has("automations")) return { state: "absent", headline: "Automations is off" };
        const overview = await sdk.plugins.callRpc({
          pluginId: "automations",
          method: "automations_overview",
          input: null,
          outputSchema: automationsSchema,
          signal,
        });
        return automationsSection(overview);
      },
    },
  ];
}
