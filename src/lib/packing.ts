import type {
  CardShape,
  DobbleSettings,
  PlacedSymbol,
  SlotOverride,
  SymbolItem,
} from "../types/dobble";
import { createRng } from "./math.ts";

interface Vec2 {
  x: number;
  y: number;
}

interface ObbRect {
  cx: number;
  cy: number;
  hw: number;
  hh: number;
  cos: number;
  sin: number;
}

interface PackingItem {
  slotIndex: number;
  symbolIndex: number;
  x: number;
  y: number;
  baseScale: number;
  rotation: number;
  /** Unscaled aspect ratio (width / height) of the symbol image */
  aspect: number;
  isTextOnly: boolean;
  hasCaption: boolean;
  captionText: string;
  /** Unscaled caption width & height at scale=1 */
  rawCapW: number;
  rawCapH: number;
  rawCapGap: number;
}

/**
 * Estimates single-line or wrapped caption width in normalized 1000x1000 card units.
 * Works identically in browser and Node tests without needing DOM canvas measurement.
 */
export function estimateTextWidth(text: string, fontSize: number, bold = true): number {
  const avgFactor = bold ? 0.62 : 0.56;
  let total = 0;
  for (const ch of text) {
    if ("ilI1.,!|:' ".includes(ch)) total += fontSize * 0.34;
    else if ("mwMW@%".includes(ch)) total += fontSize * 0.86;
    else total += fontSize * avgFactor;
  }
  return total;
}

function obbCorners(b: ObbRect): Vec2[] {
  const ux = b.cos * b.hw;
  const uy = b.sin * b.hw;
  const vx = -b.sin * b.hh;
  const vy = b.cos * b.hh;
  return [
    { x: b.cx + ux + vx, y: b.cy + uy + vy },
    { x: b.cx - ux + vx, y: b.cy - uy + vy },
    { x: b.cx - ux - vx, y: b.cy - uy - vy },
    { x: b.cx + ux - vx, y: b.cy + uy - vy },
  ];
}

/**
 * Separating Axis Theorem (SAT) overlap check between two oriented bounding boxes.
 * Returns the minimum translation vector (MTV) pushing box A away from box B,
 * or null if boxes do not overlap (including safety padding).
 */
export function satObbOverlap(a: ObbRect, b: ObbRect, pad = 0): Vec2 | null {
  const aExp: ObbRect = { ...a, hw: a.hw + pad * 0.5, hh: a.hh + pad * 0.5 };
  const bExp: ObbRect = { ...b, hw: b.hw + pad * 0.5, hh: b.hh + pad * 0.5 };
  const cornersA = obbCorners(aExp);
  const cornersB = obbCorners(bExp);

  const axes: Vec2[] = [
    { x: aExp.cos, y: aExp.sin },
    { x: -aExp.sin, y: aExp.cos },
    { x: bExp.cos, y: bExp.sin },
    { x: -bExp.sin, y: bExp.cos },
  ];

  let minOverlap = Infinity;
  let bestAxis: Vec2 | null = null;

  for (const axis of axes) {
    let minA = Infinity;
    let maxA = -Infinity;
    for (const p of cornersA) {
      const proj = p.x * axis.x + p.y * axis.y;
      if (proj < minA) minA = proj;
      if (proj > maxA) maxA = proj;
    }

    let minB = Infinity;
    let maxB = -Infinity;
    for (const p of cornersB) {
      const proj = p.x * axis.x + p.y * axis.y;
      if (proj < minB) minB = proj;
      if (proj > maxB) maxB = proj;
    }

    const overlap = Math.min(maxA, maxB) - Math.max(minA, minB);
    if (overlap <= 0) {
      return null;
    }
    if (overlap < minOverlap) {
      minOverlap = overlap;
      bestAxis = axis;
    }
  }

  if (!bestAxis) return null;
  const dx = a.cx - b.cx;
  const dy = a.cy - b.cy;
  const dir = dx * bestAxis.x + dy * bestAxis.y >= 0 ? 1 : -1;
  return {
    x: bestAxis.x * minOverlap * dir,
    y: bestAxis.y * minOverlap * dir,
  };
}

