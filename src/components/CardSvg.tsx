import { useId, useMemo } from "react";
import type {
  CardShape,
  DobbleSettings,
  PlacedSymbol,
  SlotOverride,
  SymbolItem,
} from "../types/dobble";
import { computeCardLayout } from "../lib/packing";
import { TEXT_SYMBOL_PALETTE } from "../lib/cardRenderer";

export interface CardSvgProps {
  cardIndex: number;
  symbolIndices: number[];
  symbols: SymbolItem[];
  settings: DobbleSettings;
  overrides: Record<string, SlotOverride>;
  sizePx: number;
  interactive?: boolean;
  selectedSlot?: number | null;
  highlightSymbolIndex?: number | null;
  onPointerDownSymbol?: (
    e: React.PointerEvent<SVGGElement>,
    slotIndex: number,
    symbolIndex: number,
    placement: PlacedSymbol,
  ) => void;
  onClickSymbol?: (symbolIndex: number) => void;
}

function renderCardShapeEl(
  shape: CardShape,
  cx: number,
  cy: number,
  r: number,
  props: React.SVGProps<SVGCircleElement & SVGRectElement>,
) {
  if (shape === "circle") {
    return <circle cx={cx} cy={cy} r={r} {...props} />;
  }
  const rx = shape === "rounded" ? r * 0.24 : r * 0.025;
  return (
    <rect
      x={cx - r}
      y={cy - r}
      width={r * 2}
      height={r * 2}
      rx={rx}
      {...props}
    />
  );
}

