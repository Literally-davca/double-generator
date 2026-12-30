import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { WebSocket } from "ws";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { createDoubleGeneratorServer } from "../index.ts";
import { isBlockedIp, resolveMcpImageInput } from "../ssrf.ts";
import type { DobbleProject } from "../../src/types/dobble.ts";

function makeMockProject(title = "Test Dobble"): DobbleProject {
  return {
    version: 1,
    title,
    updatedAt: Date.now(),
    symbols: [
      {
        id: "s-0",
        kind: "text",
        caption: "Slunce",
        crop: { shape: "circle", zoom: 1, offsetX: 0, offsetY: 0, rotation: 0, aspectRatio: 1 },
      },
    ],
    settings: {
      symbolsPerCard: 3,
      seed: 42,
      cardShape: "circle",
      cardBgColor: "#ffffff",
      layoutMode: "organic",
      rotationMode: "full",
      rotationMaxDeg: 45,
      sizeVariation: 60,
      symbolGap: 12,
      edgePadding: 28,
      borderEnabled: true,
      borderWidthMm: 1.5,
      borderColors: ["#2563eb"],
      favoriteBorderColors: [],
      textSymbolColorMode: "colorful",
      textSymbolColor: "#171717",
      textSymbolFont: "Inter",
      caption: {
        enabled: true,
        fontFamily: "Inter",
        fontSize: 28,
        gap: 12,
        color: "#1e293b",
        pillBackground: true,
        pillColor: "#ffffff",
        bold: true,
      },
      backside: {
        enabled: true,
        mode: "text",
        imageDataUrl: null,
        croppedImageDataUrl: null,
        imageCrop: { shape: "square", zoom: 1, offsetX: 0, offsetY: 0, rotation: 0, aspectRatio: 1 },
        imageFit: "contain",
        imageOffsetX: 0,
        imageOffsetY: 0,
        imageRotation: 0,
        imageRadius: 0,
        imageOpacity: 100,
        imageFlipH: false,
        imageFlipV: false,
        imageFrameEnabled: false,
        imageFrameColor: "#2563eb",
        imageFrameWidth: 3,
        text: "DOBBLE",
        textColor: "#1d4ed8",
        textPosition: "below",
        textPill: false,
        fontFamily: "Inter",
        bgColor: "#eaf1fb",
        pattern: "dots",
        patternColor: "#2563eb",
        motifScale: 75,
        bleedMm: 3,
        showBorder: false,
        borderColor: "#2563eb",
        borderWidthMm: 1,
        showCutline: true,
        duplexEdge: "long",
        offsetXMm: 0,
        offsetYMm: 0,
      },
      print: {
        paperSize: "A4",
        sizingMode: "per-page",
        cardsPerPage: 4,
        exactCardMm: 85,
        pageMarginMm: 10,
        cardGapMm: 6,
        showCropMarks: true,
        duplexExportMode: "interleaved",
        dpi: 300,
      },
    },
    overrides: {},
  };
}

describe("SSRF Protection", () => {
  it("blocks private, loopback, link-local and metadata IPs", () => {
    assert.equal(isBlockedIp("127.0.0.1"), true);
    assert.equal(isBlockedIp("10.0.0.5"), true);
    assert.equal(isBlockedIp("172.16.10.2"), true);
    assert.equal(isBlockedIp("192.168.1.1"), true);
    assert.equal(isBlockedIp("169.254.169.254"), true);
    assert.equal(isBlockedIp("::1"), true);
    assert.equal(isBlockedIp("::ffff:127.0.0.1"), true);
    assert.equal(isBlockedIp("8.8.8.8"), false);
  });

  it("rejects localhost URLs in resolveMcpImageInput", async () => {
    await assert.rejects(
      () => resolveMcpImageInput({ imageUrl: "http://127.0.0.1:8080/secret.png" }),
      /blocked/i,
    );
  });

  it("accepts raw SVG markup directly", async () => {
    const out = await resolveMcpImageInput({
      svgCode: '<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="40" fill="red"/></svg>',
      filename: "red-dot",
    });
    assert.ok(out.dataUrl.startsWith("data:image/svg+xml;charset=utf-8,"));
    assert.equal(out.filename, "red-dot");
  });
});

