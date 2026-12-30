import crypto from "node:crypto";
import type { DobbleProject } from "../src/types/dobble.ts";
import type {
  ActivityEntry,
  BrowserChannel,
  ExposedProject,
  McpAccessMode,
  ServerToBrowserMessage,
  TempDownload,
} from "./types.ts";

const DOWNLOAD_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_ACTIVITY_LOG = 30;
const RPC_TIMEOUT_MS = 30_000;

interface PendingRpc {
  resolve: (value: { result: unknown; updatedProject?: DobbleProject }) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

export class ProjectRegistry {
  private projects = new Map<string, ExposedProject>();
  private pinToProjectId = new Map<string, string>();
  private sessionUnlocked = new Map<string, Set<string>>();
  private pendingRpcs = new Map<string, PendingRpc>();
  private downloads = new Map<string, TempDownload>();
  private pinAttempts = new Map<string, { count: number; resetAt: number }>();
  private cleanupTimer: NodeJS.Timeout;
  public readonly sessionTtlMs: number;

  constructor(sessionTtlMinutes = 15) {
    this.sessionTtlMs = Math.max(1, sessionTtlMinutes) * 60 * 1000;
    this.cleanupTimer = setInterval(() => this.sweepExpired(), 30_000);
    this.cleanupTimer.unref?.();
  }

  dispose() {
    clearInterval(this.cleanupTimer);
    for (const rpc of this.pendingRpcs.values()) {
      clearTimeout(rpc.timer);
      rpc.reject(new Error("Server shutting down"));
    }
    this.pendingRpcs.clear();
  }

  private generateUniquePin(): string {
    for (let attempt = 0; attempt < 50; attempt++) {
      const a = String(crypto.randomInt(100, 1000));
      const b = String(crypto.randomInt(100, 1000));
      const pin = `${a}-${b}`;
      if (!this.pinToProjectId.has(pin)) return pin;
    }
    return `${crypto.randomInt(1000, 9999)}-${crypto.randomInt(1000, 9999)}`;
  }

  private normalizePin(pin: string): string {
    const digits = pin.replace(/\D/g, "");
    if (digits.length === 6) return `${digits.slice(0, 3)}-${digits.slice(3)}`;
    return pin.trim();
  }

  private sendToBrowser(channel: BrowserChannel | null, msg: ServerToBrowserMessage) {
    if (!channel || !channel.isOpen()) return;
    try {
      channel.send(msg);
    } catch {
      // ignore closed transport
    }
  }

  /**
   * Registers a project (via HTTP POST or WebSocket) and optionally attaches a live channel.
   */
  registerProject(
    channel: BrowserChannel | null,
    params: {
      projectId?: string;
      project: DobbleProject;
      clientRevision: number;
      accessMode?: McpAccessMode;
    },
  ): {
    entry: ExposedProject;
    payload: Extract<ServerToBrowserMessage, { type: "registered" }>;
  } {
    const now = Date.now();
    const existing = params.projectId ? this.projects.get(params.projectId) : undefined;

    if (existing) {
      if (channel) {
        existing.browserChannel = channel;
        existing.disconnectedAt = null;
      }
      existing.lastActivityAt = now;
      if (params.accessMode) existing.accessMode = params.accessMode;

      let syncProject: DobbleProject | undefined;
      if (existing.revision > params.clientRevision) {
        syncProject = existing.project;
      } else {
        existing.project = params.project;
        existing.revision = Math.max(existing.revision, params.clientRevision);
      }

      const payload: Extract<ServerToBrowserMessage, { type: "registered" }> = {
        type: "registered",
        projectId: existing.projectId,
        pin: existing.pin,
        accessMode: existing.accessMode,
        revision: existing.revision,
        connectedAgents: existing.unlockedBySessions.size,
        activityLog: existing.activityLog,
        syncProject,
      };
      this.sendToBrowser(channel, payload);
      return { entry: existing, payload };
    }

    const projectId =
      params.projectId && /^[a-zA-Z0-9_-]{4,48}$/.test(params.projectId)
        ? params.projectId
        : `dobble-${crypto.randomBytes(4).toString("hex")}`;
    const pin = this.generateUniquePin();
    const entry: ExposedProject = {
      projectId,
      pin,
      accessMode: params.accessMode ?? "read-write",
      project: params.project,
      revision: Math.max(1, params.clientRevision || 1),
      browserChannel: channel,
      connectedAt: now,
      disconnectedAt: channel ? null : now,
      lastActivityAt: now,
      activityLog: [],
      unlockedBySessions: new Set(),
    };

    this.projects.set(projectId, entry);
    this.pinToProjectId.set(pin, projectId);

    const payload: Extract<ServerToBrowserMessage, { type: "registered" }> = {
      type: "registered",
      projectId: entry.projectId,
      pin: entry.pin,
      accessMode: entry.accessMode,
      revision: entry.revision,
      connectedAgents: 0,
      activityLog: [],
    };
    this.sendToBrowser(channel, payload);
    return { entry, payload };
  }

