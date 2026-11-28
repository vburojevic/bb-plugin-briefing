import { describe, expect, it } from "vitest";
import { coreCollectors, maskAccount, poolSection, threadsSection, automationsSection } from "./collectors";
import { collectSections } from "./digest";
import { ALL_RUNNING, AUTOMATIONS, NOW, PROJECTS, THREADS, fakeSdk, thread } from "../test/fixtures";

const names = new Map(PROJECTS.map((p) => [p.id, p.name]));
const opts = { lookbackHours: 24 };

describe("threads", () => {
  it("counts waiting and failed as needing you, and lists unread finished threads", () => {
    const s = threadsSection(THREADS.filter((t) => t.visibility !== "hidden"), names, NOW, opts);
    expect(s.state).toBe("ok");
    expect(s.count).toBe(2);
    expect(s.needsYou).toBe(true);
    expect(s.tone).toBe("bad");
    expect(s.headline).toBe("1 thread waits for you, 1 failed, 1 finished to read");
    expect(s.items?.map((i) => i.threadId)).toEqual(["thr_wait", "thr_fail", "thr_done"]);
    expect(s.items?.[0]).toMatchObject({ detail: "Waiting for you · Website", tone: "warn" });
  });
  it("leaves out finished threads older than the look-back window", () => {
    const s = threadsSection([THREADS[3]!], names, NOW, opts);
    expect(s.state).toBe("quiet");
  });
  it("is quiet when nothing waits", () => {
    expect(threadsSection([thread({ id: "a" })], names, NOW, opts)).toMatchObject({ state: "quiet", count: 0 });
  });
  it("skips hidden worker threads", async () => {
    const [attention] = coreCollectors(fakeSdk(), opts);
    const body = await attention!.collect({ now: NOW, running: ALL_RUNNING, signal: new AbortController().signal });
    expect(body.items?.some((i) => i.threadId === "thr_hidden")).toBe(false);
  });
});

describe("pull requests", () => {
  it("reads open PRs for the threads' environments and ranks the ones to act on", async () => {
    const sdk = fakeSdk();
    const { sections } = await collectSections(coreCollectors(sdk, opts), { now: NOW, running: ALL_RUNNING });
    const prs = sections.find((s) => s.id === "prs")!;
    expect(prs.headline).toBe("2 open PRs, 2 to act on, 1 failing checks");
    expect(prs.count).toBe(2);
    expect(prs.tone).toBe("bad");
    expect(prs.items.map((i) => i.title)).toEqual(["#41 Onboarding color tokens", "#39 Settings storage migration"]);
    expect(prs.items[0]).toMatchObject({ url: "https://github.com/example/web/pull/41", threadId: "thr_wait", detail: "Ready to merge" });
  });
  it("is absent when GitHub PR Status is off", async () => {
    const running = new Set([...ALL_RUNNING].filter((id) => id !== "bb--github-pr-status"));
    const { sections } = await collectSections(coreCollectors(fakeSdk(), opts), { now: NOW, running });
    expect(sections.find((s) => s.id === "prs")!.state).toBe("absent");
  });
});

describe("accounts", () => {
  it("reports the tightest window across the pool and masks addresses", async () => {
    const { sections } = await collectSections(coreCollectors(fakeSdk(), opts), { now: NOW, running: ALL_RUNNING });
    const pool = sections.find((s) => s.id === "pool")!;
    expect(pool).toMatchObject({ state: "ok", value: "7%", count: 1, needsYou: true, tone: "bad", headline: "1 account under 10% left" });
    expect(pool.items[0]!.title).toBe("Claude Code · de…@example.com");
    expect(pool.items[0]!.detail).toMatch(/^7% left · Weekly · resets /);
  });
  it("falls back to bb's own provider limits without Account Pooler", async () => {
    const sdk = fakeSdk({ usageLimits: { "claude-code": { status: "ok", windows: [{ label: "5-hour", usedPercent: 20, resetsAt: null }] }, codex: { status: "not_installed" } } });
    const running = new Set([...ALL_RUNNING].filter((id) => id !== "account-pool"));
    const { sections } = await collectSections(coreCollectors(sdk, opts), { now: NOW, running });
    expect(sections.find((s) => s.id === "pool")).toMatchObject({ state: "ok", value: "80%", headline: "1 provider, all above 25% left", needsYou: false });
    expect(sdk.calls).not.toContain("account-pool.provider-usage.v1.listResources");
  });
  it("is quiet with no usage to read", () => {
    expect(poolSection([], "pool").state).toBe("quiet");
  });
  it("masks only the local part", () => {
    expect(maskAccount("someone@example.com")).toBe("so…@example.com");
    expect(maskAccount("Team plan")).toBe("Team plan");
  });
});

describe("automations", () => {
  it("lists failed runs and counts paused ones", () => {
    const s = automationsSection(AUTOMATIONS);
    expect(s).toMatchObject({ state: "ok", count: 1, headline: "1 failed, 1 paused", needsYou: true });
    expect(s.items?.[0]).toMatchObject({ title: "Nightly dependency check", detail: "Last run failed · Website", threadId: "thr_auto" });
  });
  it("flags an automation bb cannot run", () => {
    const s = automationsSection({ automations: [{ automation: { id: "x", problem: "missing-agent-prompt" } }] });
    expect(s).toMatchObject({ state: "ok", count: 1 });
    expect(s.items?.[0]!.detail).toBe("Needs fixing");
  });
  it("is quiet when every run passed", () => {
    expect(automationsSection({ automations: [AUTOMATIONS.automations[2]!] })).toMatchObject({ state: "quiet", headline: "1 automation running fine" });
  });
});
