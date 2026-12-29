import type { DuplexEdge, PaperSize, PrintSettings } from "../types/dobble";

export interface PaperDimensionsMm {
  widthMm: number;
  heightMm: number;
  label: string;
}

export const PAPER_DIMENSIONS: Record<PaperSize, PaperDimensionsMm> = {
  A4: { widthMm: 210, heightMm: 297, label: "A4 (210 × 297 mm)" },
  A3: { widthMm: 297, heightMm: 420, label: "A3 (297 × 420 mm)" },
  Letter: { widthMm: 215.9, heightMm: 279.4, label: "Letter (216 × 279 mm)" },
};

export interface CardSlotMm {
  /** Top-left X of the front card bounding square in mm */
  xMm: number;
  /** Top-left Y of the front card bounding square in mm */
  yMm: number;
  /** Card diameter / side length in mm */
  sizeMm: number;
  col: number;
  row: number;
}

export interface SheetGeometry {
  paper: PaperDimensionsMm;
  cols: number;
  rows: number;
  perPage: number;
  cardSizeMm: number;
  slots: CardSlotMm[];
}

const PRESET_GRIDS: Record<PrintSettings["cardsPerPage"], [number, number]> = {
  1: [1, 1],
  2: [1, 2],
  3: [1, 3],
  4: [2, 2],
  6: [2, 3],
  8: [2, 4],
  9: [3, 3],
  12: [3, 4],
};

/**
 * Computes exact centered card positions on the selected paper size in millimeters,
 * supporting both "cards per page" presets and "exact mm" sizing.
 */
export function computeSheetGeometry(print: PrintSettings): SheetGeometry {
  const paper = PAPER_DIMENSIONS[print.paperSize];
  const margin = Math.max(4, print.pageMarginMm);
  const gap = Math.max(0, print.cardGapMm);
  const usableW = paper.widthMm - margin * 2;
  const usableH = paper.heightMm - margin * 2;

  let cols: number;
  let rows: number;
  let cardSizeMm: number;

  if (print.sizingMode === "exact-mm") {
    cardSizeMm = Math.max(25, Math.min(Math.min(usableW, usableH), print.exactCardMm));
    cols = Math.max(1, Math.floor((usableW + gap) / (cardSizeMm + gap)));
    rows = Math.max(1, Math.floor((usableH + gap) / (cardSizeMm + gap)));
  } else {
    [cols, rows] = PRESET_GRIDS[print.cardsPerPage] ?? [2, 2];
    const maxW = (usableW - gap * (cols - 1)) / cols;
    const maxH = (usableH - gap * (rows - 1)) / rows;
    cardSizeMm = Math.max(20, Math.floor(Math.min(maxW, maxH) * 10) / 10);
  }

  const totalGridW = cols * cardSizeMm + (cols - 1) * gap;
  const totalGridH = rows * cardSizeMm + (rows - 1) * gap;
  const startX = (paper.widthMm - totalGridW) / 2;
  const startY = (paper.heightMm - totalGridH) / 2;

  const slots: CardSlotMm[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      slots.push({
        xMm: startX + c * (cardSizeMm + gap),
        yMm: startY + r * (cardSizeMm + gap),
        sizeMm: cardSizeMm,
        col: c,
        row: r,
      });
    }
  }

  return {
    paper,
    cols,
    rows,
    perPage: cols * rows,
    cardSizeMm,
    slots,
  };
}

/**
 * Mirrors a card slot position for duplex printing (long-edge horizontal flip
 * or short-edge vertical flip) and applies printer calibration X/Y offsets in mm.
 */
export function mirrorSlotForDuplex(
  slot: CardSlotMm,
  paper: PaperDimensionsMm,
  edge: DuplexEdge,
  offsetXMm: number,
  offsetYMm: number,
): { xMm: number; yMm: number } {
  if (edge === "long") {
    return {
      xMm: paper.widthMm - slot.xMm - slot.sizeMm + offsetXMm,
      yMm: slot.yMm + offsetYMm,
    };
  }
  return {
    xMm: slot.xMm + offsetXMm,
    yMm: paper.heightMm - slot.yMm - slot.sizeMm + offsetYMm,
  };
}