export function CardSvg({
  cardIndex,
  symbolIndices,
  symbols,
  settings,
  overrides,
  sizePx,
  interactive = false,
  selectedSlot = null,
  highlightSymbolIndex = null,
  onPointerDownSymbol,
  onClickSymbol,
}: CardSvgProps) {
  const uid = useId().replace(/:/g, "");
  const clipId = `front-clip-${uid}`;

  const placements = useMemo(
    () => computeCardLayout(cardIndex, symbolIndices, symbols, settings, overrides),
    [cardIndex, symbolIndices, symbols, settings, overrides],
  );

  const borderColor =
    settings.borderEnabled && settings.borderColors.length > 0
      ? settings.borderColors[cardIndex % settings.borderColors.length]
      : "rgba(100, 116, 139, 0.35)";
  const strokeWidth = settings.borderEnabled ? Math.max(3, settings.borderWidthMm * 9.5) : 3;

  return (
    <svg
      width={sizePx}
      height={sizePx}
      viewBox="0 0 1000 1000"
      className="block select-none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <clipPath id={clipId}>
          {renderCardShapeEl(settings.cardShape, 500, 500, 472, {})}
        </clipPath>
      </defs>

      {/* Card background */}
      {renderCardShapeEl(settings.cardShape, 500, 500, 475, {
        fill: settings.cardBgColor || "#ffffff",
      })}

      {/* Clipped Symbols */}
      <g clipPath={`url(#${clipId})`}>
        {placements.map((p) => {
          const sym = symbols[p.symbolIndex];
          const isSelected = interactive && selectedSlot === p.slotIndex;
          const isHighlighted = highlightSymbolIndex !== null && highlightSymbolIndex === p.symbolIndex;
          const imgSrc = sym?.croppedDataUrl || sym?.imageDataUrl;
          const totalBoxH = p.hasCaption ? p.imgH + p.captionGap + p.captionH : p.imgH;

          return (
            <g
              key={p.slotIndex}
              transform={`translate(${p.x.toFixed(1)}, ${p.y.toFixed(1)}) rotate(${p.rotation.toFixed(1)})`}
              className={
                interactive
                  ? "cursor-grab active:cursor-grabbing"
                  : onClickSymbol
                    ? "cursor-pointer"
                    : undefined
              }
              onPointerDown={
                interactive && onPointerDownSymbol
                  ? (e) => onPointerDownSymbol(e, p.slotIndex, p.symbolIndex, p)
                  : undefined
              }
              onClick={onClickSymbol ? () => onClickSymbol(p.symbolIndex) : undefined}
            >
              {/* Selection outline in interactive editor */}
              {isSelected && (
                <rect
                  x={-Math.max(p.imgW, p.captionW) / 2 - 14}
                  y={-p.imgH / 2 - 14}
                  width={Math.max(p.imgW, p.captionW) + 28}
                  height={totalBoxH + 28}
                  rx={24}
                  fill="rgba(37, 99, 235, 0.06)"
                  stroke="#2563eb"
                  strokeWidth={5}
                  strokeDasharray="14 9"
                />
              )}

              {/* Highlight halo in Grid view */}
              {isHighlighted && (
                <circle
                  cx={0}
                  cy={0}
                  r={Math.max(p.imgW, p.imgH) * 0.56 + 18}
                  fill="rgba(37, 99, 235, 0.14)"
                  stroke="#2563eb"
                  strokeWidth={7}
                />
              )}

              {!sym ? (
                /* Numbered placeholder for incomplete deck */
                <>
                  <circle
                    cx={0}
                    cy={0}
                    r={Math.min(p.imgW, p.imgH) * 0.44}
                    fill="#f1f5f9"
                    stroke="#94a3b8"
                    strokeWidth={5}
                    strokeDasharray="14 10"
                  />
                  <text
                    x={0}
                    y={0}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fill="#64748b"
                    fontSize={Math.round(Math.min(p.imgW, p.imgH) * 0.34)}
                    fontWeight={700}
                  >
                    #{p.symbolIndex + 1}
                  </text>
                </>
              ) : sym.kind === "text" ? (
                <text
                  x={0}
                  y={0}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fill={
                    sym.textColor ||
                    (settings.textSymbolColorMode === "colorful"
                      ? TEXT_SYMBOL_PALETTE[(p.symbolIndex + cardIndex) % TEXT_SYMBOL_PALETTE.length]
                      : settings.textSymbolColor)
                  }
                  fontFamily={settings.textSymbolFont || "Inter, sans-serif"}
                  fontSize={Math.max(
                    26,
                    Math.min(
                      Math.round(p.imgH * 0.48),
                      Math.round((p.imgW * 1.45) / Math.max(2, (sym.caption || "#").length)),
                    ),
                  )}
                  fontWeight={700}
                >
                  {sym.caption.trim() || `#${p.symbolIndex + 1}`}
                </text>
              ) : (
                <>
                  {imgSrc && (
                    <image
                      href={imgSrc}
                      x={-p.imgW / 2}
                      y={-p.imgH / 2}
                      width={p.imgW}
                      height={p.imgH}
                      preserveAspectRatio="xMidYMid meet"
                    />
                  )}
                  {p.hasCaption && p.captionText && (
                    <g>
                      {settings.caption.pillBackground && (
                        <rect
                          x={-p.captionW / 2}
                          y={p.imgH / 2 + p.captionGap}
                          width={p.captionW}
                          height={p.captionH}
                          rx={p.captionH * 0.36}
                          fill={settings.caption.pillColor || "rgba(255,255,255,0.94)"}
                          stroke="rgba(15, 23, 42, 0.12)"
                          strokeWidth={2.5}
                        />
                      )}
                      <text
                        x={0}
                        y={p.imgH / 2 + p.captionGap + p.captionH / 2}
                        textAnchor="middle"
                        dominantBaseline="central"
                        fill={settings.caption.color || "#1e293b"}
                        fontFamily={settings.caption.fontFamily || "Inter, sans-serif"}
                        fontSize={p.captionFontSize}
                        fontWeight={settings.caption.bold ? 700 : 500}
                      >
                        {p.captionText}
                      </text>
                    </g>
                  )}
                </>
              )}
            </g>
          );
        })}
      </g>

      {/* Border / Cut Line */}
      {renderCardShapeEl(settings.cardShape, 500, 500, 475, {
        fill: "none",
        stroke: borderColor,
        strokeWidth,
      })}
    </svg>
  );
}

export interface BackCardSvgProps {
  settings: DobbleSettings;
  sizePx: number;
  cardSizeMm: number;
  interactiveImage?: boolean;
  onPointerDownBackImage?: (e: React.PointerEvent<SVGGElement>) => void;
}