/**
 * Computes the two oriented bounding boxes (image + optional caption)
 * for a symbol item at a given global scale multiplier.
 */
function buildItemBoxes(
  item: PackingItem,
  globalScale: number,
  baseSize: number,
): { imgBox: ObbRect; capBox: ObbRect | null; imgW: number; imgH: number; capW: number; capH: number; capGap: number } {
  const s = item.baseScale * globalScale;
  const size = baseSize * s;
  const aspect = Math.max(0.55, Math.min(1.8, item.aspect));
  const imgW = aspect >= 1 ? size : size * aspect;
  const imgH = aspect >= 1 ? size / aspect : size;

  const rad = (item.rotation * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const imgBox: ObbRect = {
    cx: item.x,
    cy: item.y,
    hw: imgW * 0.5,
    hh: imgH * 0.5,
    cos,
    sin,
  };

  if (!item.hasCaption) {
    return { imgBox, capBox: null, imgW, imgH, capW: 0, capH: 0, capGap: 0 };
  }

  const capScale = Math.max(0.72, Math.min(1.25, s));
  const capW = Math.min(imgW * 1.48 + 26, Math.max(item.rawCapW * capScale, 44));
  const capH = item.rawCapH * capScale;
  const capGap = item.rawCapGap * capScale;

  // Local caption center sits at (0, +imgH/2 + capGap + capH/2)
  const localY = imgH * 0.5 + capGap + capH * 0.5;
  // Rotate local offset (0, localY) by angle rad: (-sin*localY, cos*localY)
  const capCx = item.x - sin * localY;
  const capCy = item.y + cos * localY;

  const capBox: ObbRect = {
    cx: capCx,
    cy: capCy,
    hw: capW * 0.5,
    hh: capH * 0.5,
    cos,
    sin,
  };

  return { imgBox, capBox, imgW, imgH, capW, capH, capGap };
}

/**
 * Checks whether all corners of an item's image + caption OBBs lie inside the safe card area.
 * Returns a correction push vector (dx, dy) bringing protruding corners inside, or {0,0}.
 */
function boundaryPush(
  boxes: ObbRect[],
  shape: CardShape,
  safeRadius: number,
): { pushX: number; pushY: number; maxOverflow: number } {
  const cx = 500;
  const cy = 500;
  let pushX = 0;
  let pushY = 0;
  let maxOverflow = 0;

  for (const box of boxes) {
    const corners = obbCorners(box);
    for (const p of corners) {
      const rx = p.x - cx;
      const ry = p.y - cy;

      if (shape === "circle") {
        const dist = Math.hypot(rx, ry);
        if (dist > safeRadius && dist > 1e-6) {
          const overflow = dist - safeRadius;
          if (overflow > maxOverflow) maxOverflow = overflow;
          pushX -= (rx / dist) * overflow;
          pushY -= (ry / dist) * overflow;
        }
      } else {
        // Square or rounded square
        const half = safeRadius;
        const cornerR = shape === "rounded" ? 115 : 8;
        const innerHalf = half - cornerR;

        // First clamp against outer box
        if (rx > half) {
          const ov = rx - half;
          maxOverflow = Math.max(maxOverflow, ov);
          pushX -= ov;
        } else if (rx < -half) {
          const ov = -half - rx;
          maxOverflow = Math.max(maxOverflow, ov);
          pushX += ov;
        }
        if (ry > half) {
          const ov = ry - half;
          maxOverflow = Math.max(maxOverflow, ov);
          pushY -= ov;
        } else if (ry < -half) {
          const ov = -half - ry;
          maxOverflow = Math.max(maxOverflow, ov);
          pushY += ov;
        }

        // Rounded corner arc check
        if (Math.abs(rx) > innerHalf && Math.abs(ry) > innerHalf) {
          const dx = Math.abs(rx) - innerHalf;
          const dy = Math.abs(ry) - innerHalf;
          const dist = Math.hypot(dx, dy);
          if (dist > cornerR && dist > 1e-6) {
            const ov = dist - cornerR;
            maxOverflow = Math.max(maxOverflow, ov);
            const sx = rx >= 0 ? 1 : -1;
            const sy = ry >= 0 ? 1 : -1;
            pushX -= (dx / dist) * ov * sx;
            pushY -= (dy / dist) * ov * sy;
          }
        }
      }
    }
  }

  return { pushX, pushY, maxOverflow };
}

function pairOverlap(
  aBoxes: ObbRect[],
  bBoxes: ObbRect[],
  gap: number,
): Vec2 | null {
  let maxLenSq = 0;
  let worstMtv: Vec2 | null = null;
  for (const ab of aBoxes) {
    for (const bb of bBoxes) {
      const mtv = satObbOverlap(ab, bb, gap);
      if (mtv) {
        const lenSq = mtv.x * mtv.x + mtv.y * mtv.y;
        if (lenSq > maxLenSq) {
          maxLenSq = lenSq;
          worstMtv = mtv;
        }
      }
    }
  }
  return worstMtv;
}

/**
 * Generates collision-free placements for all symbols on a single card,
 * accounting for BOTH image boxes AND rotated caption boxes + gaps!
 */
export function computeCardLayout(
  cardIndex: number,
  symbolIndices: number[],
  symbols: SymbolItem[],
  settings: DobbleSettings,
  overrides: Record<string, SlotOverride>,
): PlacedSymbol[] {
  const n = symbolIndices.length;
  const rng = createRng(settings.seed * 7919 + cardIndex * 104729 + n * 31);

  // Border + edge padding in normalized 1000x1000 card units
  // Card outer radius = 475; border stroke eats into radius
  const borderUnits = settings.borderEnabled ? settings.borderWidthMm * 6.5 : 4;
  const safeRadius = Math.max(330, 472 - borderUnits - settings.edgePadding);
  const gap = settings.symbolGap;

  // Base symbol size heuristic per card density (refined automatically by packer)
  const baseSizeMap: Record<number, number> = {
    3: 290,
    4: 248,
    5: 222,
    6: 200,
    8: 174,
    9: 162,
    10: 152,
  };
  const baseSize = baseSizeMap[n] ?? 185;

  // Build authentic Dobble varied scales
  const varStrength = settings.sizeVariation / 100;
  const scales: number[] = [];
  for (let i = 0; i < n; i++) {
    const t = n === 1 ? 0.5 : i / (n - 1); // 0..1 spread
    // Range ~0.72 to ~1.30 at 100% variation
    const spread = 0.74 + t * 0.56;
    scales.push(1 + (spread - 1) * varStrength);
  }
  // Fisher-Yates shuffle scales
  for (let i = scales.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [scales[i], scales[j]] = [scales[j], scales[i]];
  }

  // Initial positions: center + concentric ring(s)
  const hasCenter = n >= 5;
  const ringCount = hasCenter ? n - 1 : n;
  const startAngle = rng() * Math.PI * 2;

  // Shuffle slot order so largest symbol isn't always in center
  const slotOrder = Array.from({ length: n }, (_, i) => i);
  for (let i = slotOrder.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [slotOrder[i], slotOrder[j]] = [slotOrder[j], slotOrder[i]];
  }

  const items: PackingItem[] = symbolIndices.map((symIdx, slotIdx) => {
    const sym = symbols[symIdx];
    const orderPos = slotOrder[slotIdx];

    let x = 500;
    let y = 500;
    if (hasCenter && orderPos === 0) {
      const jitterR = settings.layoutMode === "organic" ? rng() * 35 : 0;
      const jitterA = rng() * Math.PI * 2;
      x = 500 + Math.cos(jitterA) * jitterR;
      y = 500 + Math.sin(jitterA) * jitterR;
    } else {
      const ringIdx = hasCenter ? orderPos - 1 : orderPos;
      const angleStep = (Math.PI * 2) / ringCount;
      const angleJitter = settings.layoutMode === "organic" ? (rng() - 0.5) * angleStep * 0.28 : 0;
      const angle = startAngle + ringIdx * angleStep + angleJitter;
      const radiusFactor = n <= 4 ? 0.49 : n <= 6 ? 0.58 : 0.63;
      const radiusJitter = settings.layoutMode === "organic" ? (rng() - 0.5) * 0.08 : 0;
      const r = safeRadius * (radiusFactor + radiusJitter);
      x = 500 + Math.cos(angle) * r;
      y = 500 + Math.sin(angle) * r;
    }

    let rotation = 0;
    if (settings.rotationMode === "full") {
      rotation = Math.round(rng() * 360);
    } else if (settings.rotationMode === "limited") {
      const maxD = settings.rotationMaxDeg || 45;
      rotation = Math.round((rng() * 2 - 1) * maxD);
    } else if (settings.rotationMode === "step45") {
      rotation = Math.floor(rng() * 8) * 45;
    } else if (settings.rotationMode === "step90") {
      rotation = Math.floor(rng() * 4) * 90;
    }

    const isTextOnly = sym ? sym.kind === "text" : false;
    const rawCaption = sym && sym.kind === "image" ? sym.caption.trim() : "";
    const hasCaption = !isTextOnly && settings.caption.enabled && rawCaption.length > 0;
    const capFontSize = settings.caption.fontSize;
    const padX = settings.caption.pillBackground ? 20 : 6;
    const padY = settings.caption.pillBackground ? 12 : 4;
    const rawCapW = hasCaption ? estimateTextWidth(rawCaption, capFontSize, settings.caption.bold) + padX : 0;
    const rawCapH = hasCaption ? capFontSize * 1.15 + padY : 0;
    const aspect = sym
      ? sym.kind === "text"
        ? Math.min(1.75, Math.max(0.9, estimateTextWidth(sym.caption || `#${symIdx + 1}`, 34, true) / 56))
        : sym.crop.shape === "free"
          ? Math.max(0.58, Math.min(1.7, sym.crop.aspectRatio || 1))
          : 1
      : 1;

    return {
      slotIndex: slotIdx,
      symbolIndex: symIdx,
      x,
      y,
      baseScale: scales[slotIdx],
      rotation,
      aspect,
      isTextOnly,
      hasCaption,
      captionText: rawCaption,
      rawCapW,
      rawCapH,
      rawCapGap: settings.caption.gap,
    };
  });

  // Collision-free relaxation with adaptive global scale fitting
  let globalScale = 1.06;
  const minScale = 0.42;

  const relax = (scale: number, iterations: number): boolean => {
    for (let iter = 0; iter < iterations; iter++) {
      let maxViolation = 0;

      // Build current boxes
      const allBoxes = items.map((it) => {
        const b = buildItemBoxes(it, scale, baseSize);
        return b.capBox ? [b.imgBox, b.capBox] : [b.imgBox];
      });

      // Pairwise SAT repulsion
      for (let i = 0; i < items.length; i++) {
        for (let j = i + 1; j < items.length; j++) {
          const mtv = pairOverlap(allBoxes[i], allBoxes[j], gap);
          if (mtv) {
            const len = Math.hypot(mtv.x, mtv.y);
            if (len > maxViolation) maxViolation = len;
            // Push apart (add slight extra nudge to clear cleanly)
            const factor = 0.54;
            items[i].x += mtv.x * factor;
            items[i].y += mtv.y * factor;
            items[j].x -= mtv.x * factor;
            items[j].y -= mtv.y * factor;
          }
        }
      }

      // Gentle pull toward center in organic mode to eliminate ugly holes
      if (settings.layoutMode === "organic" && iter < iterations * 0.45) {
        for (const it of items) {
          it.x += (500 - it.x) * 0.015;
          it.y += (500 - it.y) * 0.015;
        }
      }

      // Boundary containment (both image AND rotated caption corners!)
      for (let i = 0; i < items.length; i++) {
        const b = buildItemBoxes(items[i], scale, baseSize);
        const list = b.capBox ? [b.imgBox, b.capBox] : [b.imgBox];
        const bp = boundaryPush(list, settings.cardShape, safeRadius);
        if (bp.maxOverflow > maxViolation) maxViolation = bp.maxOverflow;
        if (bp.pushX !== 0 || bp.pushY !== 0) {
          items[i].x += bp.pushX * 0.72;
          items[i].y += bp.pushY * 0.72;
        }
      }

      if (maxViolation < 0.75) {
        return true;
      }
    }

    // Final exact verification pass
    const finalBoxes = items.map((it) => {
      const b = buildItemBoxes(it, scale, baseSize);
      return b.capBox ? [b.imgBox, b.capBox] : [b.imgBox];
    });
    for (let i = 0; i < items.length; i++) {
      const bp = boundaryPush(finalBoxes[i], settings.cardShape, safeRadius);
      if (bp.maxOverflow > 1.5) return false;
      for (let j = i + 1; j < items.length; j++) {
        if (pairOverlap(finalBoxes[i], finalBoxes[j], Math.max(0, gap - 1))) {
          return false;
        }
      }
    }
    return true;
  };

  // Fit without overlaps: decrease scale gradually if tight (e.g., 10 symbols + long captions)
  while (globalScale > minScale) {
    const ok = relax(globalScale, 55);
    if (ok) break;
    globalScale *= 0.92;
  }

  // Build final PlacedSymbol output + apply any non-destructive manual user overrides
  return items.map((it) => {
    const key = `${cardIndex}-${it.slotIndex}`;
    const ov = overrides[key];
    const effectiveScale = ov ? globalScale * ov.scaleMult : globalScale;
    const effectiveRot = ov ? (it.rotation + ov.rotOffset) % 360 : it.rotation;
    const effectiveX = ov ? it.x + ov.dx : it.x;
    const effectiveY = ov ? it.y + ov.dy : it.y;

    const tempItem: PackingItem = {
      ...it,
      x: effectiveX,
      y: effectiveY,
      rotation: effectiveRot,
    };
    const built = buildItemBoxes(tempItem, effectiveScale, baseSize);
    const s = it.baseScale * effectiveScale;
    const capScale = Math.max(0.72, Math.min(1.25, s));

    return {
      slotIndex: it.slotIndex,
      symbolIndex: it.symbolIndex,
      x: effectiveX,
      y: effectiveY,
      imgW: built.imgW,
      imgH: built.imgH,
      scale: s,
      rotation: effectiveRot,
      hasCaption: it.hasCaption,
      captionText: it.captionText,
      captionFontSize: settings.caption.fontSize * capScale,
      captionGap: built.capGap,
      captionW: built.capW,
      captionH: built.capH,
      isOverridden: Boolean(ov),
    };
  });
}

/**
 * Helper for automated tests: counts collisions and boundary overflows in a computed layout.
 */
export function inspectLayoutCollisions(
  placements: PlacedSymbol[],
  shape: CardShape,
  safeRadius: number,
  gap = 0,
): { overlaps: number; overflows: number } {
  const boxesList = placements.map((p) => {
    const rad = (p.rotation * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const imgBox: ObbRect = { cx: p.x, cy: p.y, hw: p.imgW * 0.5, hh: p.imgH * 0.5, cos, sin };
    if (!p.hasCaption) return [imgBox];
    const localY = p.imgH * 0.5 + p.captionGap + p.captionH * 0.5;
    const capBox: ObbRect = {
      cx: p.x - sin * localY,
      cy: p.y + cos * localY,
      hw: p.captionW * 0.5,
      hh: p.captionH * 0.5,
      cos,
      sin,
    };
    return [imgBox, capBox];
  });

  let overlaps = 0;
  let overflows = 0;
  for (let i = 0; i < boxesList.length; i++) {
    const bp = boundaryPush(boxesList[i], shape, safeRadius);
    if (bp.maxOverflow > 2) overflows++;
    for (let j = i + 1; j < boxesList.length; j++) {
      if (pairOverlap(boxesList[i], boxesList[j], gap)) overlaps++;
    }
  }
  return { overlaps, overflows };
}
