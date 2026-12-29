import type {
  CardShape,
  DobbleSettings,
  PlacedSymbol,
  SlotOverride,
  SymbolItem,
} from "../types/dobble";
import { computeCardLayout } from "./packing";
import { computeSheetGeometry, mirrorSlotForDuplex } from "./sheetLayout";

export const TEXT_SYMBOL_PALETTE = [
  "#2563eb",
  "#dc2626",
  "#16a34a",
  "#d97706",
  "#7c3aed",
  "#0891b2",
  "#db2777",
  "#4f46e5",
];

// Simple in-memory decoded image cache keyed by dataURL
const imageCache = new Map<string, HTMLImageElement>();

export function getCachedImage(src: string): Promise<HTMLImageElement> {
  const existing = imageCache.get(src);
  if (existing && existing.complete && existing.naturalWidth > 0) {
    return Promise.resolve(existing);
  }
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      imageCache.set(src, img);
      resolve(img);
    };
    img.onerror = () => reject(new Error("Image load failed"));
    img.src = src;
  });
}

function traceCardShapePath(
  ctx: CanvasRenderingContext2D,
  shape: CardShape,
  cx: number,
  cy: number,
  radius: number,
) {
  ctx.beginPath();
  if (shape === "circle") {
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  } else {
    const x = cx - radius;
    const y = cy - radius;
    const w = radius * 2;
    const r = shape === "rounded" ? radius * 0.24 : radius * 0.025;
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + w - r);
    ctx.quadraticCurveTo(x + w, y + w, x + w - r, y + w);
    ctx.lineTo(x + r, y + w);
    ctx.quadraticCurveTo(x, y + w, x, y + w - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
  }
  ctx.closePath();
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const cr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + cr, y);
  ctx.lineTo(x + w - cr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + cr);
  ctx.lineTo(x + w, y + h - cr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - cr, y + h);
  ctx.lineTo(x + cr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - cr);
  ctx.lineTo(x, y + cr);
  ctx.quadraticCurveTo(x, y, x + cr, y);
  ctx.closePath();
}

/**
 * Renders a single front card onto a Canvas2D context inside a square of [0..sizePx].
 * Uses the exact same PlacedSymbol layout as the interactive SVG editor.
 */
