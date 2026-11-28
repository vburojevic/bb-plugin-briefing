import { readFileSync, existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { adapterCollectors } from "../src/adapters";
import { coreCollectors } from "../src/collectors";
import { fakeSdk } from "./fixtures";

const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));

describe("package", () => {
  it("ships an icon for every section and control", () => {
    const icons: Record<string, string> = pkg.bb.branding.experimental_icons;
    const used = [
      ...coreCollectors(fakeSdk(), { lookbackHours: 24 }),
      ...adapterCollectors(fakeSdk(), { lookbackHours: 24 }),
    ].map((c) => c.icon);
    for (const name of [...used, "newspaper", "refresh-cw", "loader-circle", "circle"]) {
      expect(icons[name], name).toBe(`./icons/${name}.svg`);
      expect(existsSync(new URL(`../icons/${name}.svg`, import.meta.url)), name).toBe(true);
    }
  });
  it("keeps icon files free of anything bb's validator refuses", () => {
    for (const path of Object.values(pkg.bb.branding.experimental_icons as Record<string, string>)) {
      const svg = readFileSync(new URL(`../${path.slice(2)}`, import.meta.url), "utf8");
      expect(svg).not.toMatch(/<(script|style|image|a|foreignObject)\b|\son[a-z]+=|href=/i);
    }
  });
});
