import { useCallback, useEffect, useRef, useState } from "react";
import JSZip from "jszip";
import type {
  CropConfig,
  DobbleProject,
  Language,
  SlotOverride,
  SymbolItem,
  SymbolsPerCard,
} from "../types/dobble";
import { generateDeckIndices, getVariantInfo } from "../lib/math";
import {
  renderBackCardAtCenter,
  renderFrontCardToCanvas,
  renderSheetToCanvas,
} from "../lib/cardRenderer";
import { bakeCroppedImage, DEFAULT_CROP, loadHtmlImage } from "../lib/cropImage";
import { computeSheetGeometry } from "../lib/sheetLayout";
import { generateDobblePdfBytes, sanitizeFileSlug } from "../lib/exportPdf";

export type McpAccessMode = "read-write" | "read-only";

export interface McpActivityItem {
  id: string;
  timestamp: number;
  tool: string;
  summary: string;
  ok: boolean;
}

export interface McpServerInfo {
  enabled: boolean;
  ttlMinutes: number;
  maxPayloadMb: number;
  publicUrl: string;
  endpoints: {
    streamableHttp: string;
    sse: string;
    bridgeWs: string;
  };
}

interface StoredBridgeSession {
  exposed: boolean;
  projectId: string;
  accessMode: McpAccessMode;
  revision: number;
}

const SESSION_STORAGE_KEY = "double-generator:mcp-bridge-session";
const CLIENT_ASSET_REF = "__CLIENT_ASSET__";

/**
 * Strips heavy base64 image blobs before sending project snapshots to the Docker MCP server.
 * Keeps full metadata (ids, captions, crops, aspect ratios, settings, overrides) so
 * /api/mcp/register and /api/mcp/snapshot stay ~15 KB instead of 50+ MB behind Traefik/Coolify.
 * Full-res images remain in browser RAM/IndexedDB for instant canvas rendering and exports.
 */
function stripProjectForServer(project: DobbleProject): DobbleProject {
  return {
    ...project,
    symbols: project.symbols.map((s) => ({
      ...s,
      imageDataUrl: s.imageDataUrl ? CLIENT_ASSET_REF : undefined,
      croppedDataUrl: s.croppedDataUrl ? CLIENT_ASSET_REF : undefined,
    })),
    settings: {
      ...project.settings,
      backside: {
        ...project.settings.backside,
        imageDataUrl: project.settings.backside.imageDataUrl ? CLIENT_ASSET_REF : null,
        croppedImageDataUrl: project.settings.backside.croppedImageDataUrl ? CLIENT_ASSET_REF : null,
      },
    },
  };
}

/**
 * Restores local browser image data URLs when syncing offline AI edits back from the server,
 * and bakes any newly uploaded AI images or updated crops.
 */
async function rehydrateProjectFromServer(
  serverProject: DobbleProject,
  localProject: DobbleProject,
): Promise<DobbleProject> {
  const localById = new Map(localProject.symbols.map((s) => [s.id, s]));

  const symbols = await Promise.all(
    serverProject.symbols.map(async (s) => {
      const local = localById.get(s.id);
      if (s.imageDataUrl === CLIENT_ASSET_REF || s.croppedDataUrl === CLIENT_ASSET_REF) {
        const imageDataUrl = s.imageDataUrl === CLIENT_ASSET_REF ? local?.imageDataUrl : s.imageDataUrl;
        const cropChanged = local ? JSON.stringify(local.crop) !== JSON.stringify(s.crop) : false;
        let croppedDataUrl = s.croppedDataUrl === CLIENT_ASSET_REF ? local?.croppedDataUrl : s.croppedDataUrl;
        if (cropChanged && imageDataUrl) {
          croppedDataUrl = await bakeCroppedImage(imageDataUrl, s.crop).catch(() => croppedDataUrl);
        }
        return { ...s, imageDataUrl, croppedDataUrl };
      }
      if (s.kind === "image" && s.imageDataUrl && s.imageDataUrl.startsWith("data:")) {
        const croppedDataUrl = await bakeCroppedImage(s.imageDataUrl, s.crop).catch(() => s.imageDataUrl);
        return { ...s, croppedDataUrl };
      }
      return s;
    }),
  );

  const bs = serverProject.settings.backside;
  const localBs = localProject.settings.backside;
  let backImage = bs.imageDataUrl;
  let backCropped = bs.croppedImageDataUrl;
  if (backImage === CLIENT_ASSET_REF) {
    backImage = localBs.imageDataUrl;
    backCropped = localBs.croppedImageDataUrl;
  } else if (backImage && backImage.startsWith("data:") && backCropped === backImage) {
    backCropped = await bakeCroppedImage(backImage, bs.imageCrop, 900).catch(() => backImage);
  }

  return {
    ...serverProject,
    symbols,
    settings: {
      ...serverProject.settings,
      backside: {
        ...bs,
        imageDataUrl: backImage,
        croppedImageDataUrl: backCropped,
      },
    },
  };
}