  /**
   * Attaches a live WebSocket or SSE channel to an already-registered project.
   */
  attachChannel(projectId: string, channel: BrowserChannel): ExposedProject | null {
    const entry = this.projects.get(projectId);
    if (!entry) return null;
    if (entry.browserChannel && entry.browserChannel !== channel) {
      entry.browserChannel.close();
    }
    entry.browserChannel = channel;
    entry.disconnectedAt = null;
    entry.lastActivityAt = Date.now();
    this.broadcastState(entry);
    return entry;
  }

  updateSnapshotFromBrowser(projectId: string, project: DobbleProject, clientRevision: number) {
    const entry = this.projects.get(projectId);
    if (!entry) return false;
    entry.project = project;
    entry.revision = Math.max(entry.revision + 1, clientRevision);
    entry.lastActivityAt = Date.now();
    return true;
  }

  setAccessMode(projectId: string, accessMode: McpAccessMode): ExposedProject | null {
    const entry = this.projects.get(projectId);
    if (!entry) return null;
    entry.accessMode = accessMode;
    this.broadcastState(entry);
    return entry;
  }

  regeneratePin(projectId: string): ExposedProject | null {
    const entry = this.projects.get(projectId);
    if (!entry) return null;

    this.pinToProjectId.delete(entry.pin);
    for (const sid of entry.unlockedBySessions) {
      this.sessionUnlocked.get(sid)?.delete(projectId);
    }
    entry.unlockedBySessions.clear();

    const nextPin = this.generateUniquePin();
    entry.pin = nextPin;
    this.pinToProjectId.set(nextPin, projectId);
    this.recordActivity(entry, "system", "PIN obnoven — předchozí AI relace odpojeny", true);
    this.broadcastState(entry);
    return entry;
  }

  unpublish(projectId: string): boolean {
    const entry = this.projects.get(projectId);
    if (!entry) return false;
    this.pinToProjectId.delete(entry.pin);
    for (const sid of entry.unlockedBySessions) {
      this.sessionUnlocked.get(sid)?.delete(projectId);
    }
    this.projects.delete(projectId);
    this.sendToBrowser(entry.browserChannel, { type: "unpublished", projectId });
    return true;
  }

  handleChannelDisconnect(channel: BrowserChannel) {
    const now = Date.now();
    for (const entry of this.projects.values()) {
      if (entry.browserChannel === channel) {
        entry.browserChannel = null;
        entry.disconnectedAt = now;
      }
    }
  }

  handleRpcResponse(msg: {
    requestId: string;
    ok: boolean;
    result?: unknown;
    error?: string;
    updatedProject?: DobbleProject;
  }) {
    const pending = this.pendingRpcs.get(msg.requestId);
    if (!pending) return;
    clearTimeout(pending.timer);
    this.pendingRpcs.delete(msg.requestId);

    if (msg.ok) {
      pending.resolve({ result: msg.result, updatedProject: msg.updatedProject });
    } else {
      pending.reject(new Error(msg.error || "Browser rejected MCP action"));
    }
  }

  connectSessionWithPin(mcpSessionId: string, rawPin: string): ExposedProject {
    const now = Date.now();
    const bucket = this.pinAttempts.get(mcpSessionId);
    if (bucket && bucket.resetAt > now && bucket.count >= 12) {
      throw new Error("Too many invalid PIN attempts. Please wait a minute and try again.");
    }

    const normalized = this.normalizePin(rawPin);
    const projectId = this.pinToProjectId.get(normalized);
    if (!projectId) {
      this.pinAttempts.set(mcpSessionId, {
        count: bucket && bucket.resetAt > now ? bucket.count + 1 : 1,
        resetAt: bucket && bucket.resetAt > now ? bucket.resetAt : now + 60_000,
      });
      throw new Error("Invalid or expired project PIN.");
    }

    const entry = this.projects.get(projectId);
    if (!entry) {
      throw new Error("Project is no longer exposed.");
    }

    let set = this.sessionUnlocked.get(mcpSessionId);
    if (!set) {
      set = new Set();
      this.sessionUnlocked.set(mcpSessionId, set);
    }
    set.add(projectId);
    entry.unlockedBySessions.add(mcpSessionId);
    entry.lastActivityAt = now;

    this.recordActivity(entry, "connect_project", "AI agent se připojil pomocí PINu", true);
    this.broadcastState(entry);
    return entry;
  }

  removeMcpSession(mcpSessionId: string) {
    const unlocked = this.sessionUnlocked.get(mcpSessionId);
    if (!unlocked) return;
    for (const pid of unlocked) {
      const entry = this.projects.get(pid);
      if (entry) {
        entry.unlockedBySessions.delete(mcpSessionId);
        this.broadcastState(entry);
      }
    }
    this.sessionUnlocked.delete(mcpSessionId);
  }

