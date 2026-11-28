import { afterEach, describe, expect, it, vi } from "vitest";
import { createFakePluginHost } from "@get-bb/plugin-sdk/testing";
import plugin from "./server";
import { briefingSchema } from "./src/model";
import { ALL_RUNNING, fakeSdk } from "./test/fixtures";

async function boot(settings: Record<string, unknown> = {}, running: ReadonlySet<string> = ALL_RUNNING) {
  const sdk = fakeSdk();
  const { bb, harness } = createFakePluginHost({
    pluginId: "briefing",
    settings,
    sdk: {
      plugins: {
        list: async () => ({ plugins: [...running].map((id) => ({ id, status: "running" })) }),
        callRpc: sdk.plugins.callRpc,
      },
      threads: { list: (...args: Parameters<typeof sdk.threads.list>) => sdk.threads.list(...args) },
      projects: { list: sdk.projects.list },
      system: { usageLimits: sdk.system.usageLimits },
    } as never,
  });
  await plugin(bb);
  return { bb, harness, sdk };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("server", () => {
  it("registers the feed, RPC, CLI and the minute tick, and no agent tool", async () => {
    const { harness } = await boot();
    const r = harness.inspection.registrations;
    expect(JSON.stringify(r)).toContain("/iris/latest");
    expect(JSON.stringify(r)).toContain("tick");
    expect(JSON.stringify(r.agentTools ?? [])).toBe("[]");
  });

  it("answers latest with null before the first briefing, then refresh writes one", async () => {
    const { harness } = await boot();
    expect(await harness.behavior.callRpc("latest", null)).toEqual({ briefing: null, generating: false });
    const { briefing } = (await harness.behavior.callRpc("refresh", null)) as { briefing: unknown };
    const parsed = briefingSchema.parse(briefing);
    expect(parsed.kind).toBe("manual");
    expect(parsed.sections.map((s) => s.id)).toEqual(["attention", "prs", "pool", "automations", "admiral", "collective", "heatseeker", "vstack", "argus"]);
    expect(harness.realtimeSignals.at(-1)).toMatchObject({ channel: "briefing-updated" });
    expect((await harness.behavior.callRpc("latest", null)) as object).toMatchObject({ briefing: { generatedAt: parsed.generatedAt } });
  });

  it("serves the Iris feed as JSON, writing a briefing on first read", async () => {
    const { harness } = await boot();
    const res = await harness.behavior.fetchHttp("GET", "/iris/latest");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/json");
    expect(briefingSchema.safeParse(await res.json()).success).toBe(true);
  });

  it("leaves adapters out when set to core only", async () => {
    const { harness, sdk } = await boot({ adapters: "off" });
    const { briefing } = (await harness.behavior.callRpc("refresh", null)) as { briefing: { sections: { id: string }[] } };
    expect(briefing.sections.map((s) => s.id)).toEqual(["attention", "prs", "pool", "automations"]);
    expect(sdk.calls.some((c) => c.startsWith("admiral."))).toBe(false);
  });

  it("writes the morning briefing once at 07:30 and not again on the next tick", async () => {
    const { harness } = await boot();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 10, 28, 7, 30, 5));
    await harness.behavior.runSchedule("tick");
    const first = (await harness.behavior.callRpc("latest", null)) as { briefing: { kind: string; generatedAt: number; nextAt: number } };
    expect(first.briefing.kind).toBe("morning");
    expect(first.briefing.nextAt).toBe(new Date(2026, 10, 28, 18, 0).getTime());
    vi.setSystemTime(new Date(2026, 10, 28, 7, 31, 5));
    await harness.behavior.runSchedule("tick");
    const second = (await harness.behavior.callRpc("latest", null)) as { briefing: { generatedAt: number } };
    expect(second.briefing.generatedAt).toBe(first.briefing.generatedAt);
    vi.setSystemTime(new Date(2026, 10, 28, 18, 0, 30));
    await harness.behavior.runSchedule("tick");
    expect(((await harness.behavior.callRpc("latest", null)) as { briefing: { kind: string } }).briefing.kind).toBe("evening");
  });

  it("still writes a slot that comes due while a manual refresh runs", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const { harness, sdk } = await boot();
    const list = sdk.threads.list;
    let hold = true;
    sdk.threads.list = async (...args) => {
      if (hold) {
        hold = false;
        await gate;
      }
      return list(...args);
    };
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 10, 28, 17, 59, 58));
    const manual = harness.behavior.callRpc("refresh", null);
    vi.setSystemTime(new Date(2026, 10, 28, 18, 0, 5));
    const tick = harness.behavior.runSchedule("tick");
    release();
    await manual;
    await tick;
    expect(((await harness.behavior.callRpc("latest", null)) as { briefing: { kind: string } }).briefing.kind).toBe("evening");
  });

  it("follows new times without a reload, and writes nothing with no times", async () => {
    const { harness } = await boot({ times: "" });
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 10, 28, 7, 30, 5));
    await harness.behavior.runSchedule("tick");
    expect(await harness.behavior.callRpc("latest", null)).toMatchObject({ briefing: null });
    await harness.behavior.setSettings({ times: "12:15" });
    vi.setSystemTime(new Date(2026, 10, 28, 12, 15, 5));
    await harness.behavior.runSchedule("tick");
    expect(await harness.behavior.callRpc("latest", null)).toMatchObject({ briefing: { kind: "scheduled", title: "Briefing" } });
  });

  it("refuses times it cannot read", async () => {
    const { harness } = await boot();
    await expect(harness.behavior.setSettings({ times: "7.30" })).rejects.toThrow();
  });

  it("prints the briefing, the card and the schedule from the CLI", async () => {
    const { harness } = await boot();
    const show = await harness.behavior.runCli(["show"]);
    expect(show.exitCode).toBe(0);
    expect(show.stdout).toContain("Threads: 1 thread waits for you");
    const json = await harness.behavior.runCli(["show", "--json"]);
    expect(briefingSchema.safeParse(JSON.parse(json.stdout ?? "")).success).toBe(true);
    const card = await harness.behavior.runCli(["card"]);
    expect(card.stdout).toMatch(/^```iris\n<Card title="Briefing"/);
    const live = await harness.behavior.runCli(["card", "--live"]);
    expect(live.stdout).toContain('load("plugin:briefing/latest")');
    expect((await harness.behavior.runCli(["schedule"])).stdout).toContain("Briefings at 07:30, 18:00 local time");
    expect((await harness.behavior.runCli(["bogus"])).exitCode).toBe(1);
  });

  it("keeps CLI output bounded", async () => {
    const { harness } = await boot();
    const out = await harness.behavior.runCli(["show", "--json"]);
    expect((out.stdout ?? "").length).toBeLessThan(64_000);
  });
});
