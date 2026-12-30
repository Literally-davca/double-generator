import type { DobbleProject } from "../src/types/dobble.ts";

export type McpAccessMode = "read-write" | "read-only";

export interface BrowserChannel {
  kind: "ws" | "sse";
  send: (msg: ServerToBrowserMessage) => void;
  isOpen: () => boolean;
  close: () => void;
}

export interface ActivityEntry {
  id: string;
  timestamp: number;
  tool: string;
  summary: string;
  ok: boolean;
}

export interface ExposedProject {
  projectId: string;
  pin: string;
  accessMode: McpAccessMode;
  project: DobbleProject;
  revision: number;
  browserChannel: BrowserChannel | null;
  connectedAt: number;
  disconnectedAt: number | null;
  lastActivityAt: number;
  activityLog: ActivityEntry[];
  unlockedBySessions: Set<string>;
}

export interface TempDownload {
  token: string;
  filename: string;
  mimeType: string;
  bytes: Buffer;
  createdAt: number;
  expiresAt: number;
}

/** Messages sent Browser -> Server over /ws/bridge */
export type BrowserToServerMessage =
  | {
      type: "register";
      projectId?: string;
      project: DobbleProject;
      clientRevision: number;
      accessMode?: McpAccessMode;
    }
  | {
      type: "snapshot_update";
      projectId: string;
      project: DobbleProject;
      clientRevision: number;
    }
  | {
      type: "set_access_mode";
      projectId: string;
      accessMode: McpAccessMode;
    }
  | {
      type: "regenerate_pin";
      projectId: string;
    }
  | {
      type: "unpublish";
      projectId: string;
    }
  | {
      type: "rpc_response";
      requestId: string;
      ok: boolean;
      result?: unknown;
      error?: string;
      updatedProject?: DobbleProject;
    }
  | {
      type: "ping";
    };

/** Messages sent Server -> Browser over /ws/bridge */
export type ServerToBrowserMessage =
  | {
      type: "registered";
      projectId: string;
      pin: string;
      accessMode: McpAccessMode;
      revision: number;
      connectedAgents: number;
      activityLog: ActivityEntry[];
      /** Present if the server had newer AI edits while the browser tab was closed */
      syncProject?: DobbleProject;
    }
  | {
      type: "state_updated";
      projectId: string;
      pin: string;
      accessMode: McpAccessMode;
      connectedAgents: number;
      activityLog: ActivityEntry[];
    }
  | {
      type: "rpc_request";
      requestId: string;
      action: string;
      params: Record<string, unknown>;
    }
  | {
      type: "activity";
      entry: ActivityEntry;
      connectedAgents: number;
    }
  | {
      type: "unpublished";
      projectId: string;
    }
  | {
      type: "pong";
    };
