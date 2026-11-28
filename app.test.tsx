import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { BriefingView, badgeFor, hostIcon } from "./app";
import { adapterCollectors } from "./src/adapters";
import { coreCollectors } from "./src/collectors";
import { buildBriefing, collectSections } from "./src/digest";
import { ALL_RUNNING, NOW, fakeSdk } from "./test/fixtures";
import { navigations } from "./test/plugin-sdk-app";

async function sample(running: ReadonlySet<string> = ALL_RUNNING) {
  const sdk = fakeSdk();
  const opts = { lookbackHours: 24 };
  const { sections } = await collectSections([...coreCollectors(sdk, opts), ...adapterCollectors(sdk, opts)], { now: NOW, running });
  return buildBriefing({ sections, kind: "morning", title: "Morning briefing", now: NOW, nextAt: NOW + 3_600_000 });
}

afterEach(cleanup);

describe("BriefingView", () => {
  it("shows the headline, the tiles and a card per section that needs you", async () => {
    render(<BriefingView briefing={await sample()} busy={false} error={null} onRefresh={() => {}} />);
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("1 thread waiting, 1 failed thread, 2 PRs to act on and 1 account almost out, plus 4 more areas.");
    expect(screen.getByText("Lowest left")).toBeTruthy();
    expect(screen.getByRole("region", { name: "Pull requests" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "Everything else" }).textContent).toContain("Readiness 78");
    const pr = screen.getByText("#41 Onboarding color tokens").closest("a");
    expect(pr?.getAttribute("href")).toBe("https://github.com/example/web/pull/41");
  });
  it("opens a thread from its row", async () => {
    render(<BriefingView briefing={await sample()} busy={false} error={null} onRefresh={() => {}} />);
    fireEvent.click(screen.getByText("Pick a color for the onboarding screen"));
    expect(navigations.at(-1)).toBe("thr_wait");
  });
  it("leaves out plugins that are not installed", async () => {
    render(<BriefingView briefing={await sample(new Set(["automations"]))} busy={false} error={null} onRefresh={() => {}} />);
    expect(screen.queryByText("Admiral")).toBeNull();
    expect(screen.queryByText("Argus")).toBeNull();
    expect(screen.getByRole("region", { name: "Everything else" }).textContent).toContain("Accounts");
    expect(screen.queryByText("Pull requests")).toBeNull();
  });
  it("offers to write the first briefing", () => {
    let asked = 0;
    render(<BriefingView briefing={null} busy={false} error={null} onRefresh={() => (asked += 1)} />);
    fireEvent.click(screen.getByRole("button", { name: "Write one now" }));
    expect(asked).toBe(1);
  });
  it("says when it is loading or failed", () => {
    const { rerender } = render(<BriefingView briefing={undefined} busy={false} error={null} onRefresh={() => {}} />);
    expect(screen.getByRole("status").textContent).toContain("Loading");
    rerender(<BriefingView briefing={undefined} busy={false} error="Server is busy" onRefresh={() => {}} />);
    expect(screen.getByRole("alert").textContent).toBe("Server is busy");
  });
});

describe("badge and icons", () => {
  it("counts what needs you, critical when something failed", async () => {
    expect(badgeFor(await sample())).toEqual({ count: 12, tone: "critical", label: "12 need you" });
    expect(badgeFor(null)).toBeNull();
  });
  it("draws section icons from the plugin's own set", () => {
    expect(hostIcon("git-pull-request")).toBe("briefing/git-pull-request");
  });
});
