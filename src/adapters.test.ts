import { describe, expect, it } from "vitest";
import { adapterCollectors, admiralSection, argusSection, collectiveSection, heatseekerSection, vstackSection } from "./adapters";
import { coreCollectors } from "./collectors";
import { buildBriefing, collectSections } from "./digest";
import { formatText } from "./text";
import { ADAPTER_REPLIES, ALL_RUNNING, NOW, fakeSdk } from "../test/fixtures";

const opts = { lookbackHours: 24 };
const run = (sdk = fakeSdk(), running: ReadonlySet<string> = ALL_RUNNING) =>
  collectSections([...coreCollectors(sdk, opts), ...adapterCollectors(sdk, opts)], { now: NOW, running }, 500);

describe("adapters with every plugin installed", () => {
  it("reads each plugin into one line", async () => {
    const { sections, failures } = await run();
    expect(failures).toEqual([]);
    const byId = Object.fromEntries(sections.map((s) => [s.id, s]));
    expect(byId.admiral).toMatchObject({ state: "ok", headline: "2 holds wait for you, 4 orders in flight, 3 landed, 1 shipped", needsYou: true, count: 2 });
    expect(byId.collective).toMatchObject({ headline: "1 machine drifted, 2 upgrades", count: 3 });
    expect(byId.heatseeker).toMatchObject({ headline: "1 hot spell in the last 24 h", needsYou: false });
    expect(byId.heatseeker!.items[0]).toMatchObject({ title: "Studio Mac: 18 min", detail: "peak 412% CPU · Run the full test suite" });
    expect(byId.vstack).toMatchObject({ headline: "1 proposal to review, 3 open flags, last eval 91%", count: 1 });
    expect(byId.argus).toMatchObject({ headline: "Readiness 78, 7 h 22 min asleep, 2 of 3 goals met", value: 78, needsYou: false });
  });
});

