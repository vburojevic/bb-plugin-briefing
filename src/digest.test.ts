import { describe, expect, it } from "vitest";
import { headlineFor } from "./digest";
import type { Section } from "./model";

const section = (over: Partial<Section>): Section => ({
  id: "x", label: "X", icon: "circle", kind: "core", state: "ok", tone: "warn", headline: "h", count: 1,
  value: 1, valueLabel: "X", needsYou: true, ask: "1 thing", items: [], ...over,
});

describe("headlineFor", () => {
  it("lists up to three asks, then counts the rest", () => {
    const asks = ["2 failed threads", "1 PR to act on", "1 account almost out", "2 Admiral holds"].map((ask, i) => section({ id: String(i), ask }));
    expect(headlineFor(asks)).toBe("2 failed threads, 1 PR to act on and 1 account almost out, plus 1 more area.");
    expect(headlineFor(asks.slice(0, 1))).toBe("2 failed threads.");
  });
  it("is calm when nothing needs the person", () => {
    expect(headlineFor([section({ needsYou: false, state: "quiet" })])).toBe("Nothing needs you right now.");
  });
});
