import { describe, expect, it } from "vitest";
import { dueSlot, latestSlot, nextSlot, parseTimes, kindFor, titleFor } from "./schedule";

const slots = parseTimes("07:30, 18:00");
if (typeof slots === "string") throw new Error(slots);
const local = (d: number, h: number, m = 0) => new Date(2026, 10, d, h, m);

describe("parseTimes", () => {
  it("sorts, dedupes and accepts single-digit hours", () => {
    expect(parseTimes("18:00 7:30, 07:30")).toEqual([{ hour: 7, minute: 30 }, { hour: 18, minute: 0 }]);
  });
  it("treats an empty string as no schedule", () => {
    expect(parseTimes("  ")).toEqual([]);
  });
  it("says what is wrong", () => {
    expect(parseTimes("7.30")).toMatch(/not a 24-hour time/);
    expect(parseTimes("24:00")).toMatch(/not a 24-hour time/);
    expect(parseTimes("1:00 2:00 3:00 4:00 5:00 6:00 7:00")).toMatch(/at most 6/);
  });
});

describe("slots", () => {
  it("finds the latest slot today, else yesterday's last", () => {
    expect(latestSlot(local(28, 9), slots)?.key).toBe("2026-11-28 07:30");
    expect(latestSlot(local(28, 19), slots)?.key).toBe("2026-11-28 18:00");
    expect(latestSlot(local(28, 6), slots)?.key).toBe("2026-11-27 18:00");
  });
  it("names the next slot, rolling to tomorrow", () => {
    expect(nextSlot(local(28, 9), slots)).toEqual(local(28, 18));
    expect(nextSlot(local(28, 18), slots)).toEqual(local(29, 7, 30));
  });
  it("fires a slot once", () => {
    const now = local(28, 7, 31);
    const slot = dueSlot(now, slots, "2026-11-27 18:00");
    expect(slot?.key).toBe("2026-11-28 07:30");
    expect(slot?.kind).toBe("morning");
    expect(dueSlot(now, slots, slot!.key)).toBeNull();
  });
  it("catches up on a slot missed while bb was off", () => {
    expect(dueSlot(local(28, 11), slots, "2026-11-27 18:00")?.key).toBe("2026-11-28 07:30");
  });
  it("waits for the next slot on a first run long after the last one", () => {
    expect(dueSlot(local(28, 11), slots, null)).toBeNull();
    expect(dueSlot(local(28, 18, 5), slots, null)?.kind).toBe("evening");
  });
  it("does nothing without times", () => {
    expect(dueSlot(local(28, 11), [], null)).toBeNull();
    expect(nextSlot(local(28, 11), [])).toBeNull();
  });
  it("labels slots by time of day", () => {
    expect(kindFor({ hour: 13, minute: 0 })).toBe("scheduled");
    expect(titleFor("evening")).toBe("Evening briefing");
  });
});