describe("fallback", () => {
  it("marks plugins that are not installed absent and never calls them", async () => {
    const sdk = fakeSdk();
    const core = new Set(["bb--github-pr-status", "automations"]);
    const { sections, failures } = await run(sdk, core);
    for (const id of ["admiral", "collective", "heatseeker", "vstack", "argus"]) {
      expect(sections.find((s) => s.id === id)).toMatchObject({ state: "absent", needsYou: false, items: [] });
    }
    expect(failures).toEqual([]);
    expect(sdk.calls.some((c) => /^(admiral|collective|heatseeker|vstack|argus)\./.test(c))).toBe(false);
  });
  it("turns a plugin that throws or answers in a new shape into one unavailable section", async () => {
    const sdk = fakeSdk({ replies: { "collective.badge": new Error("boom"), "argus.glance": { unexpected: true }, "vstack.inboxCount": { flags: "three" } } });
    const { sections, failures } = await run(sdk);
    expect(sections.find((s) => s.id === "collective")!.state).toBe("unavailable");
    expect(sections.find((s) => s.id === "vstack")!.state).toBe("unavailable");
    expect(sections.find((s) => s.id === "argus")!.state).toBe("unavailable");
    expect(sections.find((s) => s.id === "admiral")!.state).toBe("ok");
    expect(failures.map((f) => f.id).sort()).toEqual(["argus", "collective", "vstack"]);
  });
  it("gives up on a plugin that hangs", async () => {
    const sdk = fakeSdk({ replies: { "heatseeker.hosts": () => new Promise(() => {}) } });
    const started = Date.now();
    const { sections } = await run(sdk);
    expect(Date.now() - started).toBeLessThan(2_000);
    expect(sections.find((s) => s.id === "heatseeker")!.state).toBe("unavailable");
  });
  it("keeps text from other plugins short", async () => {
    const sdk = fakeSdk({ replies: { "heatseeker.history": { spells: [{ id: "s", hostName: "h".repeat(500), startedAt: NOW - 60_000, endedAt: NOW, peakCpu: 100 }] } } });
    const { sections } = await run(sdk);
    expect(sections.find((s) => s.id === "heatseeker")!.items[0]!.title.length).toBeLessThanOrEqual(100);
  });
  it("lets a slow source use its own time limit", async () => {
    const sdk = fakeSdk({ replies: { "collective.badge": () => new Promise((r) => setTimeout(() => r({ total: 0 }), 300)) } });
    const slow = adapterCollectors(sdk, opts).find((c) => c.id === "collective")!;
    const { sections } = await collectSections([{ ...slow, timeoutMs: 1_000 }], { now: NOW, running: ALL_RUNNING }, 100);
    expect(sections[0]!.state).toBe("quiet");
  });
  it("keeps Admiral's counts when its insights call fails", async () => {
    const sdk = fakeSdk({ replies: { "admiral.board_insights": new Error("old Admiral") } });
    const { sections } = await run(sdk);
    expect(sections.find((s) => s.id === "admiral")).toMatchObject({ state: "ok", headline: "2 holds wait for you, 4 orders in flight" });
  });
  it("omits Admiral cleanly when its RPC door refuses plugin callers", async () => {
    const sdk = fakeSdk({
      replies: {
        "admiral.strip_counts": new Error("HTTP 500: The plugin briefing cannot call strip_counts: Admiral's RPC door answers bb's own clients, the Fleet panel first, never another plugin (code: wrong-role)"),
      },
    });
    const running = new Set([...ALL_RUNNING].filter((id) => id !== "collective"));
    const { sections, failures } = await run(sdk, running);
    expect(sections.find((s) => s.id === "admiral")).toMatchObject({ state: "absent", value: null, needsYou: false });
    expect(failures.some((f) => f.id === "admiral")).toBe(false);
    expect(sdk.calls).not.toContain("admiral.board_insights");
    const text = formatText(buildBriefing({ sections, kind: "manual", title: "Briefing", now: NOW, nextAt: null }));
    expect(text).toContain("Not installed: Collective");
    expect(text).not.toContain("Not installed: Admiral");
    expect(text).not.toContain("Admiral");
  });
  it("omits Admiral cleanly on structured forbidden refusals and still fails on unexpected errors", async () => {
    const forbidden = fakeSdk({
      replies: {
        "admiral.strip_counts": () => Promise.reject({ code: "forbidden", message: "refused" }),
      },
    });
    const res1 = await run(forbidden);
    expect(res1.sections.find((s) => s.id === "admiral")).toMatchObject({ state: "absent", value: null });
    expect(res1.failures.some((f) => f.id === "admiral")).toBe(false);

    const broken = fakeSdk({
      replies: { "admiral.strip_counts": new Error("HTTP 500: database locked") },
    });
    const res2 = await run(broken);
    expect(res2.sections.find((s) => s.id === "admiral")!.state).toBe("unavailable");
    expect(res2.failures.some((f) => f.id === "admiral")).toBe(true);
  });
  it("marks Heatseeker unavailable when every host history call fails or any host fails schema parsing", async () => {
    const allFail = fakeSdk({ replies: { "heatseeker.history": new Error("bad shape") } });
    const res1 = await run(allFail);
    expect(res1.sections.find((s) => s.id === "heatseeker")!.state).toBe("unavailable");
    expect(res1.failures.some((f) => f.id === "heatseeker")).toBe(true);

    const schemaDrift = fakeSdk({
      replies: {
        "heatseeker.hosts": {
          hosts: [
            { hostId: "h1", name: "Quiet Mac", isServer: true, connected: true },
            { hostId: "h2", name: "Busy Mac", isServer: false, connected: true },
          ],
        },
        "heatseeker.history": (input: unknown) => {
          const { hostId } = input as { hostId: string };
          if (hostId === "h1") return { hostId: "h1", spells: [] };
          return { hostId: "h2", spells: [{ id: 1, hostName: "Busy Mac", startedAt: "bad", endedAt: null, peakCpu: 100 }] };
        },
      },
    });
    const res2 = await run(schemaDrift);
    expect(res2.sections.find((s) => s.id === "heatseeker")!.state).toBe("unavailable");
    expect(res2.failures.some((f) => f.id === "heatseeker")).toBe(true);
  });
  it("keeps Heatseeker spells from healthy hosts when another host fails", async () => {
    const sdk = fakeSdk({
      replies: {
        "heatseeker.hosts": {
          hosts: [
            { hostId: "h1", name: "Studio Mac", isServer: true, connected: true },
            { hostId: "h2", name: "Offline box", isServer: false, connected: false },
          ],
        },
        "heatseeker.history": (input: unknown) => {
          const { hostId } = input as { hostId: string };
          if (hostId === "h2") throw new Error("host offline");
          return ADAPTER_REPLIES["heatseeker.history"];
        },
      },
    });
    const { sections, failures } = await run(sdk);
    expect(sections.find((s) => s.id === "heatseeker")).toMatchObject({ state: "ok", headline: "1 hot spell in the last 24 h" });
    expect(failures.some((f) => f.id === "heatseeker")).toBe(false);
  });
  it("still writes a briefing when nothing can be read", async () => {
    const sdk = fakeSdk({ threads: [] });
    sdk.threads.list = async () => {
      throw new Error("server busy");
    };
    sdk.system.usageLimits = async () => {
      throw new Error("server busy");
    };
    const { sections } = await run(sdk, new Set());
    const b = buildBriefing({ sections, kind: "morning", title: "Morning briefing", now: NOW, nextAt: null });
    expect(b.needsYou).toBe(0);
    expect(b.headline).toBe("Nothing could be read this time.");
  });
});

