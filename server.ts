// Briefing: a digest of what needs you across bb, written on a schedule
// (07:30 and 18:00 by default) and on demand. One snapshot feeds every
// surface: the Briefing page in the sidebar (RPC), Iris cards
// (plugin:briefing/latest), and the `bb briefing` command.
import { defineRpcContract, type BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { coreCollectors } from "./src/collectors";
import { adapterCollectors, ADAPTER_IDS } from "./src/adapters";
import { buildBriefing, collectSections, type Collector } from "./src/digest";
import { briefingSchema, type Briefing, type BriefingKind } from "./src/model";
import { DEFAULT_TIMES, dueSlot, formatSlot, nextSlot, parseTimes, titleFor, type SlotTime } from "./src/schedule";
import { renderCard, fenced, LIVE_CARD } from "./src/card";
import { formatText } from "./src/text";
import type { SdkLike } from "./src/sdk";

export const rpcContract = defineRpcContract({
  latest: {
    input: z.null(),
    output: z.object({ briefing: briefingSchema.nullable(), generating: z.boolean() }),
  },
  refresh: {
    input: z.null(),
    output: z.object({ briefing: briefingSchema }),
  },
});

export const UPDATED_CHANNEL = "briefing-updated";
const LATEST_KEY = "latest";
const SLOT_KEY = "lastSlot";

const timesSchema = z
  .string()
  .max(200)
  .refine((value) => typeof parseTimes(value) !== "string", {
    message: "Use 24-hour times separated by commas, such as 07:30, 18:00.",
  });

export default async function plugin(bb: BbPluginApi) {
  const settings = bb.settings.define({
    times: {
      type: "string",
      label: "Briefing times",
      description: "24-hour local times, separated by commas. Leave empty to write briefings only on demand.",
      experimental_schema: timesSchema,
      default: DEFAULT_TIMES,
    },
    adapters: {
      type: "select",
      label: "Other plugins",
      description: "Add sections from Collective, Heatseeker, vstack, Argus and compatible plugins when they are installed.",
      options: ["auto", "off"],
      experimental_optionLabels: { auto: "Include when installed", off: "Core bb only" },
      default: "auto",
    },
    lookbackHours: {
      type: "number",
      label: "Look back (hours)",
      description: "How far back finished threads and hot spells count.",
      experimental_schema: z.number().int().min(1).max(168),
      default: 24,
    },
  });

  let inflight: Promise<Briefing> | null = null;

  async function slots(): Promise<SlotTime[]> {
    const parsed = parseTimes((await settings.get()).times);
    return typeof parsed === "string" ? [] : parsed;
  }

  async function runningPlugins(): Promise<Set<string>> {
    const { plugins } = await bb.sdk.plugins.list();
    return new Set(plugins.filter((p) => p.status === "running" || p.status === "degraded").map((p) => p.id));
  }

  async function collectorsFor(): Promise<Collector[]> {
    const current = await settings.get();
    const sdk = bb.sdk as unknown as SdkLike;
    const options = { lookbackHours: current.lookbackHours };
    const core = coreCollectors(sdk, options);
    return current.adapters === "off" ? core : [...core, ...adapterCollectors(sdk, options)];
  }

  async function generate(kind: BriefingKind): Promise<Briefing> {
    const now = Date.now();
    const running = await runningPlugins().catch(() => new Set<string>());
    const { sections, failures } = await collectSections(await collectorsFor(), { now, running });
    for (const failure of failures) bb.log.warn(`could not read ${failure.id}: ${failure.message}`);
    const next = nextSlot(new Date(now), await slots());
    const briefing = buildBriefing({ sections, kind, title: titleFor(kind), now, nextAt: next?.getTime() ?? null });
    await bb.storage.kv.set(LATEST_KEY, briefing);
    bb.realtime.publish(UPDATED_CHANNEL, { generatedAt: briefing.generatedAt });
    bb.log.info(`wrote the ${kind} briefing: ${briefing.needsYou} need you`);
    return briefing;
  }

  /** One generation at a time; a second caller shares the one in flight. */
  function generateOnce(kind: BriefingKind): Promise<Briefing> {
    inflight ??= generate(kind).finally(() => {
      inflight = null;
    });
    return inflight;
  }

  async function readLatest(): Promise<Briefing | null> {
    const stored = await bb.storage.kv.get<unknown>(LATEST_KEY);
    const parsed = briefingSchema.safeParse(stored);
    return parsed.success ? parsed.data : null;
  }

  async function latestOrNew(): Promise<Briefing> {
    return (await readLatest()) ?? (await generateOnce("manual"));
  }

  // A minute tick decides whether a slot is due, so changing the times in
  // settings takes effect without a reload.
  bb.background.schedule("tick", "* * * * *", async () => {
    const lastKey = (await bb.storage.kv.get<string>(SLOT_KEY)) ?? null;
    const slot = dueSlot(new Date(), await slots(), lastKey);
    if (slot === null) return;
    await bb.storage.kv.set(SLOT_KEY, slot.key);
    // A manual refresh in flight is not this slot's briefing: let it finish, then write ours.
    if (inflight !== null) await inflight.catch(() => {});
    await generateOnce(slot.kind);
  });

  bb.rpc.register(rpcContract, {
    latest: async () => ({ briefing: await readLatest(), generating: inflight !== null }),
    refresh: async () => ({ briefing: await generateOnce("manual") }),
  });

  // Iris reads this with load("plugin:briefing/latest"). Everything under
  // /iris/ is readable by any card, so the snapshot holds only display text.
  bb.http.route(
    "GET",
    "/iris/latest",
    async () =>
      new Response(JSON.stringify(await latestOrNew()), {
        status: 200,
        headers: { "content-type": "application/json", "cache-control": "no-store" },
      }),
    { auth: "local" },
  );

  const usage = [
    "Usage:",
    "  bb briefing [show] [--json]   The latest briefing (writes one if there is none)",
    "  bb briefing refresh [--json]  Write a new briefing now",
    "  bb briefing card [--live]     The briefing as an Iris block to paste into a reply",
    "  bb briefing schedule          When briefings are written",
  ].join("\n");

  bb.cli.register({
    name: "briefing",
    summary: "Read the Briefing digest of what needs you across bb",
    commands: [
      { name: "show", summary: "Print the latest briefing", usage: "bb briefing show [--json]" },
      { name: "refresh", summary: "Write a new briefing now", usage: "bb briefing refresh [--json]" },
      { name: "card", summary: "Print the briefing as an Iris card", usage: "bb briefing card [--live]" },
      { name: "schedule", summary: "Show the briefing times", usage: "bb briefing schedule" },
    ],
    async run(argv) {
      const json = argv.includes("--json");
      const live = argv.includes("--live");
      const [command = "show", ...rest] = argv.filter((arg) => !arg.startsWith("--"));
      if (rest.length > 0) return { exitCode: 1, stderr: usage };
      switch (command) {
        case "help":
          return { exitCode: 0, stdout: usage };
        case "show":
        case "refresh": {
          const briefing = command === "refresh" ? await generateOnce("manual") : await latestOrNew();
          return { exitCode: 0, stdout: json ? JSON.stringify(briefing) : formatText(briefing) };
        }
        case "card":
          return { exitCode: 0, stdout: fenced(live ? LIVE_CARD : renderCard(await latestOrNew())) };
        case "schedule": {
          const times = await slots();
          const next = nextSlot(new Date(), times);
          const stdout =
            times.length === 0
              ? "No briefing times are set; briefings are written on demand."
              : `Briefings at ${times.map(formatSlot).join(", ")} local time. Next: ${next?.toLocaleString("en-US", { weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false })}.`;
          return { exitCode: 0, stdout };
        }
      }
      return { exitCode: 1, stderr: usage };
    },
  });

  bb.log.info(`loaded; adapters ${ADAPTER_IDS.join(", ")}`);
}