  listProjectsForSession(mcpSessionId: string): ExposedProject[] {
    const unlocked = this.sessionUnlocked.get(mcpSessionId);
    if (!unlocked) return [];
    const list: ExposedProject[] = [];
    for (const pid of unlocked) {
      const entry = this.projects.get(pid);
      if (entry) list.push(entry);
    }
    return list;
  }

  requireProject(
    mcpSessionId: string,
    projectId: string,
    requireWrite = false,
  ): ExposedProject {
    const unlocked = this.sessionUnlocked.get(mcpSessionId);
    if (!unlocked || !unlocked.has(projectId)) {
      throw new Error(
        `Project "${projectId}" is not unlocked in this session. Ask the user for the project PIN and call connect_project(pin) first.`,
      );
    }
    const entry = this.projects.get(projectId);
    if (!entry) {
      unlocked.delete(projectId);
      throw new Error(`Project "${projectId}" is no longer available on the server.`);
    }
    if (requireWrite && entry.accessMode === "read-only") {
      throw new Error(
        `Project "${entry.project.title}" is currently set to Read-Only in the editor. Ask the user to enable Read/Write mode.`,
      );
    }
    entry.lastActivityAt = Date.now();
    return entry;
  }

  callBrowserRpc(
    entry: ExposedProject,
    action: string,
    params: Record<string, unknown>,
  ): Promise<{ result: unknown; updatedProject?: DobbleProject }> {
    if (!entry.browserChannel || !entry.browserChannel.isOpen()) {
      return Promise.reject(new Error("BROWSER_OFFLINE"));
    }

    const requestId = `rpc-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingRpcs.delete(requestId);
        reject(new Error(`Browser timed out while handling "${action}"`));
      }, RPC_TIMEOUT_MS);

      this.pendingRpcs.set(requestId, { resolve, reject, timer });
      this.sendToBrowser(entry.browserChannel, {
        type: "rpc_request",
        requestId,
        action,
        params,
      });
    });
  }

  async mutateProject(
    entry: ExposedProject,
    toolName: string,
    summary: string,
    browserAction: string,
    browserParams: Record<string, unknown>,
    offlineMutator: (project: DobbleProject) => DobbleProject,
  ): Promise<{ online: boolean; revision: number; result?: unknown }> {
    if (entry.browserChannel && entry.browserChannel.isOpen()) {
      const { result, updatedProject } = await this.callBrowserRpc(
        entry,
        browserAction,
        browserParams,
      );
      if (updatedProject) {
        entry.project = updatedProject;
      } else {
        entry.project = offlineMutator(entry.project);
      }
      entry.revision += 1;
      entry.lastActivityAt = Date.now();
      this.recordActivity(entry, toolName, summary, true);
      return { online: true, revision: entry.revision, result };
    }

    entry.project = { ...offlineMutator(entry.project), updatedAt: Date.now() };
    entry.revision += 1;
    entry.lastActivityAt = Date.now();
    this.recordActivity(entry, toolName, `${summary} (offline cache)`, true);
    return { online: false, revision: entry.revision };
  }

  recordActivity(entry: ExposedProject, tool: string, summary: string, ok: boolean) {
    const item: ActivityEntry = {
      id: `act-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`,
      timestamp: Date.now(),
      tool,
      summary,
      ok,
    };
    entry.activityLog = [item, ...entry.activityLog].slice(0, MAX_ACTIVITY_LOG);
    this.sendToBrowser(entry.browserChannel, {
      type: "activity",
      entry: item,
      connectedAgents: entry.unlockedBySessions.size,
    });
  }

  private broadcastState(entry: ExposedProject) {
    this.sendToBrowser(entry.browserChannel, {
      type: "state_updated",
      projectId: entry.projectId,
      pin: entry.pin,
      accessMode: entry.accessMode,
      connectedAgents: entry.unlockedBySessions.size,
      activityLog: entry.activityLog,
    });
  }

  storeTempDownload(filename: string, mimeType: string, bytes: Buffer): TempDownload {
    const token = crypto.randomBytes(16).toString("hex");
    const now = Date.now();
    const record: TempDownload = {
      token,
      filename,
      mimeType,
      bytes,
      createdAt: now,
      expiresAt: now + DOWNLOAD_TTL_MS,
    };
    this.downloads.set(token, record);
    return record;
  }

  getTempDownload(token: string): TempDownload | null {
    const rec = this.downloads.get(token);
    if (!rec) return null;
    if (Date.now() > rec.expiresAt) {
      this.downloads.delete(token);
      return null;
    }
    return rec;
  }

  sweepExpired() {
    const now = Date.now();
    for (const [pid, entry] of this.projects.entries()) {
      if (entry.disconnectedAt !== null && now - entry.disconnectedAt > this.sessionTtlMs) {
        this.unpublish(pid);
      }
    }
    for (const [token, dl] of this.downloads.entries()) {
      if (now > dl.expiresAt) this.downloads.delete(token);
    }
  }

  getStats() {
    return {
      exposedProjects: this.projects.size,
      tempDownloads: this.downloads.size,
    };
  }
}