describe("adapter sections", () => {
  it("Admiral waits for its first count", () => {
    expect(admiralSection({ counts: null }, null).state).toBe("quiet");
  });
  it("Collective is quiet when nothing waits", () => {
    expect(collectiveSection({ total: 0 }).headline).toBe("Every machine matches its setup");
  });
  it("Heatseeker puts an ongoing spell first and calls it out", () => {
    const s = heatseekerSection([{ id: "s", hostName: "Build box", startedAt: NOW - 25 * 60_000, endedAt: null, peakCpu: 600 }], NOW, 24);
    expect(s).toMatchObject({ headline: "1 machine running hot now", needsYou: true, tone: "warn" });
    expect(s.items?.[0]!.title).toBe("Build box: ongoing, 25 min");
  });
  it("vstack without an eval run still reports flags", () => {
    expect(vstackSection({ flags: 2, proposals: 0 }, null)).toMatchObject({ headline: "2 open flags", needsYou: false });
  });
  it("Argus without data is quiet", () => {
    expect(argusSection({ glance: null }).state).toBe("quiet");
    expect(argusSection(ADAPTER_REPLIES["argus.glance"] as never).tone).toBe("good");
  });
  it("Argus counts only today's sleep sessions and deduplicates by id", () => {
    const section = argusSection({
      glance: {
        today: {
          readiness: { date: "2026-11-28", score: 62, has_data: true },
          sleep_sessions: [
            { id: "s1", date: "2026-11-28", asleep_minutes: 427 },
            { id: "s1", date: "2026-11-28", asleep_minutes: 427 },
            { id: "s2", date: "2026-11-28", asleep_minutes: 68 },
            { id: "s3", date: "2026-11-27", asleep_minutes: 480 },
            { id: "s4", date: "2026-11-26", asleep_minutes: 460 },
          ],
          summary: { date: "2026-11-28", goals: [{ met: true }, { met: false }] },
        },
      },
    });
    expect(section).toMatchObject({ headline: "Readiness 62, 8 h 15 min asleep, 1 of 2 goals met", value: 62 });
  });
  it("Argus leaves out sleep and readiness from earlier dates, has_data false, or missing summary date", () => {
    const earlier = argusSection({
      glance: {
        today: {
          readiness: { date: "2026-11-27", score: 80, has_data: true },
          sleep_sessions: [{ id: "s3", date: "2026-11-27", asleep_minutes: 480 }],
          summary: { date: "2026-11-28", goals: [{ met: true }] },
        },
      },
    });
    expect(earlier).toMatchObject({ headline: "1 of 1 goals met", value: null });

    const noReadinessData = argusSection({
      glance: {
        today: {
          readiness: { date: "2026-11-28", score: 0, has_data: false },
          sleep_sessions: [{ id: "s3", date: "2026-11-27", asleep_minutes: 480 }],
          summary: { goals: [{ met: true }] },
        },
      },
    });
    expect(noReadinessData).toMatchObject({ headline: "1 of 1 goals met", value: null });

    const undated = argusSection({
      glance: {
        today: {
          readiness: { score: 74, has_data: true },
          sleep_sessions: [{ asleep_minutes: 442 }, { asleep_minutes: 480 }],
          summary: { goals: [{ met: true }] },
        },
      },
    });
    expect(undated).toMatchObject({ headline: "Readiness 74, 7 h 22 min asleep, 1 of 1 goals met", value: 74 });
  });
});
