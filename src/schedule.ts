// When a scheduled briefing is due. The plugin ticks once a minute and asks
// dueSlot(); a slot fires once, and a slot missed while bb was not running
// fires on the next tick, until the following slot takes its place.
import type { BriefingKind } from "./model";

export interface SlotTime {
  hour: number;
  minute: number;
}

export const DEFAULT_TIMES = "07:30, 18:00";
const MAX_SLOTS = 6;

/**
 * Parse "07:30, 18:00" into sorted, distinct slot times. Returns an error
 * string for anything else so the settings form can say what is wrong.
 */
export function parseTimes(text: string): SlotTime[] | string {
  const parts = text
    .split(/[,\s]+/)
    .map((part) => part.trim())
    .filter((part) => part !== "");
  if (parts.length === 0) return [];
  if (parts.length > MAX_SLOTS) return `Use at most ${MAX_SLOTS} times.`;
  const seen = new Map<number, SlotTime>();
  for (const part of parts) {
    const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(part);
    if (match === null) return `"${part}" is not a 24-hour time such as 07:30.`;
    const slot = { hour: Number(match[1]), minute: Number(match[2]) };
    seen.set(slot.hour * 60 + slot.minute, slot);
  }
  return [...seen.entries()].sort((a, b) => a[0] - b[0]).map(([, slot]) => slot);
}

export function formatSlot(slot: SlotTime): string {
  return `${String(slot.hour).padStart(2, "0")}:${String(slot.minute).padStart(2, "0")}`;
}

function at(day: Date, slot: SlotTime): Date {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), slot.hour, slot.minute, 0, 0);
}

function dayKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export interface Slot {
  /** "2026-11-28 07:30", stable per local day and time. */
  key: string;
  time: Date;
  kind: BriefingKind;
}

export function kindFor(slot: SlotTime): BriefingKind {
  if (slot.hour >= 4 && slot.hour < 12) return "morning";
  if (slot.hour >= 16) return "evening";
  return "scheduled";
}

/** The latest slot at or before now (today, else yesterday's last). */
export function latestSlot(now: Date, slots: SlotTime[]): Slot | null {
  if (slots.length === 0) return null;
  const today = slots.map((slot) => ({ slot, time: at(now, slot) })).filter((s) => s.time <= now);
  const pick =
    today.at(-1) ??
    (() => {
      const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
      const last = slots[slots.length - 1]!;
      return { slot: last, time: at(yesterday, last) };
    })();
  return { key: `${dayKey(pick.time)} ${formatSlot(pick.slot)}`, time: pick.time, kind: kindFor(pick.slot) };
}

/** The first slot strictly after now. */
export function nextSlot(now: Date, slots: SlotTime[]): Date | null {
  if (slots.length === 0) return null;
  for (const slot of slots) {
    const time = at(now, slot);
    if (time > now) return time;
  }
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return at(tomorrow, slots[0]!);
}

/**
 * The slot to generate now, or null. A slot is due once: when its key
 * differs from the last one generated. A first run (no last key) waits for
 * the next slot rather than writing a briefing the moment the plugin loads,
 * unless the latest slot passed less than `firstRunGraceMs` ago.
 */
export function dueSlot(
  now: Date,
  slots: SlotTime[],
  lastKey: string | null,
  firstRunGraceMs = 30 * 60_000,
): Slot | null {
  const slot = latestSlot(now, slots);
  if (slot === null || slot.key === lastKey) return null;
  if (lastKey === null && now.getTime() - slot.time.getTime() > firstRunGraceMs) return null;
  return slot;
}

export function titleFor(kind: BriefingKind): string {
  if (kind === "morning") return "Morning briefing";
  if (kind === "evening") return "Evening briefing";
  return "Briefing";
}
