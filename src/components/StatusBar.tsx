import type { DobbleSettings, Language } from "../types/dobble";
import { getVariantInfo } from "../lib/math";
import { computeSheetGeometry } from "../lib/sheetLayout";
import { translate } from "../lib/i18n";
import { ICONS, MdiIcon } from "./icons";

export interface StatusBarProps {
  lang: Language;
  filledSymbols: number;
  settings: DobbleSettings;
  deckValid: boolean;
  zoom: number;
  onZoomChange: (zoom: number) => void;
}

export function StatusBar({
  lang,
  filledSymbols,
  settings,
  deckValid,
  zoom,
  onZoomChange,
}: StatusBarProps) {
  const t = (key: Parameters<typeof translate>[1], vars?: Record<string, string | number>) =>
    translate(lang, key, vars);
  const variant = getVariantInfo(settings.symbolsPerCard);
  const geom = computeSheetGeometry(settings.print);
  const sheets = Math.ceil(variant.totalCards / geom.perPage);

  return (
    <footer className="ep-no-print flex h-8 shrink-0 items-center justify-between border-t border-line bg-surface px-3 text-[11.5px] text-fg-muted sm:px-4">
      <div className="flex min-w-0 items-center gap-3 overflow-hidden">
        <span
          className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
            deckValid
              ? "border-success-line bg-success-tint text-success"
              : "border-danger-line bg-danger-tint text-danger"
          }`}
        >
          <MdiIcon path={deckValid ? ICONS.checkCircle : ICONS.alert} size={13} />
          <span className="truncate">{t("mathValid", { field: variant.fieldLabel })}</span>
        </span>

        <span className="hidden truncate tabular-nums md:inline">
          {Math.min(filledSymbols, variant.totalSymbols)}/{variant.totalSymbols}{" "}
          {lang === "cs" ? "symbolů" : "symbols"} · {variant.totalCards}{" "}
          {lang === "cs" ? "karet" : "cards"} · {settings.print.paperSize} ({geom.cardSizeMm} mm,{" "}
          {sheets}
          {settings.backside.enabled ? `×2` : ""} {lang === "cs" ? "listů" : "sheets"})
        </span>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          onClick={() => onZoomChange(Math.max(55, zoom - 10))}
          className="flex h-5 w-5 items-center justify-center rounded text-fg-muted hover:bg-surface-muted hover:text-fg"
          aria-label="Zoom out"
        >
          <MdiIcon path={ICONS.zoomOut} size={14} />
        </button>
        <input
          type="range"
          min={55}
          max={145}
          value={zoom}
          onChange={(e) => onZoomChange(Number(e.target.value))}
          className="w-20"
          aria-label={t("zoom")}
        />
        <button
          type="button"
          onClick={() => onZoomChange(Math.min(145, zoom + 10))}
          className="flex h-5 w-5 items-center justify-center rounded text-fg-muted hover:bg-surface-muted hover:text-fg"
          aria-label="Zoom in"
        >
          <MdiIcon path={ICONS.zoomIn} size={14} />
        </button>
        <button
          type="button"
          onClick={() => onZoomChange(100)}
          className="w-10 text-right font-semibold text-fg-secondary tabular-nums hover:text-primary"
          title="Reset zoom"
        >
          {zoom}%
        </button>
      </div>
    </footer>
  );
}
