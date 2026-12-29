import { PDFDocument } from "pdf-lib";
import type { DobbleProject } from "../types/dobble";
import { generateDeckIndices } from "./math";
import { renderSheetToCanvas } from "./cardRenderer";
import { computeSheetGeometry } from "./sheetLayout";

const MM_TO_PT = 72 / 25.4;

async function canvasToPngBytes(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Canvas PNG encoding failed"))), "image/png");
  });
  return new Uint8Array(await blob.arrayBuffer());
}

/**
 * Generates a print-ready PDF with exact millimeter dimensions (A4/A3/Letter),
 * duplex mirroring, backside bleed, crop marks, and 150 or 300 DPI quality.
 */
export async function generateDobblePdfBytes(
  project: DobbleProject,
  onProgress?: (current: number, total: number) => void,
): Promise<Uint8Array> {
  const { settings, symbols, overrides } = project;
  const deck = generateDeckIndices(settings.symbolsPerCard);
  const geom = computeSheetGeometry(settings.print);
  const totalFrontSheets = Math.ceil(deck.length / geom.perPage);
  const includeBack =
    settings.backside.enabled && settings.print.duplexExportMode !== "front-only";

  const pagesToRender: Array<{ sheetIndex: number; side: "front" | "back" }> = [];
  if (!includeBack) {
    for (let s = 0; s < totalFrontSheets; s++) {
      pagesToRender.push({ sheetIndex: s, side: "front" });
    }
  } else if (settings.print.duplexExportMode === "interleaved") {
    for (let s = 0; s < totalFrontSheets; s++) {
      pagesToRender.push({ sheetIndex: s, side: "front" });
      pagesToRender.push({ sheetIndex: s, side: "back" });
    }
  } else {
    // front-then-back
    for (let s = 0; s < totalFrontSheets; s++) {
      pagesToRender.push({ sheetIndex: s, side: "front" });
    }
    for (let s = 0; s < totalFrontSheets; s++) {
      pagesToRender.push({ sheetIndex: s, side: "back" });
    }
  }

  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(project.title || "Double Generator");
  pdfDoc.setCreator("Double Generator");

  const widthPt = geom.paper.widthMm * MM_TO_PT;
  const heightPt = geom.paper.heightMm * MM_TO_PT;

  for (let i = 0; i < pagesToRender.length; i++) {
    const job = pagesToRender[i];
    onProgress?.(i + 1, pagesToRender.length);
    const canvas = await renderSheetToCanvas(
      deck,
      job.sheetIndex,
      job.side,
      symbols,
      settings,
      overrides,
      settings.print.dpi,
    );
    const pngBytes = await canvasToPngBytes(canvas);
    const embedded = await pdfDoc.embedPng(pngBytes);
    const page = pdfDoc.addPage([widthPt, heightPt]);
    page.drawImage(embedded, {
      x: 0,
      y: 0,
      width: widthPt,
      height: heightPt,
    });
  }

  return pdfDoc.save();
}

export function triggerDownloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function sanitizeFileSlug(title: string): string {
  return (
    title
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "dobble"
  );
}
