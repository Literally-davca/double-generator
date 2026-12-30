import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer } from "ws";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { SSEServerTransport } from "@modelcontextprotocol/sdk/server/sse.js";
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";
import { ProjectRegistry } from "./registry.ts";
import { createDoubleGeneratorMcpServer } from "./mcpTools.ts";
import type { BrowserChannel, BrowserToServerMessage, McpAccessMode, ServerToBrowserMessage } from "./types.ts";
import type { DobbleProject } from "../src/types/dobble.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".json": "application/json; charset=utf-8",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

export interface ServerOptions {
  port?: number;
  host?: string;
  distDir?: string;
  publicUrl?: string;
  mcpEnabled?: boolean;
  sessionTtlMinutes?: number;
  maxPayloadMb?: number;
}

class PayloadTooLargeError extends Error {
  constructor(maxBytes: number) {
    super(`Request body exceeds ${Math.max(1, Math.round(maxBytes / (1024 * 1024)))} MB limit`);
  }
}

function readJsonBody(req: http.IncomingMessage, maxBytes: number): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let tooLarge = false;
    req.on("data", (chunk: Buffer) => {
      total += chunk.byteLength;
      if (total > maxBytes) {
        if (!tooLarge) {
          tooLarge = true;
          chunks.length = 0; // release memory immediately without resetting socket (avoids Traefik 502)
        }
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (tooLarge) {
        reject(new PayloadTooLargeError(maxBytes));
        return;
      }
      if (chunks.length === 0) {
        resolve(undefined);
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(new Error("Invalid JSON body"));
      }
    });
    req.on("error", reject);
  });
}

function sendBodyError(res: http.ServerResponse, err: unknown) {
  if (res.headersSent || res.writableEnded) return;
  const status = err instanceof PayloadTooLargeError ? 413 : 400;
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify({ error: (err as Error)?.message || "Bad request" }));
}

function inferPublicBaseUrl(req: http.IncomingMessage, configuredPublicUrl?: string): string {
  if (configuredPublicUrl && configuredPublicUrl.trim().length > 0) {
    return configuredPublicUrl.trim().replace(/\/+$/, "");
  }
  const protoHeader = (req.headers["x-forwarded-proto"] as string | undefined)?.split(",")[0]?.trim();
  const proto = protoHeader || "http";
  const host = (req.headers["x-forwarded-host"] as string | undefined)?.split(",")[0]?.trim() || req.headers.host || "localhost:8080";
  return `${proto}://${host}`;
}

function setCorsHeaders(res: http.ServerResponse) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type, Accept, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID",
  );
  res.setHeader("Access-Control-Expose-Headers", "Mcp-Session-Id, Mcp-Protocol-Version");
}

function serveStaticDist(distDir: string, reqPath: string, res: http.ServerResponse) {
  const safePath = path.normalize(reqPath).replace(/^(\.\.(\/|\\|$))+/, "");
  let target = path.join(distDir, safePath === "/" ? "index.html" : safePath);

  if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
    target = path.join(distDir, "index.html");
  }

  if (!fs.existsSync(target)) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Frontend dist/ not built yet. Run `npm run build`.");
    return;
  }

  const ext = path.extname(target).toLowerCase();
  const mime = MIME_TYPES[ext] || "application/octet-stream";
  const cacheControl = reqPath.startsWith("/assets/")
    ? "public, max-age=2592000, immutable"
    : "no-cache";

  res.writeHead(200, {
    "Content-Type": mime,
    "Cache-Control": cacheControl,
  });
  fs.createReadStream(target).pipe(res);
}

