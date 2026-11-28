// The Briefing page in bb's sidebar: the latest snapshot, drawn with bb's
// own tokens. Sections that need you come first as full cards; quiet ones
// share one compact card; plugins that are not installed are left out.
import { useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";
import {
  UrlLink,
  definePluginApp,
  useBbNavigate,
  useRealtime,
  useRpc,
  type ExperimentalBadge,
} from "@get-bb/plugin-sdk/app";
import type { rpcContract } from "./server";
import type { Briefing, BriefItem, Section, Tone } from "./src/model";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";

const UPDATED_CHANNEL = "briefing-updated";

/**
 * Section icons are Lucide names, which Iris draws directly. The page draws
 * the same shapes from the plugin's own icon set (package.json
 * bb.branding.experimental_icons), referenced as "briefing/<name>".
 */
export function hostIcon(name: string): string {
  return `briefing/${name}`;
}

const TONE_TEXT: Record<Tone, string> = {
  bad: "text-[color:var(--destructive-text)]",
  warn: "text-[color:var(--warning-text)]",
  good: "text-foreground",
  info: "text-foreground",
  neutral: "text-foreground",
};
const TONE_DOT: Record<Tone, string> = {
  bad: "bg-destructive",
  warn: "bg-[var(--attention)]",
  good: "bg-[var(--success)]",
  info: "bg-muted-foreground/60",
  neutral: "bg-muted-foreground/40",
};

function useBriefing() {
  const rpc = useRpc<typeof rpcContract>();
  const [briefing, setBriefing] = useState<Briefing | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    rpc.call("latest").then(
      (result) => {
        setBriefing(result.briefing);
        setBusy(result.generating);
        setError(null);
      },
      (cause: unknown) => setError(cause instanceof Error ? cause.message : String(cause)),
    );
  }, [rpc]);
  useEffect(load, [load]);
  useRealtime(UPDATED_CHANNEL, load);
  const refresh = useCallback(() => {
    setBusy(true);
    rpc.call("refresh").then(
      (result) => {
        setBriefing(result.briefing);
        setError(null);
        setBusy(false);
      },
      (cause: unknown) => {
        setError(cause instanceof Error ? cause.message : String(cause));
        setBusy(false);
      },
    );
  }, [rpc]);
  return { briefing, busy, error, refresh };
}

function time(epochMs: number): string {
  return new Date(epochMs).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
}

function when(epochMs: number, now = Date.now()): string {
  const date = new Date(epochMs);
  const today = new Date(now);
  const sameDay = date.toDateString() === today.toDateString();
  return sameDay ? `Today, ${time(epochMs)}` : `${date.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}, ${time(epochMs)}`;
}

