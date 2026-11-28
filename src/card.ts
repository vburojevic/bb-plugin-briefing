// The briefing as an Iris card. Two forms share one layout:
// - renderCard(briefing): a fixed card with the snapshot's values written in,
//   what `bb briefing card` prints and agents paste into a reply.
// - LIVE_CARD: a card that reads plugin:briefing/latest and stays current.
import type { Briefing, BriefItem, Section } from "./model";

const js = (value: unknown) => JSON.stringify(value);

/** The sections that get a Metric in the top row, in this order. */
const METRIC_IDS = ["attention", "prs", "pool", "automations"] as const;
const MAX_ROWS = 6;

function cardTone(briefing: Briefing): "good" | "warn" | "bad" | "neutral" {
  if (briefing.sections.some((s) => s.needsYou && s.tone === "bad")) return "bad";
  if (briefing.needsYou > 0) return "warn";
  if (briefing.sections.every((s) => s.state === "absent" || s.state === "unavailable")) return "neutral";
  return "good";
}

function cardIcon(briefing: Briefing): string {
  if (briefing.kind === "morning") return "sunrise";
  if (briefing.kind === "evening") return "sunset";
  return "newspaper";
}

function stamp(epochMs: number): string {
  const date = new Date(epochMs);
  const day = date.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
  const time = date.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false });
  return `${day}, ${time}`;
}

function metricValue(section: Section): string | number {
  if (section.state === "unavailable") return "n/a";
  return section.value ?? "none";
}

interface Row {
  title: string;
  detail?: string;
  icon: string;
  tone?: string;
  url?: string;
}

/** The rows worth a line: items from sections that need the person first. */
export function topRows(briefing: Briefing): Row[] {
  const ordered = [...briefing.sections].sort((a, b) => Number(b.needsYou) - Number(a.needsYou));
  const rows: Row[] = [];
  for (const section of ordered) {
    if (section.state !== "ok" || !section.needsYou) continue;
    // Only rows that ask for something; "finished, unread" has no tone.
    for (const item of section.items.filter((i) => i.tone !== undefined && i.tone !== "neutral")) {
      rows.push(rowFor(section, item));
      if (rows.length >= MAX_ROWS) return rows;
    }
  }
  return rows;
}

function rowFor(section: Section, item: BriefItem): Row {
  const row: Row = { title: item.title, icon: section.icon };
  const detail = [section.label, item.detail].filter(Boolean).join(" · ");
  if (detail !== "") row.detail = detail;
  if (item.tone !== undefined) row.tone = item.tone;
  if (item.url !== undefined && /^https:\/\//.test(item.url)) row.url = item.url;
  return row;
}

/** One line per installed optional plugin that had something to read. */
function adapterRows(briefing: Briefing): Row[] {
  return briefing.sections
    .filter((s) => s.kind === "adapter" && s.state !== "absent")
    .map((s) => {
      const row: Row = { title: s.label, detail: s.state === "unavailable" ? "Could not read this time" : s.headline, icon: s.icon };
      if (s.state === "ok" && s.tone !== "neutral") row.tone = s.tone;
      return row;
    });
}

function listMarkup(rows: Row[]): string {
  const items = rows.map((row) => {
    const { url, ...rest } = row;
    const fields = Object.entries(rest).map(([key, value]) => `${key}: ${js(value)}`);
    if (url !== undefined) fields.push(`onClick: () => openUrl(${js(url)})`);
    return `  { ${fields.join(", ")} }`;
  });
  return `<List items={[\n${items.join(",\n")}\n]} />`;
}

export function renderCard(briefing: Briefing): string {
  const metrics = METRIC_IDS.map((id) => briefing.sections.find((s) => s.id === id)).filter(
    (s): s is Section => s !== undefined && s.state !== "absent",
  );
  const subtitle = `${stamp(briefing.generatedAt)} · ${briefing.needsYou === 0 ? "nothing needs you" : `${briefing.needsYou} need you`}`;
  const lines: string[] = [];
  lines.push(
    `<Card title=${js(briefing.title)} subtitle=${js(subtitle)} icon=${js(cardIcon(briefing))} tone=${js(cardTone(briefing))} source="bb briefing">`,
  );
  lines.push(`<Text>${escapeText(briefing.headline)}</Text>`);
  if (metrics.length > 0) {
    lines.push("<Row>");
    for (const section of metrics) {
      const tone = section.state === "ok" && section.tone !== "neutral" ? ` tone=${js(section.tone)}` : "";
      lines.push(
        `  <Metric label=${js(section.valueLabel)} value={${js(metricValue(section))}} note=${js(section.state === "unavailable" ? "Could not read" : section.headline)}${tone} />`,
      );
    }
    lines.push("</Row>");
  }
  const rows = topRows(briefing);
  if (rows.length > 0) {
    lines.push('<Divider label="Needs you" />');
    lines.push(listMarkup(rows));
  }
  const adapters = adapterRows(briefing);
  if (adapters.length > 0) {
    lines.push('<Divider label="Plugins" />');
    lines.push(listMarkup(adapters));
  }
  lines.push("</Card>");
  return lines.join("\n");
}

/** Text between tags is Markdown; keep it to plain words. */
function escapeText(text: string): string {
  return text.replace(/[<>{}]/g, " ").replace(/([*_`[\]#\\])/g, "\\$1");
}

export function fenced(markup: string): string {
  return "```iris\n" + markup + "\n```";
}

/**
 * The live card. It reads the feed every 10 seconds while on screen and
 * draws the same layout as renderCard from whatever the snapshot holds.
 */
export const LIVE_CARD = `<let b={load("plugin:briefing/latest")} />
<let core={b.sections.filter((s) => s.kind == "core" && s.state != "absent")} />
<let waiting={b.sections.filter((s) => s.state == "ok" && s.needsYou).flatMap((s) => s.items.filter((i) => i.tone && i.tone != "neutral").map((i) => ({ title: i.title, detail: i.detail ? s.label + " · " + i.detail : s.label, icon: s.icon, tone: i.tone })))} />
<let plugins={b.sections.filter((s) => s.kind == "adapter" && s.state != "absent").map((s) => ({ title: s.label, detail: s.headline, icon: s.icon }))} />
<Card title={b.title} subtitle={\`\${fmt(b.generatedAt, "date")} · \${b.needsYou == 0 ? "nothing needs you" : b.needsYou + " need you"}\`} icon="newspaper" state="live" tone={b.needsYou > 0 ? "warn" : "good"} source="plugin:briefing/latest">
  <Text>{b.headline}</Text>
  <Row>
    {core.map((s) => <Metric label={s.valueLabel} value={s.state == "unavailable" ? "n/a" : (s.value ?? "none")} note={s.headline} />)}
  </Row>
  {waiting.length > 0 ? <List items={waiting.slice(0, 6)} /> : null}
  {plugins.length > 0 ? <List items={plugins} /> : null}
</Card>`;
