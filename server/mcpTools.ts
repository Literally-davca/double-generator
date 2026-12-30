import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { generateDeckIndices, getVariantInfo, verifyDeck } from "../src/lib/math.ts";
import { computeCardLayout } from "../src/lib/packing.ts";
import { computeSheetGeometry } from "../src/lib/sheetLayout.ts";
import type {
  CropConfig,
  DobbleProject,
  PresetExportFile,
  SlotOverride,
  SymbolItem,
  SymbolsPerCard,
} from "../src/types/dobble.ts";
import type { ProjectRegistry } from "./registry.ts";
import { resolveMcpImageInput } from "./ssrf.ts";

const CLIENT_ASSET_REF = "__CLIENT_ASSET__";

function projectHasClientAssetRefs(project: DobbleProject): boolean {
  if (
    project.settings.backside.imageDataUrl === CLIENT_ASSET_REF ||
    project.settings.backside.croppedImageDataUrl === CLIENT_ASSET_REF
  ) {
    return true;
  }
  return project.symbols.some(
    (s) => s.imageDataUrl === CLIENT_ASSET_REF || s.croppedDataUrl === CLIENT_ASSET_REF,
  );
}

const DEFAULT_CROP: CropConfig = {
  shape: "free",
  zoom: 1,
  offsetX: 0,
  offsetY: 0,
  rotation: 0,
  aspectRatio: 1,
};

function sanitizeFileSlug(title: string): string {
  return (
    title
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "dobble"
  );
}

function summarizeProjectForAi(entry: {
  projectId: string;
  accessMode: string;
  revision: number;
  browserChannel: { isOpen: () => boolean } | null;
  project: DobbleProject;
}) {
  const { project } = entry;
  const variant = getVariantInfo(project.settings.symbolsPerCard);
  const deck = generateDeckIndices(project.settings.symbolsPerCard);
  const verification = verifyDeck(deck);
  const geom = computeSheetGeometry(project.settings.print);

  return {
    projectId: entry.projectId,
    title: project.title,
    accessMode: entry.accessMode,
    browserOnline: Boolean(entry.browserChannel?.isOpen()),
    revision: entry.revision,
    variant,
    mathValid: verification.valid,
    filledSymbols: Math.min(project.symbols.length, variant.totalSymbols),
    overLimitSymbols: Math.max(0, project.symbols.length - variant.totalSymbols),
    sheetSummary: {
      paper: geom.paper.label,
      cardSizeMm: geom.cardSizeMm,
      cardsPerSheet: geom.perPage,
      frontSheets: Math.ceil(deck.length / geom.perPage),
      backsideEnabled: project.settings.backside.enabled,
    },
    settings: {
      ...project.settings,
      backside: {
        ...project.settings.backside,
        hasImage: Boolean(project.settings.backside.imageDataUrl),
        imageDataUrl: undefined,
        croppedImageDataUrl: undefined,
      },
    },
    symbols: project.symbols.map((s, idx) => ({
      index: idx,
      id: s.id,
      active: idx < variant.totalSymbols,
      kind: s.kind,
      caption: s.caption,
      filename: s.filename ?? null,
      textColor: s.textColor ?? null,
      hasImage: Boolean(s.imageDataUrl),
      crop: s.crop,
    })),
    manualOverridesCount: Object.keys(project.overrides || {}).length,
  };
}

function jsonResult(data: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
  };
}

function errorResult(message: string) {
  return {
    isError: true,
    content: [{ type: "text" as const, text: message }],
  };
}

/**
 * Builds a fully-featured Double Generator MCP server instance scoped to one MCP session.
 * Every project requires PIN authentication via `connect_project(pin)` before it can be
 * listed, read, visually rendered, modified, or exported.
 */
