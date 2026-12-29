import type { DobbleSettings, Language, SlotOverride, SymbolItem } from "../types/dobble";
import { computeSheetGeometry, mirrorSlotForDuplex } from "../lib/sheetLayout";
import { translate } from "../lib/i18n";
import { BackCardSvg, CardSvg } from "./CardSvg";

export interface SheetsViewProps {
  lang: Language;
  deck: number[][];
  symbols: SymbolItem[];
  settings: DobbleSettings;
  overrides: Record<string, SlotOverride>;
  zoom: number;
  onSelectCard: (cardIndex: number) => void;
}

export function SheetsView({
  lang,
  deck,
  symbols,
  settings,
  overrides,
  zoom,
  onSelectCard,
}: SheetsViewProps) {
  const t = (key: Parameters<typeof translate>[1]) => translate(lang, key);
  const geom = computeSheetGeometry(settings.print);
  const totalSheets = Math.ceil(deck.length / geom.perPage);
  const scalePxPerMm = 2.75 * (zoom / 100);
  const paperW = Math.round(geom.paper.widthMm * scalePxPerMm);
  const paperH = Math.round(geom.paper.heightMm * scalePxPerMm);
  const cardPx = Math.round(geom.cardSizeMm * scalePxPerMm);
  const backSvgPx = Math.round(cardPx * 1.2); // 1200/1000 viewBox scale

  return (
    <div className="flex w-full flex-col items-center gap-7 pb-10 pt-2">
      <div className="flex flex-wrap items-center justify-center gap-2 rounded-full border border-line bg-surface px-4 py-1.5 text-xs font-medium text-fg-secondary shadow-2xs">
        <span>{geom.paper.label}</span>
        <span>·</span>
        <span className="tabular-nums">
          {geom.perPage} {lang === "cs" ? "karet/arch" : "cards/sheet"} ({geom.cardSizeMm} mm)
        </span>
        <span>·</span>
        <span className="tabular-nums">
          {totalSheets} {lang === "cs" ? "předních" : "front"}
          {settings.backside.enabled
            ? ` + ${totalSheets} ${lang === "cs" ? "zadních listů" : "back sheets"}`
            : ""}
        </span>
      </div>

      {Array.from({ length: totalSheets }, (_, sheetIdx) => {
        const start = sheetIdx * geom.perPage;
        const count = Math.min(geom.perPage, deck.length - start);

        return (
          <div key={sheetIdx} className="flex flex-col items-center gap-6">
            {/* FRONT SHEET */}
            <div className="flex flex-col items-center gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-fg-secondary">
                <span>
                  {t("sheetLabel")} {sheetIdx + 1} / {totalSheets} — {t("frontSide")}
                </span>
                <span className="rounded-full border border-line bg-surface px-2 py-0.5 text-[11px] text-fg-muted">
                  #{start + 1}–#{start + count}
                </span>
              </div>

              <div
                className="relative overflow-hidden rounded border border-line bg-white shadow-[0_8px_28px_rgba(15,23,42,0.08)]"
                style={{ width: paperW, height: paperH }}
              >
                {Array.from({ length: count }, (_, i) => {
                  const cardIdx = start + i;
                  const slot = geom.slots[i];
                  const left = slot.xMm * scalePxPerMm;
                  const top = slot.yMm * scalePxPerMm;

                  return (
                    <div
                      key={cardIdx}
                      onClick={() => onSelectCard(cardIdx)}
                      title={`${t("cardLabel")} #${cardIdx + 1}`}
                      className="absolute cursor-pointer transition-transform hover:scale-[1.015]"
                      style={{ left, top, width: cardPx, height: cardPx }}
                    >
                      <CardSvg
                        cardIndex={cardIdx}
                        symbolIndices={deck[cardIdx]}
                        symbols={symbols}
                        settings={settings}
                        overrides={overrides}
                        sizePx={cardPx}
                      />
                      {settings.print.showCropMarks && (
                        <>
                          <span className="pointer-events-none absolute -left-2 top-0 h-px w-1.5 bg-fg-muted/50" />
                          <span className="pointer-events-none absolute left-0 -top-2 h-1.5 w-px bg-fg-muted/50" />
                          <span className="pointer-events-none absolute -right-2 top-0 h-px w-1.5 bg-fg-muted/50" />
                          <span className="pointer-events-none absolute right-0 -top-2 h-1.5 w-px bg-fg-muted/50" />
                          <span className="pointer-events-none absolute -left-2 bottom-0 h-px w-1.5 bg-fg-muted/50" />
                          <span className="pointer-events-none absolute left-0 -bottom-2 h-1.5 w-px bg-fg-muted/50" />
                          <span className="pointer-events-none absolute -right-2 bottom-0 h-px w-1.5 bg-fg-muted/50" />
                          <span className="pointer-events-none absolute right-0 -bottom-2 h-1.5 w-px bg-fg-muted/50" />
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* MIRRORED BACK SHEET */}
            {settings.backside.enabled && (
              <div className="flex flex-col items-center gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-fg-secondary">
                  <span>
                    {t("sheetLabel")} {sheetIdx + 1} / {totalSheets} — {t("backSide")} (
                    {settings.backside.duplexEdge === "long" ? t("longEdge") : t("shortEdge")})
                  </span>
                  <span className="rounded-full border border-accent-selected bg-accent-tint px-2 py-0.5 text-[11px] font-semibold text-primary">
                    Bleed {settings.backside.bleedMm >= 0 ? "+" : ""}
                    {settings.backside.bleedMm} mm
                  </span>
                </div>

                <div
                  className="relative overflow-hidden rounded border border-line bg-white shadow-[0_8px_28px_rgba(15,23,42,0.08)]"
                  style={{ width: paperW, height: paperH }}
                >
                  {Array.from({ length: count }, (_, i) => {
                    const slot = geom.slots[i];
                    const mirrored = mirrorSlotForDuplex(
                      slot,
                      geom.paper,
                      settings.backside.duplexEdge,
                      settings.backside.offsetXMm,
                      settings.backside.offsetYMm,
                    );
                    const cx = (mirrored.xMm + geom.cardSizeMm / 2) * scalePxPerMm;
                    const cy = (mirrored.yMm + geom.cardSizeMm / 2) * scalePxPerMm;

                    return (
                      <div
                        key={i}
                        className="pointer-events-none absolute"
                        style={{
                          left: cx - backSvgPx / 2,
                          top: cy - backSvgPx / 2,
                          width: backSvgPx,
                          height: backSvgPx,
                        }}
                      >
                        <BackCardSvg
                          settings={settings}
                          sizePx={backSvgPx}
                          cardSizeMm={geom.cardSizeMm}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
