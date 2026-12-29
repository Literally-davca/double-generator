import JSZip from "jszip";
import type { DobbleProject, DobbleSettings, PresetExportFile } from "../types/dobble";
import { generateDeckIndices } from "./math";
import {
  renderBackCardAtCenter,
  renderFrontCardToCanvas,
  renderSheetToCanvas,
} from "./cardRenderer";
import { computeSheetGeometry } from "./sheetLayout";
import { sanitizeFileSlug, triggerDownloadBlob } from "./exportPdf";

async function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Canvas export failed"))), "image/png");
  });
}

/**
 * Exports all individual cards as PNG files inside a ZIP archive.
 */
export async function exportCardsZip(
  project: DobbleProject,
  options: { transparentBg: boolean; cardPx: number },
  onProgress?: (current: number, total: number) => void,
): Promise<void> {
  const deck = generateDeckIndices(project.settings.symbolsPerCard);
  const zip = new JSZip();
  const total = deck.length + (project.settings.backside.enabled ? 1 : 0);

  for (let i = 0; i < deck.length; i++) {
    onProgress?.(i + 1, total);
    const canvas = document.createElement("canvas");
    canvas.width = options.cardPx;
    canvas.height = options.cardPx;
    const ctx = canvas.getContext("2d")!;
    if (!options.transparentBg) {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, options.cardPx, options.cardPx);
    }
    await renderFrontCardToCanvas(
      ctx,
      i,
      deck[i],
      project.symbols,
      project.settings,
      project.overrides,
      options.cardPx,
      options.transparentBg,
    );
    const blob = await canvasToBlob(canvas);
    const idxStr = String(i + 1).padStart(2, "0");
    zip.file(`card-${idxStr}.png`, blob);
  }

  if (project.settings.backside.enabled) {
    onProgress?.(total, total);
    const bleedRatio = project.settings.backside.bleedMm / Math.max(40, project.settings.print.exactCardMm || 85);
    const padPx = Math.max(0, Math.round(options.cardPx * Math.max(0, bleedRatio) * 1.2));
    const fullPx = options.cardPx + padPx * 2;
    const canvas = document.createElement("canvas");
    canvas.width = fullPx;
    canvas.height = fullPx;
    const ctx = canvas.getContext("2d")!;
    if (!options.transparentBg) {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, fullPx, fullPx);
    }
    await renderBackCardAtCenter(
      ctx,
      fullPx / 2,
      fullPx / 2,
      options.cardPx,
      options.cardPx * bleedRatio,
      project.settings,
    );
    zip.file("card-back.png", await canvasToBlob(canvas));
  }

  const zipBlob = await zip.generateAsync({ type: "blob" });
  triggerDownloadBlob(zipBlob, `${sanitizeFileSlug(project.title)}-cards-png.zip`);
}

/**
 * Exports all print sheets (front + optional back) as PNG images inside a ZIP archive.
 */
export async function exportSheetsPngZip(
  project: DobbleProject,
  onProgress?: (current: number, total: number) => void,
): Promise<void> {
  const deck = generateDeckIndices(project.settings.symbolsPerCard);
  const geom = computeSheetGeometry(project.settings.print);
  const totalFront = Math.ceil(deck.length / geom.perPage);
  const includeBack =
    project.settings.backside.enabled && project.settings.print.duplexExportMode !== "front-only";
  const total = includeBack ? totalFront * 2 : totalFront;

  const zip = new JSZip();
  let done = 0;

  for (let s = 0; s < totalFront; s++) {
    done++;
    onProgress?.(done, total);
    const frontCanvas = await renderSheetToCanvas(
      deck,
      s,
      "front",
      project.symbols,
      project.settings,
      project.overrides,
      project.settings.print.dpi,
    );
    zip.file(`sheet-${String(s + 1).padStart(2, "0")}-front.png`, await canvasToBlob(frontCanvas));

    if (includeBack) {
      done++;
      onProgress?.(done, total);
      const backCanvas = await renderSheetToCanvas(
        deck,
        s,
        "back",
        project.symbols,
        project.settings,
        project.overrides,
        project.settings.print.dpi,
      );
      zip.file(`sheet-${String(s + 1).padStart(2, "0")}-back.png`, await canvasToBlob(backCanvas));
    }
  }

  const zipBlob = await zip.generateAsync({ type: "blob" });
  triggerDownloadBlob(zipBlob, `${sanitizeFileSlug(project.title)}-sheets-png.zip`);
}

/**
 * Saves the entire project (including uploaded images & overrides) to a `.dobble` JSON file.
 */
export function exportProjectFile(project: DobbleProject) {
  const blob = new Blob([JSON.stringify(project, null, 2)], {
    type: "application/json",
  });
  triggerDownloadBlob(blob, `${sanitizeFileSlug(project.title)}.dobble`);
}

/**
 * Exports ONLY the current settings preset (without symbol images) as JSON.
 * Keeps backside visual/bleed/duplex/caption/print calibration settings reusable across decks.
 */
export function exportSettingsPreset(settings: DobbleSettings, title: string) {
  const sanitizedSettings: DobbleSettings = {
    ...settings,
    backside: {
      ...settings.backside,
      // Keep backside image only if small or drop? Keep null so preset is lightweight and purely settings!
      imageDataUrl: null,
      croppedImageDataUrl: null,
    },
  };
  const payload: PresetExportFile = {
    type: "double-generator-preset",
    version: 1,
    exportedAt: new Date().toISOString(),
    settings: sanitizedSettings,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: "application/json",
  });
  triggerDownloadBlob(blob, `${sanitizeFileSlug(title)}-preset.json`);
}

export async function parseImportedPreset(file: File): Promise<DobbleSettings> {
  const text = await file.text();
  const parsed = JSON.parse(text) as Partial<PresetExportFile> | DobbleSettings;
  if ("type" in parsed && parsed.type === "double-generator-preset" && parsed.settings) {
    return parsed.settings;
  }
  if ("symbolsPerCard" in parsed && "caption" in parsed && "backside" in parsed) {
    return parsed as DobbleSettings;
  }
  throw new Error("Invalid preset JSON file");
}

export async function parseImportedProject(file: File): Promise<DobbleProject> {
  const text = await file.text();
  const parsed = JSON.parse(text) as Partial<DobbleProject>;
  if (!parsed || !Array.isArray(parsed.symbols) || !parsed.settings) {
    throw new Error("Invalid .dobble project file");
  }
  return {
    version: 1,
    title: parsed.title || "Dobble",
    updatedAt: Date.now(),
    symbols: parsed.symbols,
    settings: parsed.settings,
    overrides: parsed.overrides || {},
  };
}