describe("Docker MCP Bridge End-to-End (PIN auth, live WS RPC, hybrid offline cache)", () => {
  let srv: ReturnType<typeof createDoubleGeneratorServer>;
  let baseUrl = "";
  let wsUrl = "";

  before(async () => {
    srv = createDoubleGeneratorServer({ sessionTtlMinutes: 15 });
    await new Promise<void>((resolve) => srv.httpServer.listen(0, "127.0.0.1", resolve));
    const port = (srv.httpServer.address() as AddressInfo).port;
    baseUrl = `http://127.0.0.1:${port}`;
    wsUrl = `ws://127.0.0.1:${port}/ws/bridge`;
  });

  after(async () => {
    await srv.close();
  });

  it("enforces PIN isolation, forwards live RPC to browser, handles offline edits + reconnect sync, and exports download URL", async () => {
    // 1. Check /api/mcp/info
    const infoRes = await fetch(`${baseUrl}/api/mcp/info`);
    assert.equal(infoRes.status, 200);
    const info = (await infoRes.json()) as { enabled: boolean; ttlMinutes: number };
    assert.equal(info.enabled, true);
    assert.equal(info.ttlMinutes, 15);

    // 2. Connect mock browser tab over WebSocket and expose project
    const browserWs = new WebSocket(wsUrl);
    await new Promise<void>((resolve) => browserWs.once("open", resolve));

    let browserProject = makeMockProject("Rodinné Dobble");
    const registered = await new Promise<{ projectId: string; pin: string; revision: number }>((resolve) => {
      browserWs.on("message", (raw) => {
        const msg = JSON.parse(String(raw));
        if (msg.type === "registered") {
          resolve(msg);
        } else if (msg.type === "rpc_request") {
          // Simulate live browser handling MCP RPC
          if (msg.action === "update_settings") {
            browserProject = {
              ...browserProject,
              title: msg.params.title ?? browserProject.title,
            };
            browserWs.send(
              JSON.stringify({
                type: "rpc_response",
                requestId: msg.requestId,
                ok: true,
                result: { applied: true },
                updatedProject: browserProject,
              }),
            );
          } else if (msg.action === "render_card_preview") {
            browserWs.send(
              JSON.stringify({
                type: "rpc_response",
                requestId: msg.requestId,
                ok: true,
                result: { pngBase64: "iVBORw0KGgo=", width: 560, height: 560 },
              }),
            );
          }
        }
      });

      browserWs.send(
        JSON.stringify({
          type: "register",
          project: browserProject,
          clientRevision: 1,
          accessMode: "read-write",
        }),
      );
    });

    assert.match(registered.pin, /^\d{3}-\d{3}$/);

    // 3. Connect real MCP Client via Streamable HTTP (/mcp)
    const transport = new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`));
    const client = new Client({ name: "test-ai-agent", version: "1.0.0" });
    await client.connect(transport);

    // 4. Before entering PIN, list_projects must NOT leak exposed projects!
    const beforeList = await client.callTool({ name: "list_projects", arguments: {} });
    const beforeJson = JSON.parse((beforeList.content as Array<{ text: string }>)[0].text);
    assert.equal(beforeJson.count, 0);

    // 5. Wrong PIN must fail
    const badPin = await client.callTool({ name: "connect_project", arguments: { pin: "000-000" } });
    assert.equal(badPin.isError, true);

    // 6. Correct PIN unlocks ONLY this project
    const goodPin = await client.callTool({
      name: "connect_project",
      arguments: { pin: registered.pin },
    });
    assert.notEqual(goodPin.isError, true);
    const unlocked = JSON.parse((goodPin.content as Array<{ text: string }>)[0].text);
    assert.equal(unlocked.projectId, registered.projectId);
    assert.equal(unlocked.title, "Rodinné Dobble");

    // 7. Live RPC mutation goes through browser WebSocket
    const upd = await client.callTool({
      name: "update_settings",
      arguments: { projectId: registered.projectId, title: "Upraveno přes MCP" },
    });
    assert.notEqual(upd.isError, true);
    assert.equal(browserProject.title, "Upraveno přes MCP");

    // 8. Visual PNG preview returns MCP image content
    const preview = await client.callTool({
      name: "render_card_preview",
      arguments: { projectId: registered.projectId, cardIndex: 0, side: "front" },
    });
    const imgPart = (preview.content as Array<{ type: string; mimeType?: string }>).find(
      (c) => c.type === "image",
    );
    assert.ok(imgPart && imgPart.mimeType === "image/png");

    // 9. Export preset-json returns temporary download URL & works via HTTP GET
    const exp = await client.callTool({
      name: "export_artifact",
      arguments: { projectId: registered.projectId, format: "preset-json" },
    });
    const expData = JSON.parse((exp.content as Array<{ text: string }>)[0].text);
    assert.ok(expData.downloadUrl.includes("/api/mcp/downloads/"));
    const dlRes = await fetch(expData.downloadUrl);
    assert.equal(dlRes.status, 200);

    // 10. Simulate browser closing tab -> hybrid offline RAM edit + reconnect sync!
    browserWs.close();
    await new Promise((r) => setTimeout(r, 80));

    const offlineAdd = await client.callTool({
      name: "add_text_symbols",
      arguments: { projectId: registered.projectId, texts: ["Offline slovo"] },
    });
    assert.notEqual(offlineAdd.isError, true);
    const offlineJson = JSON.parse((offlineAdd.content as Array<{ text: string }>)[0].text);
    assert.equal(offlineJson.online, false);

    // Browser reconnects with older revision -> receives syncProject with AI's offline edit!
    const browserWs2 = new WebSocket(wsUrl);
    await new Promise<void>((resolve) => browserWs2.once("open", resolve));
    const reconnected = await new Promise<{ syncProject?: DobbleProject }>((resolve) => {
      browserWs2.once("message", (raw) => resolve(JSON.parse(String(raw))));
      browserWs2.send(
        JSON.stringify({
          type: "register",
          projectId: registered.projectId,
          project: browserProject,
          clientRevision: 1,
        }),
      );
    });
    assert.ok(reconnected.syncProject);
    assert.equal(
      reconnected.syncProject.symbols.some((s) => s.caption === "Offline slovo"),
      true,
    );

    // 11. Unpublish deletes project immediately from RAM
    browserWs2.send(JSON.stringify({ type: "unpublish", projectId: registered.projectId }));
    await new Promise((r) => setTimeout(r, 80));
    const afterUnpub = await client.callTool({ name: "list_projects", arguments: {} });
    const afterJson = JSON.parse((afterUnpub.content as Array<{ text: string }>)[0].text);
    assert.equal(afterJson.count, 0);

    browserWs2.close();
    await client.close();
  });

  it("supports HTTP-first registration, pin regeneration, access-mode switch, and clean unpublish (0 exposed projects)", async () => {
    const regRes = await fetch(`${baseUrl}/api/mcp/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        project: makeMockProject("HTTP Proxy Test"),
        clientRevision: 1,
        accessMode: "read-write",
      }),
    });
    assert.equal(regRes.status, 200);
    const reg = (await regRes.json()) as { projectId: string; pin: string };
    assert.match(reg.pin, /^\d{3}-\d{3}$/);

    // Switch to read-only via HTTP
    const roRes = await fetch(`${baseUrl}/api/mcp/access-mode`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ projectId: reg.projectId, accessMode: "read-only" }),
    });
    assert.equal(roRes.status, 200);
    const ro = (await roRes.json()) as { accessMode: string };
    assert.equal(ro.accessMode, "read-only");

    // Regenerate PIN via HTTP
    const pinRes = await fetch(`${baseUrl}/api/mcp/regenerate-pin`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ projectId: reg.projectId }),
    });
    assert.equal(pinRes.status, 200);
    const pinData = (await pinRes.json()) as { pin: string };
    assert.notEqual(pinData.pin, reg.pin);

    // Unpublish via HTTP -> exposedProjects must drop to 0 immediately
    const unpubRes = await fetch(`${baseUrl}/api/mcp/unpublish`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ projectId: reg.projectId }),
    });
    assert.equal(unpubRes.status, 200);

    const infoAfter = (await (await fetch(`${baseUrl}/api/mcp/info`)).json()) as {
      stats: { exposedProjects: number };
    };
    assert.equal(infoAfter.stats.exposedProjects, 0);
  });

  it("returns clean HTTP 413 instead of dropping the socket when request body exceeds maxPayloadMb", async () => {
    const tinySrv = createDoubleGeneratorServer({ maxPayloadMb: 0.001 }); // ~1 KB
    await new Promise<void>((resolve) => tinySrv.httpServer.listen(0, "127.0.0.1", resolve));
    const port = (tinySrv.httpServer.address() as AddressInfo).port;
    try {
      const bigBody = JSON.stringify({ padding: "x".repeat(4096) });
      const res = await fetch(`http://127.0.0.1:${port}/api/mcp/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: bigBody,
      });
      assert.equal(res.status, 413);
      const data = (await res.json()) as { error: string };
      assert.match(data.error, /exceeds/i);
    } finally {
      await tinySrv.close();
    }
  });

  it("keeps lightweight __CLIENT_ASSET__ snapshots working and delegates full .dobble export to online browser", async () => {
    const stripped = makeMockProject("Photo Deck");
    stripped.symbols.push({
      id: "img-1",
      kind: "image",
      caption: "Pes",
      imageDataUrl: "__CLIENT_ASSET__",
      croppedDataUrl: "__CLIENT_ASSET__",
      crop: { shape: "circle", zoom: 1, offsetX: 0, offsetY: 0, rotation: 0, aspectRatio: 1 },
    });

    const regRes = await fetch(`${baseUrl}/api/mcp/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ project: stripped, clientRevision: 1 }),
    });
    assert.equal(regRes.status, 200);
    const reg = (await regRes.json()) as { projectId: string; pin: string };

    // Attach WS channel to handle full .dobble export with real browser image data
    const ws = new WebSocket(`${wsUrl}?projectId=${encodeURIComponent(reg.projectId)}`);
    await new Promise<void>((resolve) => ws.once("open", resolve));
    ws.on("message", (raw) => {
      const msg = JSON.parse(String(raw));
      if (msg.type === "rpc_request" && msg.action === "export_artifact" && msg.params.format === "dobble") {
        const fullJson = JSON.stringify({ ...stripped, restoredFromBrowser: true });
        ws.send(
          JSON.stringify({
            type: "rpc_response",
            requestId: msg.requestId,
            ok: true,
            result: {
              filename: "photo-deck.dobble",
              mimeType: "application/json",
              base64: Buffer.from(fullJson, "utf8").toString("base64"),
            },
          }),
        );
      }
    });

    const transport = new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`));
    const client = new Client({ name: "photo-test-agent", version: "1.0.0" });
    await client.connect(transport);

    const conn = await client.callTool({ name: "connect_project", arguments: { pin: reg.pin } });
    const summary = JSON.parse((conn.content as Array<{ text: string }>)[0].text);
    assert.equal(summary.symbols[1].hasImage, true);

    const exp = await client.callTool({
      name: "export_artifact",
      arguments: { projectId: reg.projectId, format: "dobble" },
    });
    const expData = JSON.parse((exp.content as Array<{ text: string }>)[0].text);
    const dlText = await (await fetch(expData.downloadUrl)).text();
    assert.equal(JSON.parse(dlText).restoredFromBrowser, true);

    ws.close();
    await client.close();
    await fetch(`${baseUrl}/api/mcp/unpublish`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ projectId: reg.projectId }),
    });
  });
});