export function createDoubleGeneratorMcpServer(
  registry: ProjectRegistry,
  mcpSessionId: string,
  getPublicBaseUrl: () => string,
): McpServer {
  const server = new McpServer({
    name: "double-generator-mcp",
    version: "1.0.0",
  });

  // 1. Authenticate to a specific exposed project via its PIN
  server.tool(
    "connect_project",
    "Unlock access to a user's exposed Double Generator project using the 6-digit PIN shown in the editor's 'Vystavit na MCP' dialog.",
    {
      pin: z.string().min(4).describe("Project PIN shown in the Double Generator editor (e.g. '482-917')"),
    },
    async ({ pin }) => {
      try {
        const entry = registry.connectSessionWithPin(mcpSessionId, pin);
        return jsonResult({
          connected: true,
          ...summarizeProjectForAi(entry),
        });
      } catch (err) {
        return errorResult((err as Error).message);
      }
    },
  );

  // 2. List projects unlocked in this session
  server.tool(
    "list_projects",
    "List all Double Generator projects currently unlocked in this MCP session.",
    {},
    async () => {
      const list = registry.listProjectsForSession(mcpSessionId).map((e) => {
        const v = getVariantInfo(e.project.settings.symbolsPerCard);
        return {
          projectId: e.projectId,
          title: e.project.title,
          accessMode: e.accessMode,
          browserOnline: Boolean(e.browserChannel?.isOpen()),
          revision: e.revision,
          symbolsCount: e.project.symbols.length,
          requiredSymbols: v.totalSymbols,
          totalCards: v.totalCards,
        };
      });
      return jsonResult({
        count: list.length,
        projects: list,
        hint:
          list.length === 0
            ? "No projects unlocked yet. Ask the user for their project PIN and call connect_project(pin)."
            : undefined,
      });
    },
  );

  // 3. Get full structured state of a project
  server.tool(
    "get_project_state",
    "Read the complete settings, symbols metadata, sheet layout, and status of an unlocked Dobble project.",
    {
      projectId: z.string().describe("Target projectId returned by connect_project"),
    },
    async ({ projectId }) => {
      try {
        const entry = registry.requireProject(mcpSessionId, projectId, false);
        return jsonResult(summarizeProjectForAi(entry));
      } catch (err) {
        return errorResult((err as Error).message);
      }
    },
  );

  // 4. Inspect a specific card's symbols and computed collision-free placements
  server.tool(
    "get_card_details",
    "Inspect exact symbols, positions, scales, rotations, and caption placements on a single card (0-based cardIndex).",
    {
      projectId: z.string(),
      cardIndex: z.number().int().min(0).describe("0-based card index"),
    },
    async ({ projectId, cardIndex }) => {
      try {
        const entry = registry.requireProject(mcpSessionId, projectId, false);
        const deck = generateDeckIndices(entry.project.settings.symbolsPerCard);
        if (cardIndex >= deck.length) {
          return errorResult(`cardIndex ${cardIndex} out of range (0..${deck.length - 1})`);
        }
        const placements = computeCardLayout(
          cardIndex,
          deck[cardIndex],
          entry.project.symbols,
          entry.project.settings,
          entry.project.overrides,
        );
        return jsonResult({
          cardIndex,
          totalCards: deck.length,
          placements: placements.map((p) => {
            const sym = entry.project.symbols[p.symbolIndex];
            return {
              ...p,
              symbolKind: sym?.kind ?? "placeholder",
              symbolLabel: sym?.caption || sym?.filename || `#${p.symbolIndex + 1}`,
            };
          }),
        });
      } catch (err) {
        return errorResult((err as Error).message);
      }
    },
  );

  // 5. Render live PNG preview of a card (front / back / both) from the connected browser
  server.tool(
    "render_card_preview",
    "Render a real PNG image preview of a card (front, back, or both side-by-side) via the connected browser so you can visually inspect layout, captions, cropping, and backside bleed.",
    {
      projectId: z.string(),
      cardIndex: z.number().int().min(0).default(0),
      side: z.enum(["front", "back", "both"]).default("both"),
      sizePx: z.number().int().min(240).max(1000).default(560),
    },
    async ({ projectId, cardIndex, side, sizePx }) => {
      try {
        const entry = registry.requireProject(mcpSessionId, projectId, false);
        const { result } = await registry.callBrowserRpc(entry, "render_card_preview", {
          cardIndex,
          side,
          sizePx,
        });
        const data = result as { pngBase64: string; width: number; height: number };
        registry.recordActivity(
          entry,
          "render_card_preview",
          `AI si prohlédla náhled karty #${cardIndex + 1} (${side})`,
          true,
        );
        return {
          content: [
            {
              type: "image" as const,
              data: data.pngBase64,
              mimeType: "image/png",
            },
            {
              type: "text" as const,
              text: `Rendered card #${cardIndex + 1} (${side}, ${data.width}×${data.height}px).`,
            },
          ],
        };
      } catch (err) {
        const msg = (err as Error).message;
        if (msg === "BROWSER_OFFLINE") {
          return errorResult(
            "Browser tab is temporarily closed (offline hybrid cache mode). Visual PNG rendering requires the editor tab to be open.",
          );
        }
        return errorResult(msg);
      }
    },
  );

  // 6. Render live PNG preview of a print sheet (A4/A3/Letter)
  server.tool(
    "render_sheet_preview",
    "Render a real PNG image preview of a full print sheet (front or mirrored duplex back) via the connected browser.",
    {
      projectId: z.string(),
      sheetIndex: z.number().int().min(0).default(0),
      side: z.enum(["front", "back"]).default("front"),
    },
    async ({ projectId, sheetIndex, side }) => {
      try {
        const entry = registry.requireProject(mcpSessionId, projectId, false);
        const { result } = await registry.callBrowserRpc(entry, "render_sheet_preview", {
          sheetIndex,
          side,
        });
        const data = result as { pngBase64: string; width: number; height: number };
        registry.recordActivity(
          entry,
          "render_sheet_preview",
          `AI si prohlédla tiskový arch #${sheetIndex + 1} (${side})`,
          true,
        );
        return {
          content: [
            {
              type: "image" as const,
              data: data.pngBase64,
              mimeType: "image/png",
            },
            {
              type: "text" as const,
              text: `Rendered print sheet #${sheetIndex + 1} (${side}, ${data.width}×${data.height}px).`,
            },
          ],
        };
      } catch (err) {
        const msg = (err as Error).message;
        if (msg === "BROWSER_OFFLINE") {
          return errorResult(
            "Browser tab is temporarily closed. Sheet PNG rendering requires the editor tab to be open.",
          );
        }
        return errorResult(msg);
      }
    },
  );

  // 7. Update project title & general/caption/print settings
  server.tool(
    "update_settings",
    "Update project title, deck variant (3,4,5,6,8,9,10 symbols/card), card shape, borders, rotation mode, packing variation/gaps, caption style/gap, or print sheet settings.",
    {
      projectId: z.string(),
      title: z.string().optional(),
      symbolsPerCard: z.union([
        z.literal(3),
        z.literal(4),
        z.literal(5),
        z.literal(6),
        z.literal(8),
        z.literal(9),
        z.literal(10),
      ]).optional(),
      cardShape: z.enum(["circle", "rounded", "square"]).optional(),
      cardBgColor: z.string().optional(),
      layoutMode: z.enum(["organic", "ring"]).optional(),
      rotationMode: z.enum(["full", "limited", "step45", "step90", "none"]).optional(),
      rotationMaxDeg: z.number().min(5).max(180).optional(),
      sizeVariation: z.number().min(0).max(100).optional(),
      symbolGap: z.number().min(0).max(40).optional(),
      edgePadding: z.number().min(8).max(70).optional(),
      borderEnabled: z.boolean().optional(),
      borderWidthMm: z.number().min(0.5).max(5).optional(),
      borderColors: z.array(z.string()).min(1).optional(),
      textSymbolColorMode: z.enum(["single", "colorful"]).optional(),
      textSymbolColor: z.string().optional(),
      caption: z
        .object({
          enabled: z.boolean().optional(),
          fontSize: z.number().min(14).max(52).optional(),
          gap: z.number().min(0).max(45).optional(),
          color: z.string().optional(),
          pillBackground: z.boolean().optional(),
          pillColor: z.string().optional(),
          bold: z.boolean().optional(),
        })
        .optional(),
      print: z
        .object({
          paperSize: z.enum(["A4", "A3", "Letter"]).optional(),
          sizingMode: z.enum(["per-page", "exact-mm"]).optional(),
          cardsPerPage: z.union([
            z.literal(1),
            z.literal(2),
            z.literal(3),
            z.literal(4),
            z.literal(6),
            z.literal(8),
            z.literal(9),
            z.literal(12),
          ]).optional(),
          exactCardMm: z.number().min(25).max(200).optional(),
          pageMarginMm: z.number().min(4).max(40).optional(),
          cardGapMm: z.number().min(0).max(30).optional(),
          showCropMarks: z.boolean().optional(),
          duplexExportMode: z.enum(["interleaved", "front-then-back", "front-only"]).optional(),
          dpi: z.union([z.literal(150), z.literal(300)]).optional(),
        })
        .optional(),
    },
    async ({ projectId, title, caption, print, ...settingsPatch }) => {
      try {
        const entry = registry.requireProject(mcpSessionId, projectId, true);
        const payload = { title, settingsPatch, caption, print };
        const res = await registry.mutateProject(
          entry,
          "update_settings",
          "AI upravila nastavení projektu",
          "update_settings",
          payload,
          (p) => ({
            ...p,
            title: title !== undefined ? title : p.title,
            settings: {
              ...p.settings,
              ...settingsPatch,
              symbolsPerCard: (settingsPatch.symbolsPerCard ?? p.settings.symbolsPerCard) as SymbolsPerCard,
              caption: caption ? { ...p.settings.caption, ...caption } : p.settings.caption,
              print: print ? { ...p.settings.print, ...print } : p.settings.print,
            },
          }),
        );
        return jsonResult({ updated: true, ...res });
      } catch (err) {
        return errorResult((err as Error).message);
      }
    },
  );

  // 8. Update card backside settings (including 1:1 image controls, bleed, patterns, duplex)
  server.tool(
    "update_backside",
    "Update card backside settings: enabled, mode (text/image/both), motifScale, bleedMm, background color/pattern, text/textPosition/textPill, 1:1 image fit/offset/rotation/radius/opacity/flip/frame, and duplex calibration.",
    {
      projectId: z.string(),
      enabled: z.boolean().optional(),
      mode: z.enum(["image", "text", "both"]).optional(),
      imageFit: z.enum(["contain", "cover"]).optional(),
      imageOffsetX: z.number().min(-60).max(60).optional(),
      imageOffsetY: z.number().min(-60).max(60).optional(),
      imageRotation: z.number().min(-180).max(180).optional(),
      imageRadius: z.number().min(0).max(100).optional(),
      imageOpacity: z.number().min(10).max(100).optional(),
      imageFlipH: z.boolean().optional(),
      imageFlipV: z.boolean().optional(),
      imageFrameEnabled: z.boolean().optional(),
      imageFrameColor: z.string().optional(),
      imageFrameWidth: z.number().min(1).max(12).optional(),
      text: z.string().optional(),
      textColor: z.string().optional(),
      textPosition: z.enum(["below", "above", "center"]).optional(),
      textPill: z.boolean().optional(),
      bgColor: z.string().optional(),
      pattern: z.enum(["none", "dots", "grid", "rings"]).optional(),
      patternColor: z.string().optional(),
      motifScale: z.number().min(10).max(150).optional(),
      bleedMm: z.number().min(-5).max(10).optional(),
      showBorder: z.boolean().optional(),
      borderColor: z.string().optional(),
      borderWidthMm: z.number().min(0.5).max(5).optional(),
      showCutline: z.boolean().optional(),
      duplexEdge: z.enum(["long", "short"]).optional(),
      offsetXMm: z.number().min(-15).max(15).optional(),
      offsetYMm: z.number().min(-15).max(15).optional(),
    },
    async ({ projectId, ...backPatch }) => {
      try {
        const entry = registry.requireProject(mcpSessionId, projectId, true);
        const res = await registry.mutateProject(
          entry,
          "update_backside",
          "AI upravila zadní stranu karet",
          "update_backside",
          backPatch,
          (p) => ({
            ...p,
            settings: {
              ...p.settings,
              backside: { ...p.settings.backside, ...backPatch },
            },
          }),
        );
        return jsonResult({ updated: true, ...res });
      } catch (err) {
        return errorResult((err as Error).message);
      }
    },
  );

  // 9. Add text symbols
  server.tool(
    "add_text_symbols",
    "Append one or more text symbols to the project's symbol list.",
    {
      projectId: z.string(),
      texts: z.array(z.string().min(1)).min(1).max(100),
    },
    async ({ projectId, texts }) => {
      try {
        const entry = registry.requireProject(mcpSessionId, projectId, true);
        const res = await registry.mutateProject(
          entry,
          "add_text_symbols",
          `AI přidala ${texts.length} textových symbolů`,
          "add_text_symbols",
          { texts },
          (p) => ({
            ...p,
            symbols: [
              ...p.symbols,
              ...texts.map((txt, idx) => ({
                id: `mcp-txt-${Date.now()}-${idx}`,
                kind: "text" as const,
                caption: txt.trim(),
                crop: { ...DEFAULT_CROP },
              })),
            ],
          }),
        );
        return jsonResult({ added: texts.length, totalSymbols: entry.project.symbols.length, ...res });
      } catch (err) {
        return errorResult((err as Error).message);
      }
    },
  );

  // 10. Upload a new image symbol (base64/dataURL, direct SVG code, or public HTTPS URL)
  server.tool(
    "upload_symbol_image",
    "Add a new image symbol from raw SVG code (great for creating custom vector icons!), a base64/data URL, or a public HTTPS image URL.",
    {
      projectId: z.string(),
      caption: z.string().optional().default(""),
      filename: z.string().optional(),
      imageDataUrl: z.string().optional().describe("data:image/... URL or raw base64"),
      svgCode: z.string().optional().describe("Raw <svg ...>...</svg> markup"),
      imageUrl: z.string().optional().describe("Public https:// image URL (SSRF protected, max 10 MB)"),
      cropShape: z.enum(["circle", "square", "free"]).optional().default("circle"),
    },
    async ({ projectId, caption, filename, imageDataUrl, svgCode, imageUrl, cropShape }) => {
      try {
        const entry = registry.requireProject(mcpSessionId, projectId, true);
        const resolved = await resolveMcpImageInput({ imageDataUrl, svgCode, imageUrl, filename });
        const res = await registry.mutateProject(
          entry,
          "upload_symbol_image",
          `AI přidala obrázek "${caption || resolved.filename}"`,
          "upload_symbol_image",
          { dataUrl: resolved.dataUrl, filename: resolved.filename, caption, cropShape },
          (p) => {
            const sym: SymbolItem = {
              id: `mcp-img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              kind: "image",
              imageDataUrl: resolved.dataUrl,
              croppedDataUrl: resolved.dataUrl,
              filename: resolved.filename,
              caption: caption || "",
              crop: { ...DEFAULT_CROP, shape: cropShape },
            };
            return { ...p, symbols: [...p.symbols, sym] };
          },
        );
        return jsonResult({
          addedIndex: entry.project.symbols.length - 1,
          totalSymbols: entry.project.symbols.length,
          ...res,
        });
      } catch (err) {
        return errorResult((err as Error).message);
      }
    },
  );

  // 11. Replace an existing symbol's image while preserving its caption & slot
  server.tool(
    "replace_symbol_image",
    "Replace the image of an existing symbol at 0-based symbolIndex (preserves caption and slot position).",
    {
      projectId: z.string(),
      symbolIndex: z.number().int().min(0),
      imageDataUrl: z.string().optional(),
      svgCode: z.string().optional(),
      imageUrl: z.string().optional(),
      filename: z.string().optional(),
    },
    async ({ projectId, symbolIndex, imageDataUrl, svgCode, imageUrl, filename }) => {
      try {
        const entry = registry.requireProject(mcpSessionId, projectId, true);
        if (symbolIndex >= entry.project.symbols.length) {
          return errorResult(`symbolIndex ${symbolIndex} out of range`);
        }
        const resolved = await resolveMcpImageInput({ imageDataUrl, svgCode, imageUrl, filename });
        const res = await registry.mutateProject(
          entry,
          "replace_symbol_image",
          `AI nahradila obrázek symbolu #${symbolIndex + 1}`,
          "replace_symbol_image",
          { symbolIndex, dataUrl: resolved.dataUrl, filename: resolved.filename },
          (p) => ({
            ...p,
            symbols: p.symbols.map((s, idx) =>
              idx === symbolIndex
                ? {
                    ...s,
                    kind: "image",
                    imageDataUrl: resolved.dataUrl,
                    croppedDataUrl: resolved.dataUrl,
                    filename: resolved.filename,
                  }
                : s,
            ),
          }),
        );
        return jsonResult({ replaced: true, symbolIndex, ...res });
      } catch (err) {
        return errorResult((err as Error).message);
      }
    },
  );

  // 12. Upload backside image (base64, SVG code, or public URL)
  server.tool(
    "upload_backside_image",
    "Upload or replace the image used on the back side of cards (supports SVG code, base64/dataURL, or public HTTPS URL).",
    {
      projectId: z.string(),
      imageDataUrl: z.string().optional(),
      svgCode: z.string().optional(),
      imageUrl: z.string().optional(),
      imageFit: z.enum(["contain", "cover"]).optional(),
      mode: z.enum(["image", "both"]).optional().default("both"),
    },
    async ({ projectId, imageDataUrl, svgCode, imageUrl, imageFit, mode }) => {
      try {
        const entry = registry.requireProject(mcpSessionId, projectId, true);
        const resolved = await resolveMcpImageInput({ imageDataUrl, svgCode, imageUrl });
        const res = await registry.mutateProject(
          entry,
          "upload_backside_image",
          "AI nahrála obrázek zadní strany",
          "upload_backside_image",
          { dataUrl: resolved.dataUrl, imageFit, mode },
          (p) => ({
            ...p,
            settings: {
              ...p.settings,
              backside: {
                ...p.settings.backside,
                enabled: true,
                mode,
                imageDataUrl: resolved.dataUrl,
                croppedImageDataUrl: resolved.dataUrl,
                imageFit: imageFit ?? p.settings.backside.imageFit,
              },
            },
          }),
        );
        return jsonResult({ uploaded: true, ...res });
      } catch (err) {
        return errorResult((err as Error).message);
      }
    },
  );

  // 13. Update a symbol's caption, textColor, or crop configuration
  server.tool(
    "update_symbol",
    "Update caption, text color, or crop settings (shape, zoom, offsetX, offsetY, rotation) of a symbol at 0-based symbolIndex.",
    {
      projectId: z.string(),
      symbolIndex: z.number().int().min(0),
      caption: z.string().optional(),
      textColor: z.string().optional(),
      crop: z
        .object({
          shape: z.enum(["circle", "square", "free"]).optional(),
          zoom: z.number().min(0.5).max(3).optional(),
          offsetX: z.number().min(-0.6).max(0.6).optional(),
          offsetY: z.number().min(-0.6).max(0.6).optional(),
          rotation: z.number().min(-180).max(180).optional(),
          aspectRatio: z.number().min(0.5).max(2).optional(),
        })
        .optional(),
    },
    async ({ projectId, symbolIndex, caption, textColor, crop }) => {
      try {
        const entry = registry.requireProject(mcpSessionId, projectId, true);
        if (symbolIndex >= entry.project.symbols.length) {
          return errorResult(`symbolIndex ${symbolIndex} out of range`);
        }
        const res = await registry.mutateProject(
          entry,
          "update_symbol",
          `AI upravila symbol #${symbolIndex + 1}`,
          "update_symbol",
          { symbolIndex, caption, textColor, crop },
          (p) => ({
            ...p,
            symbols: p.symbols.map((s, idx) =>
              idx === symbolIndex
                ? {
                    ...s,
                    caption: caption !== undefined ? caption : s.caption,
                    textColor: textColor !== undefined ? textColor : s.textColor,
                    crop: crop ? { ...s.crop, ...crop } : s.crop,
                  }
                : s,
            ),
          }),
        );
        return jsonResult({ updated: true, symbolIndex, ...res });
      } catch (err) {
        return errorResult((err as Error).message);
      }
    },
  );

  // 14. Reorder, activate over-limit, or delete symbol
  server.tool(
    "manage_symbols_order",
    "Reorder symbols (move fromIndex to toIndex), activate an over-limit symbol into the active deck, or delete a symbol.",
    {
      projectId: z.string(),
      operation: z.enum(["reorder", "activate", "delete"]),
      fromIndex: z.number().int().min(0),
      toIndex: z.number().int().min(0).optional(),
    },
    async ({ projectId, operation, fromIndex, toIndex }) => {
      try {
        const entry = registry.requireProject(mcpSessionId, projectId, true);
        const res = await registry.mutateProject(
          entry,
          "manage_symbols_order",
          `AI provedla ${operation} u symbolu #${fromIndex + 1}`,
          "manage_symbols_order",
          { operation, fromIndex, toIndex },
          (p) => {
            const next = [...p.symbols];
            if (fromIndex >= next.length) return p;
            if (operation === "delete") {
              next.splice(fromIndex, 1);
            } else if (operation === "activate") {
              const limit = getVariantInfo(p.settings.symbolsPerCard).totalSymbols;
              const [moved] = next.splice(fromIndex, 1);
              next.splice(Math.max(0, limit - 1), 0, moved);
            } else if (operation === "reorder" && toIndex !== undefined && toIndex < next.length) {
              const [moved] = next.splice(fromIndex, 1);
              next.splice(toIndex, 0, moved);
            }
            return { ...p, symbols: next };
          },
        );
        return jsonResult({ ok: true, totalSymbols: entry.project.symbols.length, ...res });
      } catch (err) {
        return errorResult((err as Error).message);
      }
    },
  );

  // 15. Reshuffle deck layout & angles
  server.tool(
    "reshuffle_deck",
    "Randomize symbol placement and angles across all cards (resets manual per-card overrides).",
    {
      projectId: z.string(),
      seed: z.number().int().optional(),
    },
    async ({ projectId, seed }) => {
      try {
        const entry = registry.requireProject(mcpSessionId, projectId, true);
        const nextSeed = seed ?? Math.floor(Math.random() * 99999) + 1;
        const res = await registry.mutateProject(
          entry,
          "reshuffle_deck",
          "AI přemíchala rozložení karet",
          "reshuffle_deck",
          { seed: nextSeed },
          (p) => ({
            ...p,
            settings: { ...p.settings, seed: nextSeed },
            overrides: {},
          }),
        );
        return jsonResult({ reshuffled: true, seed: nextSeed, ...res });
      } catch (err) {
        return errorResult((err as Error).message);
      }
    },
  );

  // 16. Set or reset per-card manual slot overrides
  server.tool(
    "set_card_slot_override",
    "Fine-tune a specific symbol slot on a specific card (dx/dy in 1000x1000 coordinates, scaleMult, rotOffset), or pass reset=true to clear overrides for that card.",
    {
      projectId: z.string(),
      cardIndex: z.number().int().min(0),
      slotIndex: z.number().int().min(0).optional(),
      dx: z.number().optional(),
      dy: z.number().optional(),
      scaleMult: z.number().min(0.4).max(2).optional(),
      rotOffset: z.number().min(-180).max(180).optional(),
      reset: z.boolean().optional().default(false),
    },
    async ({ projectId, cardIndex, slotIndex, dx, dy, scaleMult, rotOffset, reset }) => {
      try {
        const entry = registry.requireProject(mcpSessionId, projectId, true);
        const res = await registry.mutateProject(
          entry,
          "set_card_slot_override",
          reset
            ? `AI resetovala ruční úpravy karty #${cardIndex + 1}`
            : `AI doladila pozici symbolu na kartě #${cardIndex + 1}`,
          "set_card_slot_override",
          { cardIndex, slotIndex, dx, dy, scaleMult, rotOffset, reset },
          (p) => {
            if (reset) {
              const next: Record<string, SlotOverride> = {};
              const prefix = `${cardIndex}-`;
              for (const [k, v] of Object.entries(p.overrides)) {
                if (!k.startsWith(prefix)) next[k] = v;
              }
              return { ...p, overrides: next };
            }
            const sIdx = slotIndex ?? 0;
            const key = `${cardIndex}-${sIdx}`;
            const cur = p.overrides[key] || { dx: 0, dy: 0, scaleMult: 1, rotOffset: 0 };
            return {
              ...p,
              overrides: {
                ...p.overrides,
                [key]: {
                  dx: dx ?? cur.dx,
                  dy: dy ?? cur.dy,
                  scaleMult: scaleMult ?? cur.scaleMult,
                  rotOffset: rotOffset ?? cur.rotOffset,
                },
              },
            };
          },
        );
        return jsonResult({ ok: true, ...res });
      } catch (err) {
        return errorResult((err as Error).message);
      }
    },
  );

  // 17. Export PDF / ZIP / .dobble / preset JSON -> returns temporary RAM download link (TTL 10 min)
  server.tool(
    "export_artifact",
    "Generate a downloadable artifact (pdf, cards-zip, sheets-zip, dobble, or preset-json) and return a temporary download URL valid for 10 minutes.",
    {
      projectId: z.string(),
      format: z.enum(["pdf", "cards-zip", "sheets-zip", "dobble", "preset-json"]),
      transparentPng: z.boolean().optional().default(true),
    },
    async ({ projectId, format, transparentPng }) => {
      try {
        const entry = registry.requireProject(mcpSessionId, projectId, false);
        const slug = sanitizeFileSlug(entry.project.title);
        let filename = "";
        let mimeType = "application/octet-stream";
        let bytes: Buffer;

        if (format === "dobble") {
          if (entry.browserChannel?.isOpen() && projectHasClientAssetRefs(entry.project)) {
            const { result } = await registry.callBrowserRpc(entry, "export_artifact", {
              format: "dobble",
              transparentPng,
            });
            const data = result as { filename: string; mimeType: string; base64: string };
            filename = data.filename;
            mimeType = data.mimeType;
            bytes = Buffer.from(data.base64, "base64");
          } else if (projectHasClientAssetRefs(entry.project)) {
            return errorResult(
              "Browser tab is temporarily closed. Exporting a full .dobble backup with embedded photos requires the editor tab to be open (preset-json export works offline).",
            );
          } else {
            filename = `${slug}.dobble`;
            mimeType = "application/json";
            bytes = Buffer.from(JSON.stringify(entry.project, null, 2), "utf8");
          }
        } else if (format === "preset-json") {
          filename = `${slug}-preset.json`;
          mimeType = "application/json";
          const preset: PresetExportFile = {
            type: "double-generator-preset",
            version: 1,
            exportedAt: new Date().toISOString(),
            settings: {
              ...entry.project.settings,
              backside: {
                ...entry.project.settings.backside,
                imageDataUrl: null,
                croppedImageDataUrl: null,
              },
            },
          };
          bytes = Buffer.from(JSON.stringify(preset, null, 2), "utf8");
        } else {
          // Canvas/PDF/ZIP exports execute inside the connected browser and upload bytes to server RAM
          const { result } = await registry.callBrowserRpc(entry, "export_artifact", {
            format,
            transparentPng,
          });
          const data = result as { filename: string; mimeType: string; base64: string };
          filename = data.filename;
          mimeType = data.mimeType;
          bytes = Buffer.from(data.base64, "base64");
        }

        const dl = registry.storeTempDownload(filename, mimeType, bytes);
        const base = getPublicBaseUrl().replace(/\/+$/, "");
        const downloadUrl = `${base}/api/mcp/downloads/${dl.token}/${encodeURIComponent(dl.filename)}`;

        registry.recordActivity(
          entry,
          "export_artifact",
          `AI připravila export ${filename} (${Math.round(bytes.length / 1024)} KB)`,
          true,
        );

        return jsonResult({
          filename: dl.filename,
          mimeType: dl.mimeType,
          sizeBytes: dl.bytes.length,
          expiresInMinutes: 10,
          downloadUrl,
        });
      } catch (err) {
        const msg = (err as Error).message;
        if (msg === "BROWSER_OFFLINE") {
          return errorResult(
            "Browser tab is temporarily closed. PDF/ZIP rendering requires the editor tab to be open (JSON preset and .dobble exports work offline).",
          );
        }
        return errorResult(msg);
      }
    },
  );

  return server;
}
