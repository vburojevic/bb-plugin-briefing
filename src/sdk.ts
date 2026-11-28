// The slice of bb.sdk the collectors read. Kept narrow so tests can hand
// collectors a plain object, and so a read never turns into a write.
import type { ZodType } from "zod";

export interface ThreadRow {
  id: string;
  title: string | null;
  titleFallback?: string | null;
  projectId: string;
  status: string;
  hasPendingInteraction?: boolean;
  queuedWork?: string;
  lastReadAt?: number | null;
  latestAttentionAt?: number;
  updatedAt?: number;
  environmentId?: string | null;
  archivedAt?: number | null;
  visibility?: string;
}

export interface SdkLike {
  threads: {
    list(args?: { archived?: boolean; includeHidden?: boolean; limit?: number }): Promise<ThreadRow[]>;
  };
  projects: {
    list(args?: { includePersonal?: boolean }): Promise<Array<{ id: string; name: string }>>;
  };
  plugins: {
    callRpc<T>(args: { pluginId: string; method: string; input?: unknown; outputSchema: ZodType<T>; signal?: AbortSignal }): Promise<T>;
  };
  system: {
    usageLimits(args?: { refresh?: boolean }): Promise<Record<string, unknown>>;
  };
}

export function threadTitle(thread: ThreadRow): string {
  return (thread.title ?? thread.titleFallback ?? "").trim() || "Untitled thread";
}