export function createDoubleGeneratorServer(options: ServerOptions = {}) {
  const mcpEnabled = options.mcpEnabled ?? (process.env.MCP_ENABLED !== "false");
  const sessionTtlMinutes = options.sessionTtlMinutes ?? (Number(process.env.MCP_SESSION_TTL_MINUTES) || 15);
  const maxPayloadMb = options.maxPayloadMb ?? (Number(process.env.MCP_MAX_PAYLOAD_MB) || 50);
  const maxBytes = maxPayloadMb * 1024 * 1024;
  const distDir = options.distDir ?? path.resolve(__dirname, "..", "dist");
  const configuredPublicUrl = options.publicUrl ?? process.env.PUBLIC_URL ?? "";

  const registry = new ProjectRegistry(sessionTtlMinutes);

  // Active MCP Streamable HTTP sessions keyed by Mcp-Session-Id
  const streamableTransports = new Map<string, StreamableHTTPServerTransport>();
  // Active Legacy SSE sessions keyed by transport.sessionId
  const sseTransports = new Map<string, SSEServerTransport>();

  const httpServer = http.createServer(async (req, res) => {
    try {
    const urlObj = new URL(req.url || "/", "http://localhost");
    const pathname = urlObj.pathname;

    // 1. Health & MCP discovery endpoint (used by frontend to show/hide "Vystavit na MCP")
    if (pathname === "/api/mcp/info" && req.method === "GET") {
      const base = inferPublicBaseUrl(req, configuredPublicUrl);
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      res.end(
        JSON.stringify({
          enabled: mcpEnabled,
          ttlMinutes: sessionTtlMinutes,
          maxPayloadMb,
          publicUrl: base,
          endpoints: {
            streamableHttp: `${base}/mcp`,
            sse: `${base}/sse`,
            bridgeWs: "/ws/bridge",
          },
          stats: registry.getStats(),
        }),
      );
      return;
    }

    // 1b. HTTP Bridge endpoints (work reliably behind ANY reverse proxy, even if WebSockets are blocked!)
    if (pathname === "/api/mcp/register" && req.method === "POST") {
      if (!mcpEnabled) {
        res.writeHead(404, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "MCP is disabled" }));
        return;
      }
      try {
        const body = (await readJsonBody(req, maxBytes)) as {
          projectId?: string;
          project: DobbleProject;
          clientRevision?: number;
          accessMode?: McpAccessMode;
        };
        const { payload } = registry.registerProject(null, {
          projectId: body.projectId,
          project: body.project,
          clientRevision: body.clientRevision ?? 1,
          accessMode: body.accessMode,
        });
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
        res.end(JSON.stringify(payload));
      } catch (err) {
        sendBodyError(res, err);
      }
      return;
    }

    if (pathname === "/api/mcp/snapshot" && req.method === "POST") {
      try {
        const body = (await readJsonBody(req, maxBytes)) as {
          projectId: string;
          project: DobbleProject;
          clientRevision: number;
        };
        const ok = registry.updateSnapshotFromBrowser(body.projectId, body.project, body.clientRevision);
        res.writeHead(ok ? 200 : 404, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok }));
      } catch (err) {
        sendBodyError(res, err);
      }
      return;
    }

    if (pathname === "/api/mcp/access-mode" && req.method === "POST") {
      try {
        const body = (await readJsonBody(req, maxBytes)) as {
          projectId: string;
          accessMode: McpAccessMode;
        };
        const entry = registry.setAccessMode(body.projectId, body.accessMode);
        if (!entry) {
          res.writeHead(404, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Project not found" }));
          return;
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            projectId: entry.projectId,
            pin: entry.pin,
            accessMode: entry.accessMode,
            connectedAgents: entry.unlockedBySessions.size,
            activityLog: entry.activityLog,
          }),
        );
      } catch (err) {
        sendBodyError(res, err);
      }
      return;
    }

    if (pathname === "/api/mcp/regenerate-pin" && req.method === "POST") {
      try {
        const body = (await readJsonBody(req, maxBytes)) as { projectId: string };
        const entry = registry.regeneratePin(body.projectId);
        if (!entry) {
          res.writeHead(404, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Project not found" }));
          return;
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            projectId: entry.projectId,
            pin: entry.pin,
            accessMode: entry.accessMode,
            connectedAgents: entry.unlockedBySessions.size,
            activityLog: entry.activityLog,
          }),
        );
      } catch (err) {
        sendBodyError(res, err);
      }
      return;
    }

    if (pathname === "/api/mcp/unpublish" && req.method === "POST") {
      try {
        const body = (await readJsonBody(req, maxBytes)) as { projectId: string };
        const ok = registry.unpublish(body.projectId);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok }));
      } catch (err) {
        sendBodyError(res, err);
      }
      return;
    }

    if (pathname === "/api/mcp/rpc-response" && req.method === "POST") {
      try {
        const body = (await readJsonBody(req, maxBytes)) as {
          requestId: string;
          ok: boolean;
          result?: unknown;
          error?: string;
          updatedProject?: DobbleProject;
        };
        registry.handleRpcResponse(body);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true }));
      } catch (err) {
        sendBodyError(res, err);
      }
      return;
    }

    // 1c. Live Browser Bridge SSE stream (automatic fallback when WebSocket Upgrade is blocked by proxy!)
    if (pathname === "/api/mcp/events" && req.method === "GET") {
      const pid = urlObj.searchParams.get("projectId") || "";
      res.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      });
      res.write(": connected\n\n");

      let open = true;
      const sseChannel: BrowserChannel = {
        kind: "sse",
        isOpen: () => open && !res.writableEnded,
        send: (msg: ServerToBrowserMessage) => {
          if (!open || res.writableEnded) return;
          res.write(`data: ${JSON.stringify(msg)}\n\n`);
        },
        close: () => {
          open = false;
          if (!res.writableEnded) res.end();
        },
      };

      const attached = registry.attachChannel(pid, sseChannel);
      if (!attached) {
        res.write(`data: ${JSON.stringify({ type: "unpublished", projectId: pid })}\n\n`);
        res.end();
        return;
      }

      const heartbeat = setInterval(() => {
        if (open && !res.writableEnded) res.write(": ping\n\n");
      }, 20_000);

      req.on("close", () => {
        open = false;
        clearInterval(heartbeat);
        registry.handleChannelDisconnect(sseChannel);
      });
      return;
    }

    // 2. Temporary download endpoint for AI-exported PDF / ZIP / .dobble / JSON (RAM, TTL 10m)
    if (pathname.startsWith("/api/mcp/downloads/") && req.method === "GET") {
      const parts = pathname.slice("/api/mcp/downloads/".length).split("/");
      const token = parts[0] || "";
      const dl = registry.getTempDownload(token);
      if (!dl) {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Download link expired or not found.");
        return;
      }
      res.writeHead(200, {
        "Content-Type": dl.mimeType,
        "Content-Length": String(dl.bytes.byteLength),
        "Content-Disposition": `attachment; filename="${dl.filename.replace(/"/g, "")}"`,
        "Cache-Control": "no-store",
      });
      res.end(dl.bytes);
      return;
    }

    // 3. Modern MCP Streamable HTTP endpoint (/mcp)
    if (pathname === "/mcp") {
      setCorsHeaders(res);
      if (req.method === "OPTIONS") {
        res.writeHead(204);
        res.end();
        return;
      }
      if (!mcpEnabled) {
        res.writeHead(404, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "MCP is disabled on this server" }));
        return;
      }

      try {
        const sessionIdHeader = req.headers["mcp-session-id"] as string | undefined;

        if (req.method === "POST") {
          const body = await readJsonBody(req, maxBytes);
          let transport = sessionIdHeader ? streamableTransports.get(sessionIdHeader) : undefined;

          if (!transport && !sessionIdHeader && isInitializeRequest(body)) {
            const newSessionId = crypto.randomUUID();
            const capturedBase = inferPublicBaseUrl(req, configuredPublicUrl);
            transport = new StreamableHTTPServerTransport({
              sessionIdGenerator: () => newSessionId,
              onsessioninitialized: (sid) => {
                streamableTransports.set(sid, transport!);
              },
            });
            transport.onclose = () => {
              const sid = transport?.sessionId;
              if (sid) {
                streamableTransports.delete(sid);
                registry.removeMcpSession(sid);
              }
            };
            const mcpServer = createDoubleGeneratorMcpServer(
              registry,
              newSessionId,
              () => capturedBase,
            );
            await mcpServer.connect(transport);
          } else if (!transport) {
            res.writeHead(400, { "Content-Type": "application/json" });
            res.end(
              JSON.stringify({
                jsonrpc: "2.0",
                error: { code: -32000, message: "Bad Request: No valid Mcp-Session-Id" },
                id: null,
              }),
            );
            return;
          }

          await transport.handleRequest(req, res, body);
          return;
        }

        if (req.method === "GET" || req.method === "DELETE") {
          const transport = sessionIdHeader ? streamableTransports.get(sessionIdHeader) : undefined;
          if (!transport) {
            res.writeHead(400, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: "Invalid or missing Mcp-Session-Id" }));
            return;
          }
          await transport.handleRequest(req, res);
          return;
        }
      } catch (err) {
        if (!res.headersSent) {
          res.writeHead(500, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: (err as Error).message }));
        }
        return;
      }
    }

    // 4. Legacy MCP SSE endpoint (/sse + /messages)
    if (pathname === "/sse" && req.method === "GET") {
      setCorsHeaders(res);
      if (!mcpEnabled) {
        res.writeHead(404);
        res.end("MCP disabled");
        return;
      }
      const capturedBase = inferPublicBaseUrl(req, configuredPublicUrl);
      res.setHeader("X-Accel-Buffering", "no");
      const transport = new SSEServerTransport("/messages", res);
      const sid = transport.sessionId;
      sseTransports.set(sid, transport);
      const sseHeartbeat = setInterval(() => {
        if (!res.writableEnded) {
          try {
            res.write(": ping\n\n");
          } catch {
            clearInterval(sseHeartbeat);
          }
        }
      }, 20_000);
      sseHeartbeat.unref?.();
      res.on("close", () => {
        clearInterval(sseHeartbeat);
        sseTransports.delete(sid);
        registry.removeMcpSession(sid);
      });
      const mcpServer = createDoubleGeneratorMcpServer(registry, sid, () => capturedBase);
      await mcpServer.connect(transport);
      return;
    }

    if (pathname === "/messages" && req.method === "POST") {
      setCorsHeaders(res);
      const sid = urlObj.searchParams.get("sessionId") || "";
      const transport = sseTransports.get(sid);
      if (!transport) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Unknown SSE sessionId" }));
        return;
      }
      try {
        const body = await readJsonBody(req, maxBytes);
        await transport.handlePostMessage(req, res, body);
      } catch (err) {
        if (!res.headersSent) {
          const status = err instanceof PayloadTooLargeError ? 413 : 500;
          res.writeHead(status, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: (err as Error).message }));
        }
      }
      return;
    }

    // 5. Static frontend assets (dist/)
    serveStaticDist(distDir, pathname, res);
    } catch (err) {
      console.error("Unhandled HTTP request error:", err);
      if (!res.headersSent && !res.writableEnded) {
        res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ error: (err as Error)?.message || "Internal server error" }));
      }
    }
  });

  // Reverse-proxy (Traefik / Coolify / Nginx) friendly timeouts:
  // - keepAliveTimeout > proxy idle timeout prevents 502 Bad Gateway on reused sockets
  // - requestTimeout = 0 prevents killing long-lived SSE streams (/mcp, /sse, /api/mcp/events)
  httpServer.keepAliveTimeout = 65_000;
  httpServer.headersTimeout = 66_000;
  httpServer.requestTimeout = 0;

  // WebSocket Bridge for browser editor tabs (/ws/bridge)
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: maxBytes,
  });

  httpServer.on("upgrade", (req, socket, head) => {
    const urlObj = new URL(req.url || "/", "http://localhost");
    if (urlObj.pathname === "/ws/bridge" && mcpEnabled) {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit("connection", ws, req);
      });
    } else {
      socket.destroy();
    }
  });

  wss.on("connection", (ws, req) => {
    const wsChannel: BrowserChannel = {
      kind: "ws",
      isOpen: () => ws.readyState === 1,
      send: (msg: ServerToBrowserMessage) => {
        if (ws.readyState === 1) ws.send(JSON.stringify(msg));
      },
      close: () => {
        if (ws.readyState <= 1) ws.close();
      },
    };

    // If browser already registered via HTTP POST and connected with ?projectId=...
    const urlObj = new URL(req.url || "/", "http://localhost");
    const attachPid = urlObj.searchParams.get("projectId");
    if (attachPid) {
      registry.attachChannel(attachPid, wsChannel);
    }

    ws.on("message", (raw) => {
      try {
        const msg = JSON.parse(String(raw)) as BrowserToServerMessage;
        if (msg.type === "register") {
          registry.registerProject(wsChannel, {
            projectId: msg.projectId,
            project: msg.project,
            clientRevision: msg.clientRevision,
            accessMode: msg.accessMode,
          });
        } else if (msg.type === "snapshot_update") {
          registry.updateSnapshotFromBrowser(msg.projectId, msg.project, msg.clientRevision);
        } else if (msg.type === "set_access_mode") {
          registry.setAccessMode(msg.projectId, msg.accessMode);
        } else if (msg.type === "regenerate_pin") {
          registry.regeneratePin(msg.projectId);
        } else if (msg.type === "unpublish") {
          registry.unpublish(msg.projectId);
        } else if (msg.type === "rpc_response") {
          registry.handleRpcResponse(msg);
        } else if (msg.type === "ping") {
          ws.send(JSON.stringify({ type: "pong" }));
        }
      } catch (err) {
        console.warn("Invalid WebSocket bridge message:", (err as Error).message);
      }
    });

    ws.on("close", () => {
      registry.handleChannelDisconnect(wsChannel);
    });
  });

  const close = async () => {
    registry.dispose();
    for (const t of streamableTransports.values()) {
      await t.close().catch(() => undefined);
    }
    streamableTransports.clear();
    sseTransports.clear();
    await new Promise<void>((resolve) => wss.close(() => resolve()));
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
  };

  return { httpServer, wss, registry, close };
}

// Run directly when executed as main module
const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  process.on("unhandledRejection", (reason) => {
    console.error("Unhandled promise rejection in MCP server:", reason);
  });
  process.on("uncaughtException", (err) => {
    console.error("Uncaught exception in MCP server:", err);
  });

  const port = Number(process.env.PORT) || 8080;
  const host = process.env.HOST || "0.0.0.0";
  const { httpServer } = createDoubleGeneratorServer({ port, host });
  httpServer.listen(port, host, () => {
    console.log(
      `Double Generator Docker/MCP server listening on http://${host}:${port} (MCP: /mcp & /sse, Bridge: /ws/bridge)`,
    );
  });
}