function ago(epochMs: number, now = Date.now()): string {
  const minutes = Math.round((now - epochMs) / 60_000);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours}h`;
  return `${Math.round(hours / 24)}d`;
}

function Dot({ tone }: { tone: Tone }) {
  return <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", TONE_DOT[tone])} />;
}

function ItemRow({ item }: { item: BriefItem }) {
  const navigate = useBbNavigate();
  const body = (
    <>
      <Dot tone={item.tone ?? "neutral"} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm text-foreground">{item.title}</span>
        {item.detail ? <span className="block truncate text-xs text-muted-foreground">{item.detail}</span> : null}
      </span>
      {item.at ? <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{ago(item.at)}</span> : null}
    </>
  );
  const row = "flex min-h-11 w-full items-center gap-3 px-3 py-2 text-left md:min-h-0";
  if (item.url && /^https:\/\//.test(item.url)) {
    return (
      <li>
        <UrlLink href={item.url} className={cn(row, "hover:bg-state-hover")}>
          {body}
        </UrlLink>
      </li>
    );
  }
  if (item.threadId) {
    const threadId = item.threadId;
    return (
      <li>
        <button type="button" className={cn(row, "cursor-pointer hover:bg-state-hover")} onClick={() => navigate.toThread(threadId)}>
          {body}
        </button>
      </li>
    );
  }
  return <li className={row}>{body}</li>;
}

function SectionCard({ section }: { section: Section }) {
  return (
    <section aria-label={section.label} className="overflow-hidden rounded-lg border border-border bg-card">
      <div className="flex items-start gap-2.5 px-3 py-2.5">
        <Icon name={hostIcon(section.icon)} fallback="briefing/circle" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-medium text-foreground">{section.label}</h3>
          <p className={cn("text-xs", section.needsYou ? TONE_TEXT[section.tone] : "text-muted-foreground")}>{section.headline}</p>
        </div>
      </div>
      {section.items.length > 0 ? (
        <ul className="divide-y divide-border border-t border-border">
          {section.items.map((item, index) => (
            <ItemRow key={`${item.threadId ?? item.url ?? item.title}-${index}`} item={item} />
          ))}
        </ul>
      ) : null}
    </section>
  );
}

function QuietCard({ sections }: { sections: Section[] }) {
  return (
    <section aria-label="Everything else" className="overflow-hidden rounded-lg border border-border bg-card">
      <ul className="divide-y divide-border">
        {sections.map((section) => (
          <li key={section.id} className="flex min-h-11 items-center gap-2.5 px-3 py-2 md:min-h-0">
            <Icon name={hostIcon(section.icon)} fallback="briefing/circle" className="size-4 shrink-0 text-muted-foreground" />
            <span className="shrink-0 text-sm text-foreground">{section.label}</span>
            <span className="line-clamp-2 min-w-0 flex-1 text-right text-xs text-muted-foreground md:line-clamp-1">{section.headline}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Tiles({ sections }: { sections: Section[] }) {
  const core = sections.filter((s) => s.kind === "core" && s.state !== "absent");
  if (core.length === 0) return null;
  return (
    <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
      {core.map((s) => (
        <div key={s.id} className="rounded-lg border border-border bg-card px-3 py-2.5">
          <div className="truncate text-xs text-muted-foreground">{s.valueLabel}</div>
          <div className={cn("mt-0.5 text-xl font-semibold tabular-nums", s.state === "ok" ? TONE_TEXT[s.tone] : "text-foreground")}>
            {s.state === "unavailable" ? "n/a" : (s.value ?? "0")}
          </div>
        </div>
      ))}
    </div>
  );
}

function Frame({ children }: { children: ReactNode }) {
  return (
    <div className="h-full min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto box-border flex w-full max-w-3xl flex-col gap-3 p-4 md:p-5">{children}</div>
    </div>
  );
}

function Notice({ children }: { children: ReactNode }) {
  return (
    <div role="status" className="rounded-lg border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
      {children}
    </div>
  );
}

export function BriefingView({
  briefing,
  busy,
  error,
  onRefresh,
}: {
  briefing: Briefing | null | undefined;
  busy: boolean;
  error: string | null;
  onRefresh: () => void;
}) {
  if (briefing === undefined) {
    return (
      <Frame>
        {error ? <p role="alert" className="text-sm text-[color:var(--destructive-text)]">{error}</p> : <Notice>Loading the briefing…</Notice>}
      </Frame>
    );
  }
  if (briefing === null) {
    return (
      <Frame>
        <Notice>
          <p>No briefing yet. The first one is written at the next briefing time.</p>
          <Button className="mt-3" size="sm" variant="outline" disabled={busy} onClick={onRefresh}>
            Write one now
          </Button>
        </Notice>
      </Frame>
    );
  }
  const shown = briefing.sections.filter((s) => s.state !== "absent");
  const loud = shown.filter((s) => s.state === "ok" && (s.needsYou || s.items.length > 0));
  const quiet = shown.filter((s) => !loud.includes(s));
  return (
    <Frame>
      <header className="flex flex-col gap-1">
        <p className="text-xs text-muted-foreground">
          {briefing.title} · {when(briefing.generatedAt)}
        </p>
        <h2 className="text-base font-medium leading-snug text-foreground">{briefing.headline}</h2>
      </header>
      {error ? <p role="alert" className="text-sm text-[color:var(--destructive-text)]">{error}</p> : null}
      <Tiles sections={shown} />
      {loud.map((section) => (
        <SectionCard key={section.id} section={section} />
      ))}
      {quiet.length > 0 ? <QuietCard sections={quiet} /> : null}
      {briefing.nextAt !== null ? (
        <p className="px-1 text-xs text-muted-foreground">Next briefing {when(briefing.nextAt)}.</p>
      ) : null}
    </Frame>
  );
}

function BriefingPage() {
  const { briefing, busy, error, refresh } = useBriefing();
  return <BriefingView briefing={briefing} busy={busy} error={error} onRefresh={refresh} />;
}

function HeaderActions() {
  const { busy, refresh } = useBriefing();
  return (
    <Button variant="ghost" size="sm" disabled={busy} onClick={refresh} aria-label="Refresh the briefing">
      <Icon name={busy ? "briefing/loader-circle" : "briefing/refresh-cw"} className={cn("size-4", busy && "animate-spin")} />
      <span className="hidden sm:inline">Refresh</span>
    </Button>
  );
}

export function badgeFor(briefing: Briefing | null | undefined): ExperimentalBadge | null {
  if (!briefing || briefing.needsYou === 0) return null;
  const bad = briefing.sections.some((s) => s.needsYou && s.tone === "bad");
  return { count: briefing.needsYou, tone: bad ? "critical" : "warning", label: `${briefing.needsYou} need you` };
}

function useBriefingBadge(): ExperimentalBadge | null {
  return badgeFor(useBriefing().briefing);
}

export default definePluginApp((app) => {
  app.slots.navPanel({
    id: "briefing",
    title: "Briefing",
    icon: "briefing/newspaper",
    path: "briefing",
    component: BriefingPage,
    headerContent: HeaderActions,
    experimental_useBadge: useBriefingBadge,
  });
});
