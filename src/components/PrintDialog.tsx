import { useState } from "react";
import type { DobbleProject, Language } from "../types/dobble";
import { generateDeckIndices } from "../lib/math";
import { renderSheetToCanvas } from "../lib/cardRenderer";
import { computeSheetGeometry } from "../lib/sheetLayout";
import { translate } from "../lib/i18n";
import { ICONS, MdiIcon } from "./icons";

export interface PrintDialogProps {
  lang: Language;
  open: boolean;
  project: DobbleProject;
  onClose: () => void;
  onPreparePrintImages: (dataUrls: string[]) => void;
}

export function PrintDialog({
  lang,
  open,
  project,
  onClose,
  onPreparePrintImages,
}: PrintDialogProps) {
  const t = (key: Parameters<typeof translate>[1]) => translate(lang, key);
  const [preparing, setPreparing] = useState(false);

  if (!open) return null;

  const deck = generateDeckIndices(project.settings.symbolsPerCard);
  const geom = computeSheetGeometry(project.settings.print);
  const totalFront = Math.ceil(deck.length / geom.perPage);
  const includeBack =
    project.settings.backside.enabled && project.settings.print.duplexExportMode !== "front-only";
  const totalPages = includeBack ? totalFront * 2 : totalFront;

  const handlePrintNow = async () => {
    setPreparing(true);
    try {
      const urls: string[] = [];
      for (let s = 0; s < totalFront; s++) {
        const front = await renderSheetToCanvas(
          deck,
          s,
          "front",
          project.symbols,
          project.settings,
          project.overrides,
          200,
        );
        urls.push(front.toDataURL("image/png"));

        if (includeBack && project.settings.print.duplexExportMode === "interleaved") {
          const back = await renderSheetToCanvas(
            deck,
            s,
            "back",
            project.symbols,
            project.settings,
            project.overrides,
            200,
          );
          urls.push(back.toDataURL("image/png"));
        }
      }

      if (includeBack && project.settings.print.duplexExportMode === "front-then-back") {
        for (let s = 0; s < totalFront; s++) {
          const back = await renderSheetToCanvas(
            deck,
            s,
            "back",
            project.symbols,
            project.settings,
            project.overrides,
            200,
          );
          urls.push(back.toDataURL("image/png"));
        }
      }

      onPreparePrintImages(urls);
      onClose();
      window.setTimeout(() => window.print(), 220);
    } finally {
      setPreparing(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-[2px]"
      onClick={() => !preparing && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t("printTitle")}
        className="w-full max-w-[440px] overflow-hidden rounded-3xl border border-line bg-surface shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-line-subtle px-5 py-4">
          <div className="flex items-center gap-2">
            <MdiIcon path={ICONS.print} size={20} className="text-primary" />
            <h2 className="text-base font-semibold text-fg">{t("printTitle")}</h2>
          </div>
          <button
            type="button"
            disabled={preparing}
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-full text-fg-muted hover:bg-surface-muted hover:text-fg"
          >
            <MdiIcon path={ICONS.close} size={18} />
          </button>
        </div>

        <div className="space-y-3 px-5 py-4 text-xs text-fg-body">
          <div className="rounded-2xl border border-line bg-surface-subtle p-3.5 space-y-1.5">
            <div className="flex justify-between">
              <span className="text-fg-muted">{lang === "cs" ? "Formát papíru" : "Paper size"}</span>
              <span className="font-semibold text-fg">{geom.paper.label}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-fg-muted">{lang === "cs" ? "Velikost karty" : "Card size"}</span>
              <span className="font-semibold text-fg">
                {geom.cardSizeMm} mm ({geom.perPage}/arch)
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-fg-muted">{lang === "cs" ? "Celkem stránek" : "Total pages"}</span>
              <span className="font-semibold text-fg">{totalPages}</span>
            </div>
            {includeBack && (
              <div className="flex justify-between">
                <span className="text-fg-muted">{lang === "cs" ? "Oboustranný tisk" : "Duplex"}</span>
                <span className="font-semibold text-primary">
                  {project.settings.backside.duplexEdge === "long" ? t("longEdge") : t("shortEdge")} · bleed{" "}
                  {project.settings.backside.bleedMm >= 0 ? "+" : ""}
                  {project.settings.backside.bleedMm} mm
                </span>
              </div>
            )}
          </div>
          <p className="text-[11.5px] text-fg-muted">
            {lang === "cs"
              ? "V dialogu tiskárny nastav měřítko na 100 % (Skutečná velikost) a okraje na Žádné, aby rozměry v mm seděly přesně."
              : "In the system print dialog, set Scale to 100% (Actual size) and Margins to None for exact millimeter sizing."}
          </p>
        </div>

        <div className="flex justify-end gap-2 border-t border-line-subtle bg-surface-subtle px-5 py-3.5">
          <button
            type="button"
            disabled={preparing}
            onClick={onClose}
            className="rounded-full border border-line bg-surface px-4 py-1.5 text-xs font-semibold text-fg-body hover:bg-surface-muted"
          >
            {t("cancel")}
          </button>
          <button
            type="button"
            disabled={preparing}
            onClick={handlePrintNow}
            className="inline-flex items-center gap-1.5 rounded-full bg-primary px-4 py-1.5 text-xs font-semibold text-on-fill shadow-xs hover:bg-primary-hover disabled:opacity-50"
          >
            <MdiIcon path={ICONS.print} size={15} />
            <span>
              {preparing
                ? lang === "cs"
                  ? "Připravuji archy..."
                  : "Preparing sheets..."
                : lang === "cs"
                  ? "Otevřít tisk"
                  : "Print now"}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
