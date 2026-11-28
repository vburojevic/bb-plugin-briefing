import { describe, expect, it } from "vitest";
import { renderCard, LIVE_CARD, topRows, fenced } from "./card";
import { adapterCollectors } from "./adapters";
import { coreCollectors } from "./collectors";
import { buildBriefing, collectSections } from "./digest";
import { ALL_RUNNING, NOW, fakeSdk } from "../test/fixtures";

async function sample(running: ReadonlySet<string> = ALL_RUNNING) {
  const sdk = fakeSdk();
  const opts = { lookbackHours: 24 };
  const { sections } = await collectSections([...coreCollectors(sdk, opts), ...adapterCollectors(sdk, opts)], { now: NOW, running });
  return buildBriefing({ sections, kind: "morning", title: "Morning briefing", now: NOW, nextAt: NOW + 10 * 3_600_000 });
}

describe("renderCard", () => {
  it("draws a card with metrics, what needs you and the plugin lines", async () => {
    const card = renderCard(await sample());
    expect(card.startsWith('<Card title="Morning briefing"')).toBe(true);
    expect(card).toContain('icon="sunrise" tone="bad"');
    expect(card).toContain('<Metric label="Threads need you" value={2}');
    expect(card).toContain('<Metric label="Lowest left" value={"7%"}');
    expect(card).toContain('<Divider label="Needs you" />');
    expect(card).toContain('onClick: () => openUrl("https://github.com/example/web/pull/41")');
    expect(card).toContain('title: "Argus"');
    expect(card.trim().endsWith("</Card>")).toBe(true);
  });
  it("leaves out plugins that are not installed", async () => {
    const card = renderCard(await sample(new Set(["bb--github-pr-status", "automations"])));
    expect(card).not.toContain("Admiral");
    expect(card).not.toContain('<Divider label="Plugins" />');
  });
  it("writes untrusted text as data, never as markup", async () => {
    const b = await sample();
    b.sections[0]!.items[0]!.title = 'Fix "quotes" </Card><Card> {x}';
    b.headline = "Use <b>{x}</b> *now*";
    const card = renderCard(b);
    expect(card).toContain('title: "Fix \\"quotes\\" </Card><Card> {x}"');
    expect(card).toContain("<Text>Use  b  x  /b  \\*now\\*</Text>");
    expect(card.match(/<Card /g)).toHaveLength(1);
  });
  it("caps the rows that need you at six", async () => {
    expect(topRows(await sample()).length).toBeLessThanOrEqual(6);
  });
  it("fences for chat", () => {
    expect(fenced("<Card />")).toBe("```iris\n<Card />\n```");
  });
  it("keeps the live card's brackets balanced", () => {
    for (const [open, close] of [["(", ")"], ["{", "}"], ["[", "]"]] as const) {
      expect(LIVE_CARD.split(open).length, open).toBe(LIVE_CARD.split(close).length);
    }
  });
  it("ships a live card that reads the feed", () => {
    expect(LIVE_CARD).toContain('load("plugin:briefing/latest")');
    expect(LIVE_CARD).toContain('state="live"');
  });
});
