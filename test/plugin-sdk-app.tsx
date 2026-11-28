// A stand-in for @get-bb/plugin-sdk/app in jsdom tests. The real module
// forwards to bb's runtime, which tests do not have.
import type { ComponentProps, ReactNode } from "react";

export const navigations: string[] = [];
export function useBbNavigate() {
  return { toThread: (id: string) => navigations.push(id), toProject: () => {}, toPluginPanel: () => {} };
}
export function useRpc() {
  return { call: async () => ({ briefing: null, generating: false }) };
}
export function useRealtime() {}
export function definePluginApp<T>(setup: T) {
  return setup;
}
export function UrlLink({ href, children, ...rest }: { href: string; children?: ReactNode } & Omit<ComponentProps<"a">, "href">) {
  return (
    <a href={href} {...rest}>
      {children}
    </a>
  );
}
export function experimental_Icon({ name, className }: { name: string; className?: string }) {
  return <span data-icon={name} className={className} />;
}
export type ExperimentalBadge = { count?: number; text?: string; tone?: "neutral" | "warning" | "critical"; label: string };
export type ExperimentalIconProps = { name: string; fallback?: string; className?: string };