/**
 * Renders the card back with exact physical bleed scaling relative to cardSizeMm,
 * full 1:1 image controls (fit, offset, rotation, flip, radius, frame, opacity),
 * text placement & optional pill, and dashed nominal cutline.
 */
export function BackCardSvg({
  settings,
  sizePx,
  cardSizeMm,
  interactiveImage = false,
  onPointerDownBackImage,
}: BackCardSvgProps) {
  const uid = useId().replace(/:/g, "");
  const clipId = `back-clip-${uid}`;
  const imgClipId = `back-img-clip-${uid}`;
  const patId = `back-pat-${uid}`;
  const back = settings.backside;

  // ViewBox is 1200x1200 centered at (600, 600); nominal front card radius = 475
  const unitsPerMm = 950 / Math.max(30, cardSizeMm);
  const frontR = 475;
  const bleedUnits = back.bleedMm * unitsPerMm;
  const backR = Math.max(260, Math.min(585, frontR + bleedUnits));

  const motifScale = back.motifScale / 100;
  const imgSrc = back.croppedImageDataUrl || back.imageDataUrl;
  const showImage = (back.mode === "image" || back.mode === "both") && Boolean(imgSrc);
  const showText = (back.mode === "text" || back.mode === "both") && back.text.trim().length > 0;
  const textPos = back.textPosition || "below";

  // Image box geometry in 1200x1200 coordinates
  const imgAspect =
    back.imageCrop?.shape === "free"
      ? Math.max(0.5, Math.min(2, back.imageCrop.aspectRatio || 1))
      : 1;
  const coverBox = backR * 2 * Math.max(1, motifScale);
  const containBox = frontR * 1.44 * motifScale;
  const imgW =
    back.imageFit === "cover"
      ? coverBox
      : imgAspect >= 1
        ? containBox
        : containBox * imgAspect;
  const imgH =
    back.imageFit === "cover"
      ? coverBox
      : imgAspect >= 1
        ? containBox / imgAspect
        : containBox;

  const autoShiftY =
    showText && back.imageFit !== "cover"
      ? textPos === "below"
        ? -frontR * 0.14 * Math.min(1.1, motifScale)
        : textPos === "above"
          ? frontR * 0.14 * Math.min(1.1, motifScale)
          : 0
      : 0;
  const imgCx = 600 + ((back.imageOffsetX || 0) / 100) * frontR;
  const imgCy = 600 + autoShiftY + ((back.imageOffsetY || 0) / 100) * frontR;
  const imgRx =
    back.imageFit === "cover"
      ? 0
      : ((back.imageRadius || 0) / 100) * (Math.min(imgW, imgH) * 0.5);
  const imgOpacity = Math.max(0.1, Math.min(1, (back.imageOpacity ?? 100) / 100));
  const flipX = back.imageFlipH ? -1 : 1;
  const flipY = back.imageFlipV ? -1 : 1;
  const imgRot = back.imageRotation || 0;

  const textFontSize = Math.max(26, Math.round(frontR * 0.22 * Math.min(1.25, motifScale)));
  const textY = !showImage
    ? 600
    : textPos === "below"
      ? 600 + frontR * 0.52
      : textPos === "above"
        ? 600 - frontR * 0.52
        : 600;
  const trimmedText = back.text.trim();
  const estPillW = Math.min(frontR * 1.7, trimmedText.length * textFontSize * 0.66 + textFontSize * 1.3);
  const estPillH = textFontSize * 1.64;

  return (
    <svg
      width={sizePx}
      height={sizePx}
      viewBox="0 0 1200 1200"
      className="block select-none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <clipPath id={clipId}>
          {renderCardShapeEl(settings.cardShape, 600, 600, backR, {})}
        </clipPath>
        {imgRx > 0.5 && (
          <clipPath id={imgClipId}>
            <rect
              x={-imgW / 2}
              y={-imgH / 2}
              width={imgW}
              height={imgH}
              rx={imgRx}
              ry={imgRx}
            />
          </clipPath>
        )}
        {back.pattern === "dots" && (
          <pattern id={patId} width="64" height="64" patternUnits="userSpaceOnUse">
            <circle cx="32" cy="32" r="8" fill={back.patternColor || "rgba(37,99,235,0.14)"} />
          </pattern>
        )}
        {back.pattern === "rings" && (
          <pattern id={patId} width="96" height="96" patternUnits="userSpaceOnUse">
            <circle
              cx="48"
              cy="48"
              r="32"
              fill="none"
              stroke={back.patternColor || "rgba(37,99,235,0.14)"}
              strokeWidth="5"
            />
          </pattern>
        )}
        {back.pattern === "grid" && (
          <pattern id={patId} width="64" height="64" patternUnits="userSpaceOnUse">
            <path
              d="M 64 0 L 0 0 0 64"
              fill="none"
              stroke={back.patternColor || "rgba(37,99,235,0.14)"}
              strokeWidth="4"
            />
          </pattern>
        )}
      </defs>

      {/* Bleed background shape */}
      {renderCardShapeEl(settings.cardShape, 600, 600, backR, {
        fill: back.bgColor || "#eaf1fb",
      })}

      <g clipPath={`url(#${clipId})`}>
        {back.pattern !== "none" &&
          renderCardShapeEl(settings.cardShape, 600, 600, backR, {
            fill: `url(#${patId})`,
          })}

        {showImage && imgSrc && (
          <g
            transform={`translate(${imgCx.toFixed(1)}, ${imgCy.toFixed(1)}) rotate(${imgRot}) scale(${flipX}, ${flipY})`}
            opacity={imgOpacity}
            className={interactiveImage ? "cursor-grab active:cursor-grabbing" : undefined}
            onPointerDown={interactiveImage ? onPointerDownBackImage : undefined}
          >
            <g clipPath={imgRx > 0.5 ? `url(#${imgClipId})` : undefined}>
              <image
                href={imgSrc}
                x={-imgW / 2}
                y={-imgH / 2}
                width={imgW}
                height={imgH}
                preserveAspectRatio={back.imageFit === "cover" ? "xMidYMid slice" : "xMidYMid meet"}
              />
            </g>
            {back.imageFrameEnabled && back.imageFit !== "cover" && (
              <rect
                x={-imgW / 2}
                y={-imgH / 2}
                width={imgW}
                height={imgH}
                rx={imgRx}
                ry={imgRx}
                fill="none"
                stroke={back.imageFrameColor || "#2563eb"}
                strokeWidth={Math.max(4, (back.imageFrameWidth || 3) * 3.5)}
              />
            )}
          </g>
        )}

        {showText && (
          <g className="pointer-events-none">
            {back.textPill && (
              <rect
                x={600 - estPillW / 2}
                y={textY - estPillH / 2}
                width={estPillW}
                height={estPillH}
                rx={estPillH * 0.42}
                fill="rgba(255, 255, 255, 0.92)"
                stroke="rgba(15, 23, 42, 0.12)"
                strokeWidth={3.5}
              />
            )}
            <text
              x={600}
              y={textY}
              textAnchor="middle"
              dominantBaseline="central"
              fill={back.textColor || "#1d4ed8"}
              fontFamily={back.fontFamily || "Inter, sans-serif"}
              fontSize={textFontSize}
              fontWeight={800}
              letterSpacing="3"
            >
              {trimmedText}
            </text>
          </g>
        )}
      </g>

      {/* Optional border */}
      {back.showBorder &&
        renderCardShapeEl(settings.cardShape, 600, 600, backR, {
          fill: "none",
          stroke: back.borderColor || "#2563eb",
          strokeWidth: Math.max(3, back.borderWidthMm * 9.5),
        })}

      {/* Dashed nominal front cut line so user sees bleed clearly */}
      {back.showCutline &&
        renderCardShapeEl(settings.cardShape, 600, 600, frontR, {
          fill: "none",
          stroke: "rgba(37, 99, 235, 0.5)",
          strokeWidth: 4,
          strokeDasharray: "18 12",
        })}
    </svg>
  );
}