export async function renderFrontCardToCanvas(
  ctx: CanvasRenderingContext2D,
  cardIndex: number,
  symbolIndices: number[],
  symbols: SymbolItem[],
  settings: DobbleSettings,
  overrides: Record<string, SlotOverride>,
  sizePx: number,
  transparentBg = false,
): Promise<void> {
  const scale = sizePx / 1000;
  const placements: PlacedSymbol[] = computeCardLayout(
    cardIndex,
    symbolIndices,
    symbols,
    settings,
    overrides,
  );

  // Preload all images needed for this card
  const loadedImages = new Map<number, HTMLImageElement>();
  await Promise.all(
    placements.map(async (p) => {
      const sym = symbols[p.symbolIndex];
      const src = sym?.croppedDataUrl || sym?.imageDataUrl;
      if (sym?.kind === "image" && src) {
        try {
          loadedImages.set(p.symbolIndex, await getCachedImage(src));
        } catch {
          // ignore broken image
        }
      }
    }),
  );

  ctx.save();
  if (!transparentBg) {
    // Card background is drawn inside shape
  }

  const cardRadius = 475 * scale;
  const cx = 500 * scale;
  const cy = 500 * scale;

  // Fill card shape
  traceCardShapePath(ctx, settings.cardShape, cx, cy, cardRadius);
  ctx.fillStyle = settings.cardBgColor || "#ffffff";
  ctx.fill();

  // Clip symbols inside card shape
  ctx.save();
  traceCardShapePath(ctx, settings.cardShape, cx, cy, cardRadius - 2 * scale);
  ctx.clip();

  for (const p of placements) {
    const sym = symbols[p.symbolIndex];
    ctx.save();
    ctx.translate(p.x * scale, p.y * scale);
    ctx.rotate((p.rotation * Math.PI) / 180);

    const w = p.imgW * scale;
    const h = p.imgH * scale;

    if (!sym) {
      // Numbered placeholder for incomplete deck
      ctx.beginPath();
      ctx.arc(0, 0, Math.min(w, h) * 0.44, 0, Math.PI * 2);
      ctx.fillStyle = "#f1f5f9";
      ctx.fill();
      ctx.lineWidth = Math.max(1.5, 4 * scale);
      ctx.setLineDash([8 * scale, 6 * scale]);
      ctx.strokeStyle = "#94a3b8";
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = "#64748b";
      ctx.font = `700 ${Math.round(Math.min(w, h) * 0.34)}px Inter, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(`#${p.symbolIndex + 1}`, 0, 0);
    } else if (sym.kind === "text") {
      const label = sym.caption.trim() || `#${p.symbolIndex + 1}`;
      const col =
        sym.textColor ||
        (settings.textSymbolColorMode === "colorful"
          ? TEXT_SYMBOL_PALETTE[(p.symbolIndex + cardIndex) % TEXT_SYMBOL_PALETTE.length]
          : settings.textSymbolColor);
      ctx.fillStyle = col;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";

      // Fit text cleanly inside box [w, h]
      let fSize = Math.round(h * 0.46);
      const fontName = settings.textSymbolFont || "Inter, sans-serif";
      while (fSize > 10) {
        ctx.font = `700 ${fSize}px ${fontName}`;
        if (ctx.measureText(label).width <= w * 0.96) break;
        fSize -= 2;
      }
      ctx.fillText(label, 0, 0);
    } else {
      const img = loadedImages.get(p.symbolIndex);
      if (img) {
        // Fit image preserving its cropped aspect inside [w, h]
        const ratio = Math.min(w / img.naturalWidth, h / img.naturalHeight);
        const dw = img.naturalWidth * ratio;
        const dh = img.naturalHeight * ratio;
        ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh);
      }

      // Caption below image (rotates WITH the image!)
      if (p.hasCaption && p.captionText) {
        const capFontPx = Math.max(8, p.captionFontSize * scale);
        const capGapPx = p.captionGap * scale;
        const capHPx = p.captionH * scale;
        const fontWeight = settings.caption.bold ? "700" : "500";
        ctx.font = `${fontWeight} ${capFontPx}px ${settings.caption.fontFamily || "Inter, sans-serif"}`;
        const measuredW = ctx.measureText(p.captionText).width;
        const pillPadX = settings.caption.pillBackground ? 14 * scale : 0;
        const pillW = Math.max(measuredW + pillPadX * 2, 24 * scale);
        const capTopY = h / 2 + capGapPx;

        if (settings.caption.pillBackground) {
          drawRoundedRect(
            ctx,
            -pillW / 2,
            capTopY,
            pillW,
            capHPx,
            capHPx * 0.36,
          );
          ctx.fillStyle = settings.caption.pillColor || "rgba(255,255,255,0.92)";
          ctx.fill();
          ctx.strokeStyle = "rgba(15, 23, 42, 0.12)";
          ctx.lineWidth = Math.max(1, 2 * scale);
          ctx.stroke();
        }

        ctx.fillStyle = settings.caption.color || "#1e293b";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(p.captionText, 0, capTopY + capHPx / 2);
      }
    }

    ctx.restore();
  }

  ctx.restore(); // end clip

  // Card border / cut line (using cardIndex directly — fixes Naučíno's duplex color index bug!)
  traceCardShapePath(ctx, settings.cardShape, cx, cy, cardRadius);
  if (settings.borderEnabled && settings.borderColors.length > 0) {
    const color = settings.borderColors[cardIndex % settings.borderColors.length];
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1.5, settings.borderWidthMm * 9.5 * scale);
    ctx.stroke();
  } else {
    ctx.strokeStyle = "rgba(100, 116, 139, 0.35)";
    ctx.lineWidth = Math.max(1, 3 * scale);
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Renders the back side of a card onto a Canvas2D context.
 * The card's nominal front size is `frontSizePx`, and `bleedPx` expands or shrinks
 * the physical backside radius/box around the same center `(cx, cy)`!
 */
export async function renderBackCardAtCenter(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  frontSizePx: number,
  bleedPx: number,
  settings: DobbleSettings,
): Promise<void> {
  const back = settings.backside;
  const frontRadius = frontSizePx * 0.475;
  const backRadius = Math.max(frontRadius * 0.55, frontRadius + bleedPx);

  ctx.save();

  // 1. Background fill with bleed size
  traceCardShapePath(ctx, settings.cardShape, cx, cy, backRadius);
  ctx.fillStyle = back.bgColor || "#eaf1fb";
  ctx.fill();

  // 2. Clip to back shape for pattern + motif
  ctx.save();
  traceCardShapePath(ctx, settings.cardShape, cx, cy, backRadius);
  ctx.clip();

  // Optional geometric pattern
  if (back.pattern !== "none") {
    const step = Math.max(12, frontSizePx * 0.065);
    ctx.fillStyle = back.patternColor || "rgba(37, 99, 235, 0.14)";
    ctx.strokeStyle = back.patternColor || "rgba(37, 99, 235, 0.14)";
    ctx.lineWidth = Math.max(1, frontSizePx * 0.005);

    for (let y = cy - backRadius - step; y <= cy + backRadius + step; y += step) {
      for (let x = cx - backRadius - step; x <= cx + backRadius + step; x += step) {
        if (back.pattern === "dots") {
          ctx.beginPath();
          ctx.arc(x, y, step * 0.13, 0, Math.PI * 2);
          ctx.fill();
        } else if (back.pattern === "rings") {
          ctx.beginPath();
          ctx.arc(x, y, step * 0.34, 0, Math.PI * 2);
          ctx.stroke();
        } else if (back.pattern === "grid") {
          ctx.strokeRect(x, y, step, step);
        }
      }
    }
  }

  // 3. Motif (image and/or text) with full 1:1 image controls (fit, offset, rotation, flip, radius, frame, opacity)
  const motifScale = back.motifScale / 100;
  const showImage =
    (back.mode === "image" || back.mode === "both") &&
    Boolean(back.croppedImageDataUrl || back.imageDataUrl);
  const showText =
    (back.mode === "text" || back.mode === "both") && back.text.trim().length > 0;
  const textPos = back.textPosition || "below";

  if (showImage) {
    const src = back.croppedImageDataUrl || back.imageDataUrl;
    if (src) {
      try {
        const img = await getCachedImage(src);
        const offsetXPx = ((back.imageOffsetX || 0) / 100) * frontRadius;
        const offsetYPx = ((back.imageOffsetY || 0) / 100) * frontRadius;
        const autoShiftY =
          showText && back.imageFit !== "cover"
            ? textPos === "below"
              ? -frontRadius * 0.14 * Math.min(1.1, motifScale)
              : textPos === "above"
                ? frontRadius * 0.14 * Math.min(1.1, motifScale)
                : 0
            : 0;

        let dw: number;
        let dh: number;
        if (back.imageFit === "cover") {
          const diam = backRadius * 2 * Math.max(1, motifScale);
          const ratio = Math.max(diam / img.naturalWidth, diam / img.naturalHeight);
          dw = img.naturalWidth * ratio;
          dh = img.naturalHeight * ratio;
        } else {
          const targetBox = frontRadius * 1.44 * motifScale;
          const ratio = Math.min(targetBox / img.naturalWidth, targetBox / img.naturalHeight);
          dw = img.naturalWidth * ratio;
          dh = img.naturalHeight * ratio;
        }

        const imgCx = cx + offsetXPx;
        const imgCy = cy + autoShiftY + offsetYPx;
        const cornerR = ((back.imageRadius || 0) / 100) * (Math.min(dw, dh) * 0.5);

        ctx.save();
        ctx.globalAlpha = Math.max(0.1, Math.min(1, (back.imageOpacity ?? 100) / 100));
        ctx.translate(imgCx, imgCy);
        ctx.rotate(((back.imageRotation || 0) * Math.PI) / 180);
        ctx.scale(back.imageFlipH ? -1 : 1, back.imageFlipV ? -1 : 1);

        // Clip rounded corners / circle mask around image
        if (cornerR > 0.5 && back.imageFit !== "cover") {
          ctx.save();
          drawRoundedRect(ctx, -dw / 2, -dh / 2, dw, dh, cornerR);
          ctx.clip();
          ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh);
          ctx.restore();
        } else {
          ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh);
        }

        // Optional frame around the image
        if (back.imageFrameEnabled && back.imageFit !== "cover") {
          drawRoundedRect(ctx, -dw / 2, -dh / 2, dw, dh, cornerR);
          ctx.strokeStyle = back.imageFrameColor || "#2563eb";
          ctx.lineWidth = Math.max(1.5, (back.imageFrameWidth || 3) * (frontSizePx / 320));
          ctx.stroke();
        }

        ctx.restore();
      } catch {
        // ignore
      }
    }
  }

  if (showText) {
    const text = back.text.trim();
    const fontPx = Math.max(10, Math.round(frontRadius * 0.22 * Math.min(1.25, motifScale)));
    ctx.font = `700 ${fontPx}px ${back.fontFamily || "Inter, sans-serif"}`;
    const maxW = frontRadius * 1.62;
    const textY = !showImage
      ? cy
      : textPos === "below"
        ? cy + frontRadius * 0.52
        : textPos === "above"
          ? cy - frontRadius * 0.52
          : cy;

    if (back.textPill) {
      const tw = Math.min(maxW, ctx.measureText(text).width);
      const padX = fontPx * 0.65;
      const padY = fontPx * 0.32;
      const pillW = tw + padX * 2;
      const pillH = fontPx + padY * 2;
      drawRoundedRect(ctx, cx - pillW / 2, textY - pillH / 2, pillW, pillH, pillH * 0.42);
      ctx.fillStyle = "rgba(255, 255, 255, 0.92)";
      ctx.fill();
      ctx.strokeStyle = "rgba(15, 23, 42, 0.12)";
      ctx.lineWidth = Math.max(1, frontSizePx * 0.004);
      ctx.stroke();
    }

    ctx.fillStyle = back.textColor || "#1d4ed8";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, cx, textY, maxW);
  }

  ctx.restore(); // end back clip

  // 4. Optional border on back card
  if (back.showBorder) {
    traceCardShapePath(ctx, settings.cardShape, cx, cy, backRadius);
    ctx.strokeStyle = back.borderColor || "#2563eb";
    ctx.lineWidth = Math.max(1.5, back.borderWidthMm * (frontSizePx / 95));
    ctx.stroke();
  }

  // 5. Optional dashed cut line at the exact nominal front card size (shows bleed visually!)
  if (back.showCutline) {
    traceCardShapePath(ctx, settings.cardShape, cx, cy, frontRadius);
    ctx.strokeStyle = "rgba(37, 99, 235, 0.45)";
    ctx.lineWidth = Math.max(1, frontSizePx * 0.004);
    ctx.setLineDash([frontSizePx * 0.018, frontSizePx * 0.012]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  ctx.restore();
}

/**
 * Renders a complete print sheet (front OR mirrored back) to an offscreen canvas at `dpi`.
 */
export async function renderSheetToCanvas(
  deck: number[][],
  sheetIndex: number,
  side: "front" | "back",
  symbols: SymbolItem[],
  settings: DobbleSettings,
  overrides: Record<string, SlotOverride>,
  dpi: number,
): Promise<HTMLCanvasElement> {
  const geom = computeSheetGeometry(settings.print);
  const pxPerMm = dpi / 25.4;
  const pageW = Math.round(geom.paper.widthMm * pxPerMm);
  const pageH = Math.round(geom.paper.heightMm * pxPerMm);

  const canvas = document.createElement("canvas");
  canvas.width = pageW;
  canvas.height = pageH;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, pageW, pageH);

  const startCard = sheetIndex * geom.perPage;
  const count = Math.min(geom.perPage, deck.length - startCard);
  const cardPx = Math.round(geom.cardSizeMm * pxPerMm);
  const bleedPx = settings.backside.bleedMm * pxPerMm;

  for (let i = 0; i < count; i++) {
    const cardIndex = startCard + i;
    const slot = geom.slots[i];

    if (side === "front") {
      const xPx = Math.round(slot.xMm * pxPerMm);
      const yPx = Math.round(slot.yMm * pxPerMm);

      // Render front card onto temp canvas and blit cleanly
      const cardCanvas = document.createElement("canvas");
      cardCanvas.width = cardPx;
      cardCanvas.height = cardPx;
      const cardCtx = cardCanvas.getContext("2d")!;
      await renderFrontCardToCanvas(
        cardCtx,
        cardIndex,
        deck[cardIndex],
        symbols,
        settings,
        overrides,
        cardPx,
        true,
      );
      ctx.drawImage(cardCanvas, xPx, yPx);

      if (settings.print.showCropMarks) {
        drawCropMarks(ctx, xPx, yPx, cardPx, pxPerMm);
      }
    } else {
      const mirrored = mirrorSlotForDuplex(
        slot,
        geom.paper,
        settings.backside.duplexEdge,
        settings.backside.offsetXMm,
        settings.backside.offsetYMm,
      );
      const cxPx = (mirrored.xMm + geom.cardSizeMm / 2) * pxPerMm;
      const cyPx = (mirrored.yMm + geom.cardSizeMm / 2) * pxPerMm;
      await renderBackCardAtCenter(ctx, cxPx, cyPx, cardPx, bleedPx, settings);
    }
  }

  return canvas;
}

function drawCropMarks(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  pxPerMm: number,
) {
  const len = Math.max(6, 3.5 * pxPerMm);
  const off = Math.max(2, 1.2 * pxPerMm);
  ctx.save();
  ctx.strokeStyle = "rgba(15, 23, 42, 0.45)";
  ctx.lineWidth = Math.max(1, 0.25 * pxPerMm);

  const corners: Array<[number, number, number, number]> = [
    [x, y, -1, -1],
    [x + size, y, 1, -1],
    [x, y + size, -1, 1],
    [x + size, y + size, 1, 1],
  ];
  for (const [cx, cy, dx, dy] of corners) {
    ctx.beginPath();
    ctx.moveTo(cx + dx * off, cy);
    ctx.lineTo(cx + dx * (off + len), cy);
    ctx.moveTo(cx, cy + dy * off);
    ctx.lineTo(cx, cy + dy * (off + len));
    ctx.stroke();
  }
  ctx.restore();
}
