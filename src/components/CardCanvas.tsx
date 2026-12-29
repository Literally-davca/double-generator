import { useRef } from "react";
import type {
  DetailSide,
  DobbleSettings,
  Language,
  PlacedSymbol,
  SlotOverride,
  SymbolItem,
} from "../types/dobble";
import { computeSheetGeometry } from "../lib/sheetLayout";
import { translate } from "../lib/i18n";
import { BackCardSvg, CardSvg } from "./CardSvg";
import { ICONS, MdiIcon } from "./icons";

export interface CardCanvasProps {
  lang: Language;
  cardIndex: number;
  totalCards: number;
  symbolIndices: number[];
  symbols: SymbolItem[];
  settings: DobbleSettings;
  overrides: Record<string, SlotOverride>;
  detailSide: DetailSide;
  zoom: number;
  selectedSlot: number | null;
  onSelectCard: (nextIndex: number) => void;
  onSelectSlot: (slotIndex: number | null, symbolIndex?: number) => void;
  onUpdateSlotOverride: (
    cardIndex: number,
    slotIndex: number,
    override: SlotOverride,
    recordHistory?: boolean,
  ) => void;
  onUpdateBackside: (patch: Partial<DobbleSettings["backside"]>, recordHistory?: boolean) => void;
}

export function CardCanvas({
  lang,
  cardIndex,
  totalCards,
  symbolIndices,
  symbols,
  settings,
  overrides,
  detailSide,
  zoom,
  selectedSlot,
  onSelectCard,
  onSelectSlot,
  onUpdateSlotOverride,
  onUpdateBackside,
}: CardCanvasProps) {
  const t = (key: Parameters<typeof translate>[1]) => translate(lang, key);
  const geom = computeSheetGeometry(settings.print);
  const dragRef = useRef<{
    slotIndex: number;
    startX: number;
    startY: number;
    origOverride: SlotOverride;
    scaleToViewBox: number;
    moved: boolean;
  } | null>(null);

  const z = zoom / 100;
  const showFront = detailSide !== "back";
  const showBack = settings.backside.enabled && detailSide !== "front";
  const bothVisible = showFront && showBack;
  const frontSizePx = Math.round((bothVisible ? 290 : 360) * z);
  const backSizePx = Math.round((bothVisible ? 348 : 432) * z); // 1200/1000 ratio so nominal front radius matches visually!

  const handlePointerDownSymbol = (
    e: React.PointerEvent<SVGGElement>,
    slotIndex: number,
    symbolIndex: number,
    _placement: PlacedSymbol,
  ) => {
    e.stopPropagation();
    const svgEl = e.currentTarget.ownerSVGElement;
    if (!svgEl) return;
    const rect = svgEl.getBoundingClientRect();
    const key = `${cardIndex}-${slotIndex}`;
    const current = overrides[key] || { dx: 0, dy: 0, scaleMult: 1, rotOffset: 0 };

    onSelectSlot(slotIndex, symbolIndex);

    dragRef.current = {
      slotIndex,
      startX: e.clientX,
      startY: e.clientY,
      origOverride: { ...current },
      scaleToViewBox: 1000 / Math.max(1, rect.width),
      moved: false,
    };

    const onMove = (ev: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      const dx = Math.round(d.origOverride.dx + (ev.clientX - d.startX) * d.scaleToViewBox);
      const dy = Math.round(d.origOverride.dy + (ev.clientY - d.startY) * d.scaleToViewBox);
      d.moved = true;
      onUpdateSlotOverride(
        cardIndex,
        d.slotIndex,
        { ...d.origOverride, dx, dy },
        false,
      );
    };

    const onUp = (ev: PointerEvent) => {
      const d = dragRef.current;
      if (d && d.moved) {
        const dx = Math.round(d.origOverride.dx + (ev.clientX - d.startX) * d.scaleToViewBox);
        const dy = Math.round(d.origOverride.dy + (ev.clientY - d.startY) * d.scaleToViewBox);
        onUpdateSlotOverride(
          cardIndex,
          d.slotIndex,
          { ...d.origOverride, dx, dy },
          true,
        );
      }
      dragRef.current = null;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const handlePointerDownBackImage = (e: React.PointerEvent<SVGGElement>) => {
    e.stopPropagation();
    const svgEl = e.currentTarget.ownerSVGElement;
    if (!svgEl) return;
    const rect = svgEl.getBoundingClientRect();
    // ViewBox is 1200x1200, frontR = 475 -> 1% offset = 4.75 viewBox units
    const viewBoxPerPx = 1200 / Math.max(1, rect.width);
    const startX = e.clientX;
    const startY = e.clientY;
    const origX = settings.backside.imageOffsetX ?? 0;
    const origY = settings.backside.imageOffsetY ?? 0;
    let moved = false;

    const computeNext = (clientX: number, clientY: number) => {
      const dxPct = Math.round(((clientX - startX) * viewBoxPerPx) / 4.75);
      const dyPct = Math.round(((clientY - startY) * viewBoxPerPx) / 4.75);
      return {
        imageOffsetX: Math.max(-60, Math.min(60, origX + dxPct)),
        imageOffsetY: Math.max(-60, Math.min(60, origY + dyPct)),
      };
    };

    const onMove = (ev: PointerEvent) => {
      moved = true;
      onUpdateBackside(computeNext(ev.clientX, ev.clientY), false);
    };

    const onUp = (ev: PointerEvent) => {
      if (moved) {
        onUpdateBackside(computeNext(ev.clientX, ev.clientY), true);
      }
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  return (
    <div
      className="my-auto flex w-full flex-col items-center py-3"
      onClick={() => onSelectSlot(null)}
    >
      {/* Card Prev / Next Stepper */}
      <div className="mb-4 flex items-center gap-2 rounded-full border border-line bg-surface px-2 py-1 shadow-2xs">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onSelectCard((cardIndex - 1 + totalCards) % totalCards);
          }}
          className="flex h-7 w-7 items-center justify-center rounded-full text-fg-secondary hover:bg-surface-muted hover:text-fg"
          aria-label="Previous card"
        >
          <MdiIcon path={ICONS.chevronLeft} size={18} />
        </button>
        <span className="min-w-28 text-center text-xs font-semibold text-fg tabular-nums">
          {t("cardLabel")} #{cardIndex + 1} / {totalCards}
        </span>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onSelectCard((cardIndex + 1) % totalCards);
          }}
          className="flex h-7 w-7 items-center justify-center rounded-full text-fg-secondary hover:bg-surface-muted hover:text-fg"
          aria-label="Next card"
        >
          <MdiIcon path={ICONS.chevronRight} size={18} />
        </button>
      </div>

      {/* Front & Back Cards Stage */}
      <div className="flex flex-wrap items-center justify-center gap-7">
        {showFront && (
          <div className="flex flex-col items-center gap-2.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-fg-muted">
              <span>{t("frontSide")}</span>
              <span className="rounded-full border border-line bg-surface px-2 py-0.5 text-[11px] font-semibold text-fg-secondary tabular-nums">
                {geom.cardSizeMm} mm
              </span>
            </div>
            <div
              className="drop-shadow-[0_12px_28px_rgba(15,23,42,0.10)]"
              onClick={(e) => e.stopPropagation()}
            >
              <CardSvg
                cardIndex={cardIndex}
                symbolIndices={symbolIndices}
                symbols={symbols}
                settings={settings}
                overrides={overrides}
                sizePx={frontSizePx}
                interactive
                selectedSlot={selectedSlot}
                onPointerDownSymbol={handlePointerDownSymbol}
              />
            </div>
          </div>
        )}

        {showBack && (
          <div className="flex flex-col items-center gap-2.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-fg-muted">
              <span>{t("backSide")}</span>
              <span className="rounded-full border border-line bg-surface px-2 py-0.5 text-[11px] font-semibold text-fg-secondary tabular-nums">
                {settings.backside.motifScale}% · {settings.backside.bleedMm >= 0 ? "+" : ""}
                {settings.backside.bleedMm} mm
              </span>
            </div>
            <div
              className="drop-shadow-[0_12px_28px_rgba(15,23,42,0.10)]"
              onClick={(e) => e.stopPropagation()}
            >
              <BackCardSvg
                settings={settings}
                sizePx={backSizePx}
                cardSizeMm={geom.cardSizeMm}
                interactiveImage
                onPointerDownBackImage={handlePointerDownBackImage}
              />
            </div>
          </div>
        )}
      </div>

      {/* Interactive Tip Pill */}
      <div className="mt-6 inline-flex items-center gap-2 rounded-full border border-line bg-surface px-4 py-1.5 text-xs text-fg-secondary shadow-2xs">
        <MdiIcon path={ICONS.autoFix} size={15} className="text-primary" />
        <span>{t("dragHint")}</span>
      </div>
    </div>
  );
}
