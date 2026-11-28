// The briefing as plain text for `bb briefing show`: bounded, one screen.
import type { Briefing } from "./model";

const MARK = { ok: "-", quiet: "-", absent: " ", unavailable: "?" } as const;

export function formatText(briefing: Briefing): string {
  const when = new Date(briefing.generatedAt).toLocaleString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  const lines = [`${briefing.title}, ${when}`, briefing.headline, ""];
  for (const section of briefing.sections) {
    if (section.state === "absent") continue;
    lines.push(`${MARK[section.state]} ${section.label}: ${section.headline}`);
    if (section.state !== "ok") continue;
    for (const item of section.items) {
      lines.push(`    ${item.title}${item.detail ? ` (${item.detail})` : ""}${item.threadId ? ` [${item.threadId}]` : ""}`);
    }
  }
  const absent = briefing.sections.filter((s) => s.state === "absent" && s.headline === "Not installed").map((s) => s.label);
  if (absent.length > 0) lines.push("", `Not installed: ${absent.join(", ")}`);
  if (briefing.nextAt !== null) {
    lines.push(
      "",
      `Next briefing: ${new Date(briefing.nextAt).toLocaleString("en-US", { weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false })}`,
    );
  }
  return lines.join("\n");
}
