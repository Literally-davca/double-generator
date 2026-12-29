import type { DobbleSettings, Language, SlotOverride, SymbolItem } from "../types/dobble";
import { translate } from "../lib/i18n";
import { CardSvg } from "./CardSvg";

export interface CardsGridViewProps {
  lang: Language;
  deck: number[][];
  symbols: SymbolItem[];
  settings: DobbleSettings;
  overrides: Record<string, SlotOverride>;
  selectedSymbolIndex: number;
  zoom: number;
  onSelectCard: (cardIndex: number) => void;
}

export function CardsGridView({
  lang,
  deck,
  symbols,
  settings,
  overrides,
  selectedSymbolIndex,
  zoom,
  onSelectCard,
}: CardsGridViewProps) {
  const t = (key: Parameters<typeof translate>[1]) => translate(lang, key);
  const sym = symbols[selectedSymbolIndex];
  const cardPx = Math.round(168 * (zoom / 100));
  const matchCount = deck.filter((c) => c.includes(selectedSymbolIndex)).length;

  return (
    <div className="w-full max-w-[1160px] pb-10 pt-2">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-surface px-4 py-2.5 shadow-2xs">
        <div className="flex items-center gap-2 text-xs text-fg-secondary">
          <span>{t("gridHighlightHint")}</span>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-surface px-2.5 py-0.5 font-semibold text-primary">
            #{selectedSymbolIndex + 1} {sym?.caption || sym?.filename || ""}
          </span>
          <span className="text-fg-muted">
            ({matchCount} {lang === "cs" ? "karet" : "cards"})
          </span>
        </div>
        <span className="rounded-full border border-line bg-surface-subtle px-2.5 py-0.5 text-xs font-semibold text-fg-secondary tabular-nums">
          {deck.length} {lang === "cs" ? "karet celkem" : "total cards"}
        </span>
      </div>

      <div
        className="grid gap-4"
        style={{
          gridTemplateColumns: `repeat(auto-fill, minmax(${Math.max(150, cardPx + 28)}px, 1fr))`,
        }}
      >
        {deck.map((symIndices, idx) => {
          const contains = symIndices.includes(selectedSymbolIndex);
          return (
            <button
              key={idx}
              type="button"
              onClick={() => onSelectCard(idx)}
              className={`flex flex-col items-center gap-2 rounded-2xl border p-3 transition-all hover:-translate-y-0.5 hover:shadow-md ${
                contains
                  ? "border-primary bg-accent-tint shadow-[0_0_0_2px_rgba(37,99,235,0.14)]"
                  : "border-line bg-surface hover:border-line-strong"
              }`}
            >
              <CardSvg
                cardIndex={idx}
                symbolIndices={symIndices}
                symbols={symbols}
                settings={settings}
                overrides={overrides}
                sizePx={cardPx}
                highlightSymbolIndex={contains ? selectedSymbolIndex : null}
              />
              <span
                className={`text-xs font-semibold tabular-nums ${
                  contains ? "text-primary" : "text-fg-secondary"
                }`}
              >
                {t("cardLabel")} #{idx + 1}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
