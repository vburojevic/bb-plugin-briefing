// Sample data for tests and the dev preview. Names are made up.
import type { SdkLike, ThreadRow } from "../src/sdk";

export const NOW = new Date(2026, 10, 28, 7, 30).getTime();
const min = 60_000;

export function thread(over: Partial<ThreadRow> & { id: string }): ThreadRow {
  return {
    title: `Thread ${over.id}`,
    projectId: "proj_web",
    status: "idle",
    hasPendingInteraction: false,
    queuedWork: "none",
    lastReadAt: NOW,
    latestAttentionAt: NOW - 60 * min,
    updatedAt: NOW - 60 * min,
    environmentId: null,
    archivedAt: null,
    visibility: "visible",
    ...over,
  };
}

export const THREADS: ThreadRow[] = [
  thread({ id: "thr_wait", title: "Pick a color for the onboarding screen", hasPendingInteraction: true, latestAttentionAt: NOW - 12 * min, environmentId: "env_a" }),
  thread({ id: "thr_fail", title: "Migrate settings storage", status: "error", latestAttentionAt: NOW - 40 * min, environmentId: "env_b" }),
  thread({ id: "thr_done", title: "Write release notes for 2.3", lastReadAt: NOW - 5 * 60 * min, latestAttentionAt: NOW - 2 * 60 * min, environmentId: "env_c" }),
  thread({ id: "thr_old", title: "Read long ago", lastReadAt: null, latestAttentionAt: NOW - 72 * 60 * min }),
  thread({ id: "thr_run", title: "Running now", status: "active" }),
  thread({ id: "thr_hidden", title: "Background worker", hasPendingInteraction: true, visibility: "hidden" }),
];

export const PROJECTS = [
  { id: "proj_web", name: "Website" },
  { id: "proj_app", name: "Mobile app" },
];

export const PRS = {
  env_a: { outcome: "available", pullRequest: { number: 41, title: "Onboarding color tokens", state: "open", url: "https://github.com/example/web/pull/41", attention: "ready_to_merge", checks: { state: "passing" } } },
  env_b: { outcome: "available", pullRequest: { number: 39, title: "Settings storage migration", state: "open", url: "https://github.com/example/web/pull/39", attention: "checks_failed", checks: { state: "failing" } } },
  env_c: { outcome: "available", pullRequest: { number: 37, title: "Release notes", state: "merged", url: "https://github.com/example/web/pull/37", attention: "merged" } },
  env_d: { outcome: "absent" },
} as const;

export const POOL_RESOURCES = {
  resources: [
    { id: "res_1", providerId: "claude-code", label: "dev@example.com", accountKey: "a", scope: { kind: "shared" } },
    { id: "res_2", providerId: "codex", label: "ops@example.com", accountKey: "b", scope: { kind: "shared" } },
  ],
};
export const POOL_USAGE: Record<string, unknown> = {
  res_1: { accountKey: "a", observedAt: NOW, usage: { status: "ok", windows: [{ kind: "five-hour", id: "5h", label: "5-hour", usedPercent: 40, resetsAt: null }, { kind: "weekly", id: "w", label: "Weekly", usedPercent: 93, resetsAt: "2026-11-30T09:00:00.000Z" }] } },
  res_2: { accountKey: "b", observedAt: NOW, usage: { status: "unauthenticated" } },
};

export const AUTOMATIONS = {
  automations: [
    { automation: { id: "a1", projectId: "proj_web", name: "Nightly dependency check", enabled: true, lastRunStatus: "failed", lastRunAt: NOW - 6 * 60 * min, lastRunThreadId: "thr_auto", lastError: "npm audit exited 1" }, project: { id: "proj_web", name: "Website" } },
    { automation: { id: "a2", projectId: "proj_web", name: "Weekly cleanup", enabled: false, lastRunStatus: "succeeded" }, project: { id: "proj_web", name: "Website" } },
    { automation: { id: "a3", projectId: "proj_app", name: "Morning triage", enabled: true, lastRunStatus: "succeeded" }, project: { id: "proj_app", name: "Mobile app" } },
  ],
};

export const ADAPTER_REPLIES: Record<string, unknown> = {
  "admiral.strip_counts": { counts: { waiting: 2, running: 3, review: 0, queued: 1, blocked: 0, failed: 0, paused: 0, stuck: 0, orders: 4 }, at: NOW, waitingHere: 0 },
  "admiral.board_insights": { brief: { since: NOW - 12 * 60 * min, shipped: { count: 1, ids: ["o1"] }, landed: { count: 3, ids: [] }, failed: { count: 0, ids: [] } } },
  "collective.badge": { total: 3, plans: 1, picks: 0, upgrades: 2, inbox: 0, security: 0, failed: 0, label: "3 waiting" },
  "heatseeker.hosts": { hosts: [{ hostId: "h1", name: "Studio Mac", isServer: true, connected: true }] },
  "heatseeker.history": { hostId: "h1", spells: [{ id: 986, hostId: "h1", hostName: "Studio Mac", startedAt: NOW - 3 * 60 * min, endedAt: NOW - 3 * 60 * min + 18 * min, reason: "cpu", peakCpu: 412, culprits: [{ title: "Run the full test suite" }] }] },
  "vstack.inboxCount": { flags: 3, proposals: 1, total: 4 },
  "vstack.trends": { runs: [{ id: "r1", startedAt: NOW - 60 * min, score: 0.91 }, { id: "r0", startedAt: NOW - 600 * min, score: 0.88 }] },
  "argus.glance": { glance: { today: { readiness: { date: "2026-11-28", score: 78, has_data: true }, sleep_sessions: [{ id: "slp_today", date: "2026-11-28", asleep_minutes: 442 }, { id: "slp_prev", date: "2026-11-27", asleep_minutes: 480 }], summary: { date: "2026-11-28", goals: [{ met: true }, { met: false }, { met: true }] } } } },
};

export interface FakeSdkOptions {
  threads?: ThreadRow[];
  replies?: Record<string, unknown | ((input: unknown) => unknown)>;
  usageLimits?: Record<string, unknown>;
}

/** A plain SdkLike whose callRpc answers from a "plugin.method" table. */
export function fakeSdk(options: FakeSdkOptions = {}): SdkLike & { calls: string[] } {
  const calls: string[] = [];
  const replies: Record<string, unknown> = {
    "bb--github-pr-status.pullRequests": PRS,
    "account-pool.provider-usage.v1.listResources": POOL_RESOURCES,
    "account-pool.provider-usage.v1.getResource": (input: unknown) => POOL_USAGE[(input as { resourceId: string }).resourceId],
    "automations.automations_overview": AUTOMATIONS,
    ...ADAPTER_REPLIES,
    ...options.replies,
  };
  return {
    calls,
    threads: { list: async () => options.threads ?? THREADS },
    projects: { list: async () => PROJECTS },
    system: { usageLimits: async () => options.usageLimits ?? {} },
    plugins: {
      async callRpc({ pluginId, method, input, outputSchema }) {
        const key = `${pluginId}.${method}`;
        calls.push(key);
        if (!(key in replies)) throw new Error(`no reply for ${key}`);
        const reply = replies[key];
        const value = await (typeof reply === "function" ? (reply as (i: unknown) => unknown)(input) : reply);
        if (value instanceof Error) throw value;
        return outputSchema.parse(value);
      },
    },
  };
}

export const ALL_RUNNING = new Set(["bb--github-pr-status", "account-pool", "automations", "admiral", "collective", "heatseeker", "vstack", "argus"]);