function readStoredSession(): StoredBridgeSession | null {
  try {
    const raw = sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredBridgeSession>;
    if (parsed.exposed && parsed.projectId) {
      return {
        exposed: true,
        projectId: parsed.projectId,
        accessMode: parsed.accessMode === "read-only" ? "read-only" : "read-write",
        revision: Number(parsed.revision) || 1,
      };
    }
    return null;
  } catch {
    return null;
  }
}

function writeStoredSession(data: StoredBridgeSession | null) {
  try {
    if (!data) sessionStorage.removeItem(SESSION_STORAGE_KEY);
    else sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(data));
  } catch {
    // ignore
  }
}

function arrayBufferToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Canvas export failed"))), "image/png");
  });
}

export function useMcpBridge(options: {
  project: DobbleProject;
  hydrated: boolean;
  lang: Language;
  onApplyAiProject: (next: DobbleProject, toastSummary: string) => void;
  onSyncFromServer: (next: DobbleProject) => void;
  onToast: (msg: string) => void;
}) {
  const { project, hydrated, lang, onApplyAiProject, onSyncFromServer, onToast } = options;

  const [mcpAvailable, setMcpAvailable] = useState(false);
  const [serverInfo, setServerInfo] = useState<McpServerInfo | null>(null);
  const [isExposed, setIsExposed] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [transportKind, setTransportKind] = useState<"ws" | "sse" | null>(null);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [pin, setPin] = useState<string | null>(null);
  const [accessMode, setAccessModeState] = useState<McpAccessMode>("read-write");
  const [connectedAgents, setConnectedAgents] = useState(0);
  const [activityLog, setActivityLog] = useState<McpActivityItem[]>([]);

  const wsRef = useRef<WebSocket | null>(null);
  const sseRef = useRef<EventSource | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const shouldStayExposedRef = useRef(false);
  const projectRef = useRef(project);
  const projectIdRef = useRef<string | null>(null);
  const accessModeRef = useRef<McpAccessMode>("read-write");
  const revisionRef = useRef<number>(1);
  const skipNextSnapshotRef = useRef(false);
  const callbacksRef = useRef({ lang, onApplyAiProject, onSyncFromServer, onToast });
  callbacksRef.current = { lang, onApplyAiProject, onSyncFromServer, onToast };

  projectRef.current = project;

  // 1. Discover whether we are running behind the Docker/Node MCP server
  useEffect(() => {
    let active = true;
    void fetch("/api/mcp/info", { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) return null;
        const ct = res.headers.get("content-type") || "";
        if (!ct.includes("application/json")) return null;
        return (await res.json()) as McpServerInfo;
      })
      .then((info) => {
        if (!active || !info?.enabled) return;
        setServerInfo(info);
        setMcpAvailable(true);
      })
      .catch(() => {
        // Standalone .exe or static hosting -> keep MCP hidden cleanly
      });
    return () => {
      active = false;
    };
  }, []);

  // Execute incoming MCP RPC commands directly in the browser!
  const handleRpcRequest = useCallback(
    async (requestId: string, action: string, params: Record<string, unknown>) => {
      const reply = (payload: {
        ok: boolean;
        result?: unknown;
        error?: string;
        updatedProject?: DobbleProject;
      }) => {
        const ws = wsRef.current;
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: "rpc_response", requestId, ...payload }));
        } else {
          void fetch("/api/mcp/rpc-response", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ requestId, ...payload }),
          }).catch(() => undefined);
        }
      };

      try {
        const cur = projectRef.current;
        const cs = callbacksRef.current.lang === "cs";

        if (action === "render_card_preview") {
          const cardIndex = Number(params.cardIndex) || 0;
          const side = (params.side as "front" | "back" | "both") || "both";
          const sizePx = Math.max(240, Math.min(1000, Number(params.sizePx) || 560));
          const deck = generateDeckIndices(cur.settings.symbolsPerCard);
          if (cardIndex < 0 || cardIndex >= deck.length) {
            throw new Error(`cardIndex ${cardIndex} out of range`);
          }
          const geom = computeSheetGeometry(cur.settings.print);
          const bleedPx = (cur.settings.backside.bleedMm / Math.max(30, geom.cardSizeMm)) * sizePx;
          const pad = Math.max(24, Math.round(sizePx * 0.1));

          const canvas = document.createElement("canvas");
          if (side === "both") {
            canvas.width = sizePx * 2 + pad * 3;
            canvas.height = sizePx + pad * 2;
          } else {
            canvas.width = sizePx + pad * 2;
            canvas.height = sizePx + pad * 2;
          }
          const ctx = canvas.getContext("2d")!;
          ctx.fillStyle = "#f6f8fc";
          ctx.fillRect(0, 0, canvas.width, canvas.height);

          if (side === "front" || side === "both") {
            ctx.save();
            ctx.translate(pad, pad);
            await renderFrontCardToCanvas(
              ctx,
              cardIndex,
              deck[cardIndex],
              cur.symbols,
              cur.settings,
              cur.overrides,
              sizePx,
              true,
            );
            ctx.restore();
          }

          if (side === "back" || side === "both") {
            const backCx = side === "both" ? pad * 2 + sizePx + sizePx / 2 : pad + sizePx / 2;
            const backCy = pad + sizePx / 2;
            await renderBackCardAtCenter(ctx, backCx, backCy, sizePx, bleedPx, cur.settings);
          }

          const dataUrl = canvas.toDataURL("image/png");
          const pngBase64 = dataUrl.split(",")[1] || "";
          reply({ ok: true, result: { pngBase64, width: canvas.width, height: canvas.height } });
          return;
        }

        if (action === "render_sheet_preview") {
          const sheetIndex = Number(params.sheetIndex) || 0;
          const side = (params.side as "front" | "back") || "front";
          const deck = generateDeckIndices(cur.settings.symbolsPerCard);
          const canvas = await renderSheetToCanvas(
            deck,
            sheetIndex,
            side,
            cur.symbols,
            cur.settings,
            cur.overrides,
            110, // crisp AI inspection resolution (~910x1286 for A4)
          );
          const dataUrl = canvas.toDataURL("image/png");
          reply({
            ok: true,
            result: {
              pngBase64: dataUrl.split(",")[1] || "",
              width: canvas.width,
              height: canvas.height,
            },
          });
          return;
        }

        if (action === "export_artifact") {
          const format = params.format as "pdf" | "cards-zip" | "sheets-zip" | "dobble";
          const transparentPng = params.transparentPng !== false;
          const slug = sanitizeFileSlug(cur.title);

          if (format === "dobble") {
            const bytes = new TextEncoder().encode(JSON.stringify(cur, null, 2));
            reply({
              ok: true,
              result: {
                filename: `${slug}.dobble`,
                mimeType: "application/json",
                base64: arrayBufferToBase64(bytes),
              },
            });
            return;
          }

          if (format === "pdf") {
            const bytes = await generateDobblePdfBytes(cur);
            reply({
              ok: true,
              result: {
                filename: `${slug}.pdf`,
                mimeType: "application/pdf",
                base64: arrayBufferToBase64(bytes),
              },
            });
            return;
          }

          if (format === "cards-zip") {
            const deck = generateDeckIndices(cur.settings.symbolsPerCard);
            const zip = new JSZip();
            const cardPx = cur.settings.print.dpi === 300 ? 1050 : 650;
            for (let i = 0; i < deck.length; i++) {
              const c = document.createElement("canvas");
              c.width = cardPx;
              c.height = cardPx;
              const ctx = c.getContext("2d")!;
              if (!transparentPng) {
                ctx.fillStyle = "#ffffff";
                ctx.fillRect(0, 0, cardPx, cardPx);
              }
              await renderFrontCardToCanvas(
                ctx,
                i,
                deck[i],
                cur.symbols,
                cur.settings,
                cur.overrides,
                cardPx,
                transparentPng,
              );
              zip.file(`card-${String(i + 1).padStart(2, "0")}.png`, await canvasToBlob(c));
            }
            const bytes = await zip.generateAsync({ type: "uint8array" });
            reply({
              ok: true,
              result: {
                filename: `${slug}-cards-png.zip`,
                mimeType: "application/zip",
                base64: arrayBufferToBase64(bytes),
              },
            });
            return;
          }

          if (format === "sheets-zip") {
            const deck = generateDeckIndices(cur.settings.symbolsPerCard);
            const geom = computeSheetGeometry(cur.settings.print);
            const totalFront = Math.ceil(deck.length / geom.perPage);
            const includeBack =
              cur.settings.backside.enabled && cur.settings.print.duplexExportMode !== "front-only";
            const zip = new JSZip();
            for (let s = 0; s < totalFront; s++) {
              const f = await renderSheetToCanvas(
                deck,
                s,
                "front",
                cur.symbols,
                cur.settings,
                cur.overrides,
                cur.settings.print.dpi,
              );
              zip.file(`sheet-${String(s + 1).padStart(2, "0")}-front.png`, await canvasToBlob(f));
              if (includeBack) {
                const b = await renderSheetToCanvas(
                  deck,
                  s,
                  "back",
                  cur.symbols,
                  cur.settings,
                  cur.overrides,
                  cur.settings.print.dpi,
                );
                zip.file(`sheet-${String(s + 1).padStart(2, "0")}-back.png`, await canvasToBlob(b));
              }
            }
            const bytes = await zip.generateAsync({ type: "uint8array" });
            reply({
              ok: true,
              result: {
                filename: `${slug}-sheets-png.zip`,
                mimeType: "application/zip",
                base64: arrayBufferToBase64(bytes),
              },
            });
            return;
          }

          throw new Error(`Unsupported export format: ${String(format)}`);
        }

        // ---- Mutating RPC actions (recorded into Undo/Redo + IndexedDB!) ----
        let next: DobbleProject = cur;
        let toastText = cs ? "AI upravila projekt" : "AI updated project";

        if (action === "update_settings") {
          const title = params.title as string | undefined;
          const settingsPatch = (params.settingsPatch as Partial<DobbleProject["settings"]>) || {};
          const captionPatch = params.caption as Partial<DobbleProject["settings"]["caption"]> | undefined;
          const printPatch = params.print as Partial<DobbleProject["settings"]["print"]> | undefined;
          next = {
            ...cur,
            title: title !== undefined ? title : cur.title,
            settings: {
              ...cur.settings,
              ...settingsPatch,
              symbolsPerCard: (settingsPatch.symbolsPerCard ?? cur.settings.symbolsPerCard) as SymbolsPerCard,
              caption: captionPatch ? { ...cur.settings.caption, ...captionPatch } : cur.settings.caption,
              print: printPatch ? { ...cur.settings.print, ...printPatch } : cur.settings.print,
            },
            updatedAt: Date.now(),
          };
          toastText = cs ? "AI upravila nastavení projektu" : "AI updated project settings";
        } else if (action === "update_backside") {
          next = {
            ...cur,
            settings: {
              ...cur.settings,
              backside: {
                ...cur.settings.backside,
                ...(params as Partial<DobbleProject["settings"]["backside"]>),
              },
            },
            updatedAt: Date.now(),
          };
          toastText = cs ? "AI upravila zadní stranu karet" : "AI updated card backside";
        } else if (action === "add_text_symbols") {
          const texts = (params.texts as string[]) || [];
          const added: SymbolItem[] = texts.map((txt, idx) => ({
            id: `mcp-txt-${Date.now()}-${idx}`,
            kind: "text",
            caption: txt.trim(),
            crop: { ...DEFAULT_CROP },
          }));
          next = { ...cur, symbols: [...cur.symbols, ...added], updatedAt: Date.now() };
          toastText = cs
            ? `AI přidala ${added.length} textových symbolů`
            : `AI added ${added.length} text symbol(s)`;
        } else if (action === "upload_symbol_image") {
          const dataUrl = String(params.dataUrl || "");
          const filename = String(params.filename || "image");
          const caption = String(params.caption || "");
          const cropShape = (params.cropShape as CropConfig["shape"]) || "circle";
          const img = await loadHtmlImage(dataUrl);
          const aspectRatio = Math.max(0.4, Math.min(2.5, (img.naturalWidth || 512) / Math.max(1, img.naturalHeight || 512)));
          const crop: CropConfig = { ...DEFAULT_CROP, shape: cropShape, aspectRatio };
          const croppedDataUrl = await bakeCroppedImage(dataUrl, crop);
          const sym: SymbolItem = {
            id: `mcp-img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            kind: "image",
            imageDataUrl: dataUrl,
            croppedDataUrl,
            filename,
            caption,
            crop,
          };
          next = { ...cur, symbols: [...cur.symbols, sym], updatedAt: Date.now() };
          toastText = cs
            ? `AI přidala obrázek „${caption || filename}“`
            : `AI added image "${caption || filename}"`;
        } else if (action === "replace_symbol_image") {
          const symbolIndex = Number(params.symbolIndex);
          const dataUrl = String(params.dataUrl || "");
          const filename = String(params.filename || "image");
          const existing = cur.symbols[symbolIndex];
          if (!existing) throw new Error(`symbolIndex ${symbolIndex} out of range`);
          const img = await loadHtmlImage(dataUrl);
          const aspectRatio = Math.max(0.4, Math.min(2.5, (img.naturalWidth || 512) / Math.max(1, img.naturalHeight || 512)));
          const crop: CropConfig = { ...DEFAULT_CROP, shape: existing.crop.shape, aspectRatio };
          const croppedDataUrl = await bakeCroppedImage(dataUrl, crop);
          next = {
            ...cur,
            symbols: cur.symbols.map((s, idx) =>
              idx === symbolIndex
                ? { ...s, kind: "image", imageDataUrl: dataUrl, croppedDataUrl, filename, crop }
                : s,
            ),
            updatedAt: Date.now(),
          };
          toastText = cs
            ? `AI nahradila obrázek symbolu #${symbolIndex + 1}`
            : `AI replaced symbol #${symbolIndex + 1} image`;
        } else if (action === "upload_backside_image") {
          const dataUrl = String(params.dataUrl || "");
          const mode = (params.mode as "image" | "both") || "both";
          const imageFit = params.imageFit as "contain" | "cover" | undefined;
          const img = await loadHtmlImage(dataUrl);
          const aspectRatio = Math.max(0.4, Math.min(2.5, (img.naturalWidth || 512) / Math.max(1, img.naturalHeight || 512)));
          const isSquare = Math.abs(aspectRatio - 1) < 0.08;
          const crop: CropConfig = {
            ...DEFAULT_CROP,
            shape: isSquare ? "square" : "free",
            aspectRatio,
          };
          const croppedImageDataUrl = await bakeCroppedImage(dataUrl, crop, 900);
          next = {
            ...cur,
            settings: {
              ...cur.settings,
              backside: {
                ...cur.settings.backside,
                enabled: true,
                mode,
                imageDataUrl: dataUrl,
                croppedImageDataUrl,
                imageCrop: crop,
                imageFit: imageFit ?? cur.settings.backside.imageFit,
              },
            },
            updatedAt: Date.now(),
          };
          toastText = cs ? "AI nahrála obrázek zadní strany" : "AI uploaded backside image";
        } else if (action === "update_symbol") {
          const symbolIndex = Number(params.symbolIndex);
          const existing = cur.symbols[symbolIndex];
          if (!existing) throw new Error(`symbolIndex ${symbolIndex} out of range`);
          const cropPatch = params.crop as Partial<CropConfig> | undefined;
          const nextCrop: CropConfig = cropPatch ? { ...existing.crop, ...cropPatch } : existing.crop;
          const croppedDataUrl =
            cropPatch && existing.kind === "image" && existing.imageDataUrl
              ? await bakeCroppedImage(existing.imageDataUrl, nextCrop)
              : existing.croppedDataUrl;
          next = {
            ...cur,
            symbols: cur.symbols.map((s, idx) =>
              idx === symbolIndex
                ? {
                    ...s,
                    caption: params.caption !== undefined ? String(params.caption) : s.caption,
                    textColor: params.textColor !== undefined ? String(params.textColor) : s.textColor,
                    crop: nextCrop,
                    croppedDataUrl,
                  }
                : s,
            ),
            updatedAt: Date.now(),
          };
          toastText = cs ? `AI upravila symbol #${symbolIndex + 1}` : `AI updated symbol #${symbolIndex + 1}`;
        } else if (action === "manage_symbols_order") {
          const op = params.operation as "reorder" | "activate" | "delete";
          const fromIndex = Number(params.fromIndex);
          const toIndex = params.toIndex !== undefined ? Number(params.toIndex) : undefined;
          const arr = [...cur.symbols];
          if (fromIndex < 0 || fromIndex >= arr.length) throw new Error("fromIndex out of range");
          if (op === "delete") {
            arr.splice(fromIndex, 1);
          } else if (op === "activate") {
            const limit = getVariantInfo(cur.settings.symbolsPerCard).totalSymbols;
            const [moved] = arr.splice(fromIndex, 1);
            arr.splice(Math.max(0, limit - 1), 0, moved);
          } else if (op === "reorder" && toIndex !== undefined && toIndex >= 0 && toIndex < arr.length) {
            const [moved] = arr.splice(fromIndex, 1);
            arr.splice(toIndex, 0, moved);
          }
          next = { ...cur, symbols: arr, updatedAt: Date.now() };
          toastText = cs ? "AI upravila pořadí symbolů" : "AI reordered symbols";
        } else if (action === "reshuffle_deck") {
          const seed = Number(params.seed) || Math.floor(Math.random() * 99999) + 1;
          next = {
            ...cur,
            settings: { ...cur.settings, seed },
            overrides: {},
            updatedAt: Date.now(),
          };
          toastText = cs ? "AI přemíchala rozložení karet" : "AI reshuffled card layout";
        } else if (action === "set_card_slot_override") {
          const cardIndex = Number(params.cardIndex);
          const reset = Boolean(params.reset);
          if (reset) {
            const cleaned: Record<string, SlotOverride> = {};
            const prefix = `${cardIndex}-`;
            for (const [k, v] of Object.entries(cur.overrides)) {
              if (!k.startsWith(prefix)) cleaned[k] = v;
            }
            next = { ...cur, overrides: cleaned, updatedAt: Date.now() };
          } else {
            const slotIndex = Number(params.slotIndex) || 0;
            const key = `${cardIndex}-${slotIndex}`;
            const prevOv = cur.overrides[key] || { dx: 0, dy: 0, scaleMult: 1, rotOffset: 0 };
            next = {
              ...cur,
              overrides: {
                ...cur.overrides,
                [key]: {
                  dx: params.dx !== undefined ? Number(params.dx) : prevOv.dx,
                  dy: params.dy !== undefined ? Number(params.dy) : prevOv.dy,
                  scaleMult:
                    params.scaleMult !== undefined ? Number(params.scaleMult) : prevOv.scaleMult,
                  rotOffset:
                    params.rotOffset !== undefined ? Number(params.rotOffset) : prevOv.rotOffset,
                },
              },
              updatedAt: Date.now(),
            };
          }
          toastText = cs
            ? `AI doladila kartu #${cardIndex + 1}`
            : `AI adjusted card #${cardIndex + 1}`;
        } else {
          throw new Error(`Unknown MCP browser RPC action: ${action}`);
        }

        skipNextSnapshotRef.current = true;
        revisionRef.current += 1;
        callbacksRef.current.onApplyAiProject(next, toastText);
        if (projectIdRef.current) {
          writeStoredSession({
            exposed: true,
            projectId: projectIdRef.current,
            accessMode: accessModeRef.current,
            revision: revisionRef.current,
          });
        }
        reply({ ok: true, result: { applied: true }, updatedProject: stripProjectForServer(next) });
      } catch (err) {
        reply({ ok: false, error: (err as Error).message });
      }
    },
    [],
  );

  const closeLiveChannels = useCallback(() => {
    if (reconnectTimerRef.current) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (wsRef.current) {
      const old = wsRef.current;
      wsRef.current = null;
      if (old.readyState <= WebSocket.OPEN) old.close();
    }
    if (sseRef.current) {
      sseRef.current.close();
      sseRef.current = null;
    }
    setWsConnected(false);
    setTransportKind(null);
  }, []);

  const handleServerMessage = useCallback(
    (msg: Record<string, unknown>) => {
      if (msg.type === "state_updated") {
        setPin(String(msg.pin || ""));
        const mode = msg.accessMode === "read-only" ? "read-only" : "read-write";
        setAccessModeState(mode);
        accessModeRef.current = mode;
        setConnectedAgents(Number(msg.connectedAgents) || 0);
        setActivityLog((msg.activityLog as McpActivityItem[]) || []);
      } else if (msg.type === "activity") {
        setActivityLog((prev) => [msg.entry as McpActivityItem, ...prev].slice(0, 30));
        setConnectedAgents(Number(msg.connectedAgents) || 0);
      } else if (msg.type === "rpc_request") {
        void handleRpcRequest(
          String(msg.requestId),
          String(msg.action),
          (msg.params as Record<string, unknown>) || {},
        );
      } else if (msg.type === "unpublished") {
        shouldStayExposedRef.current = false;
        closeLiveChannels();
        setIsExposed(false);
        setPin(null);
        setProjectId(null);
        projectIdRef.current = null;
        writeStoredSession(null);
      }
    },
    [closeLiveChannels, handleRpcRequest],
  );

  const connectSseFallback = useCallback(
    (pid: string) => {
      if (!shouldStayExposedRef.current) return;
      if (sseRef.current) {
        sseRef.current.close();
        sseRef.current = null;
      }
      const es = new EventSource(`/api/mcp/events?projectId=${encodeURIComponent(pid)}`);
      sseRef.current = es;
      es.onopen = () => {
        setWsConnected(true);
        setTransportKind("sse");
      };
      es.onmessage = (event) => {
        try {
          handleServerMessage(JSON.parse(String(event.data)));
        } catch {
          // ignore
        }
      };
      es.onerror = () => {
        setWsConnected(false);
      };
    },
    [handleServerMessage],
  );

  const attachLiveChannel = useCallback(
    (pid: string) => {
      closeLiveChannels();
      if (!shouldStayExposedRef.current) return;

      const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
      const wsUrl = `${proto}//${window.location.host}/ws/bridge?projectId=${encodeURIComponent(pid)}`;

      let opened = false;
      let fellBack = false;
      const fallbackToSse = () => {
        if (fellBack || !shouldStayExposedRef.current) return;
        fellBack = true;
        if (wsRef.current) {
          const old = wsRef.current;
          wsRef.current = null;
          if (old.readyState <= WebSocket.OPEN) old.close();
        }
        connectSseFallback(pid);
      };

      let ws: WebSocket;
      try {
        ws = new WebSocket(wsUrl);
      } catch {
        fallbackToSse();
        return;
      }
      wsRef.current = ws;

      // If WebSocket doesn't upgrade within 3s (e.g. reverse proxy blocks WS), fall back to HTTP SSE
      const openTimeout = window.setTimeout(() => {
        if (!opened) fallbackToSse();
      }, 3000);

      ws.onopen = () => {
        opened = true;
        window.clearTimeout(openTimeout);
        setWsConnected(true);
        setTransportKind("ws");
      };

      ws.onmessage = (event) => {
        try {
          handleServerMessage(JSON.parse(String(event.data)));
        } catch {
          // ignore
        }
      };

      ws.onerror = () => {
        window.clearTimeout(openTimeout);
        if (!opened) fallbackToSse();
      };

      ws.onclose = () => {
        window.clearTimeout(openTimeout);
        if (wsRef.current === ws) {
          wsRef.current = null;
        }
        if (!opened) {
          fallbackToSse();
          return;
        }
        setWsConnected(false);
        setTransportKind(null);
        if (shouldStayExposedRef.current && projectIdRef.current) {
          reconnectTimerRef.current = window.setTimeout(() => {
            if (projectIdRef.current) attachLiveChannel(projectIdRef.current);
          }, 2000);
        }
      };
    },
    [closeLiveChannels, connectSseFallback, handleServerMessage],
  );

  const registerOverHttp = useCallback(
    async (resumeSession?: StoredBridgeSession | null) => {
      setIsConnecting(true);
      setError(null);
      try {
        const res = await fetch("/api/mcp/register", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            projectId: resumeSession?.projectId ?? projectIdRef.current ?? undefined,
            project: stripProjectForServer(projectRef.current),
            clientRevision: resumeSession?.revision ?? revisionRef.current,
            accessMode: resumeSession?.accessMode ?? accessModeRef.current,
          }),
        });
        if (!res.ok) {
          const errText = await res.text().catch(() => "");
          let msg = `HTTP ${res.status}`;
          try {
            const parsed = JSON.parse(errText) as { error?: string };
            if (parsed.error) msg = parsed.error;
          } catch {
            if (res.status === 502 || res.status === 503 || res.status === 504) {
              msg =
                callbacksRef.current.lang === "cs"
                  ? `HTTP ${res.status} (server / reverse proxy neodpověděl včas)`
                  : `HTTP ${res.status} (server / reverse proxy timed out)`;
            } else if (res.status === 413) {
              msg =
                callbacksRef.current.lang === "cs"
                  ? "HTTP 413: Projekt je příliš velký pro limit serveru"
                  : "HTTP 413: Project payload exceeds server limit";
            } else if (errText) {
              msg = `${msg}: ${errText.slice(0, 120)}`;
            }
          }
          throw new Error(msg);
        }

        const data = (await res.json()) as {
          projectId: string;
          pin: string;
          accessMode: McpAccessMode;
          revision: number;
          connectedAgents: number;
          activityLog: McpActivityItem[];
          syncProject?: DobbleProject;
        };

        shouldStayExposedRef.current = true;
        projectIdRef.current = data.projectId;
        accessModeRef.current = data.accessMode;
        revisionRef.current = data.revision;
        setProjectId(data.projectId);
        setPin(data.pin);
        setAccessModeState(data.accessMode);
        setConnectedAgents(data.connectedAgents || 0);
        setActivityLog(data.activityLog || []);
        setIsExposed(true);
        writeStoredSession({
          exposed: true,
          projectId: data.projectId,
          accessMode: data.accessMode,
          revision: data.revision,
        });

        if (data.syncProject) {
          const rehydrated = await rehydrateProjectFromServer(data.syncProject, projectRef.current);
          skipNextSnapshotRef.current = true;
          callbacksRef.current.onSyncFromServer(rehydrated);
          callbacksRef.current.onToast(
            callbacksRef.current.lang === "cs"
              ? "Dosynchronizovány úpravy od AI z doby nepřítomnosti"
              : "Synced offline AI edits from server cache",
          );
        }

        attachLiveChannel(data.projectId);
      } catch (err) {
        const message = (err as Error).message || "MCP connection failed";
        setError(message);
        callbacksRef.current.onToast(
          callbacksRef.current.lang === "cs"
            ? `Nepodařilo se vystavit na MCP: ${message}`
            : `Failed to expose to MCP: ${message}`,
        );
      } finally {
        setIsConnecting(false);
      }
    },
    [attachLiveChannel],
  );

  // Auto-resume MCP exposure ONCE after F5 reload (via sessionStorage)
  const resumedOnceRef = useRef(false);
  useEffect(() => {
    if (!mcpAvailable || !hydrated || resumedOnceRef.current) return;
    resumedOnceRef.current = true;
    const stored = readStoredSession();
    if (stored?.exposed) {
      shouldStayExposedRef.current = true;
      projectIdRef.current = stored.projectId;
      accessModeRef.current = stored.accessMode;
      revisionRef.current = stored.revision;
      void registerOverHttp(stored);
    }
  }, [mcpAvailable, hydrated, registerOverHttp]);

  // Cleanly close live channels ONLY on true component unmount
  useEffect(() => {
    return () => {
      shouldStayExposedRef.current = false;
      closeLiveChannels();
    };
  }, [closeLiveChannels]);

  // Push debounced local edits to server RAM snapshot while exposed
  useEffect(() => {
    if (!isExposed || !projectIdRef.current) return;
    if (skipNextSnapshotRef.current) {
      skipNextSnapshotRef.current = false;
      return;
    }
    const timer = window.setTimeout(() => {
      const pid = projectIdRef.current;
      if (!pid) return;
      revisionRef.current += 1;
      const ws = wsRef.current;
      const lightweightProject = stripProjectForServer(projectRef.current);
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(
          JSON.stringify({
            type: "snapshot_update",
            projectId: pid,
            project: lightweightProject,
            clientRevision: revisionRef.current,
          }),
        );
      } else {
        void fetch("/api/mcp/snapshot", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            projectId: pid,
            project: lightweightProject,
            clientRevision: revisionRef.current,
          }),
        }).catch(() => undefined);
      }
      writeStoredSession({
        exposed: true,
        projectId: pid,
        accessMode: accessModeRef.current,
        revision: revisionRef.current,
      });
    }, 500);
    return () => window.clearTimeout(timer);
  }, [project, isExposed]);

  const exposeProject = useCallback(() => {
    if (!mcpAvailable || isConnecting) return;
    void registerOverHttp(readStoredSession());
  }, [mcpAvailable, isConnecting, registerOverHttp]);

  const unpublishProject = useCallback(() => {
    shouldStayExposedRef.current = false;
    const pid = projectIdRef.current;
    closeLiveChannels();
    projectIdRef.current = null;
    setIsExposed(false);
    setPin(null);
    setProjectId(null);
    setConnectedAgents(0);
    setActivityLog([]);
    setError(null);
    writeStoredSession(null);

    if (pid) {
      void fetch("/api/mcp/unpublish", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId: pid }),
      }).catch(() => undefined);
    }

    callbacksRef.current.onToast(
      callbacksRef.current.lang === "cs"
        ? "Vystavení na MCP ukončeno a projekt smazán z RAM serveru"
        : "MCP exposure stopped and removed from server RAM",
    );
  }, [closeLiveChannels]);

  const setAccessMode = useCallback((mode: McpAccessMode) => {
    accessModeRef.current = mode;
    setAccessModeState(mode);
    const pid = projectIdRef.current;
    if (!pid) return;
    writeStoredSession({
      exposed: true,
      projectId: pid,
      accessMode: mode,
      revision: revisionRef.current,
    });
    void fetch("/api/mcp/access-mode", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ projectId: pid, accessMode: mode }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.accessMode) setAccessModeState(data.accessMode);
      })
      .catch(() => undefined);
  }, []);

  const regeneratePin = useCallback(() => {
    const pid = projectIdRef.current;
    if (!pid) return;
    void fetch("/api/mcp/regenerate-pin", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ projectId: pid }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.pin) {
          setPin(data.pin);
          setConnectedAgents(data.connectedAgents || 0);
          if (Array.isArray(data.activityLog)) setActivityLog(data.activityLog);
          callbacksRef.current.onToast(
            callbacksRef.current.lang === "cs"
              ? "Nový PIN vygenerován — předchozí relace odpojeny"
              : "New PIN generated — previous AI sessions disconnected",
          );
        }
      })
      .catch(() => undefined);
  }, []);

  return {
    mcpAvailable,
    serverInfo,
    isExposed,
    isConnecting,
    error,
    wsConnected,
    transportKind,
    projectId,
    pin,
    accessMode,
    connectedAgents,
    activityLog,
    exposeProject,
    unpublishProject,
    setAccessMode,
    regeneratePin,
  };
}
