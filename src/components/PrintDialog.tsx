import { useState } from "react";
import type { DobbleProject, DuplexExportMode, Language } from "../types/dobble";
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
  onUpdatePrint: (patch: Partial<DobbleProject["settings"]["print"]>) => void;
  onPreparePrintImages: (dataUrls: string[]) => void;
}

function decodeDataUrl(src: string): Promise<void> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve();
    img.onerror = () => resolve();
    img.src = src;
    if (typeof img.decode === "function") {
      img.decode().then(() => resolve(), () => resolve());
    }
  });
}

export function PrintDialog({
  lang,
  open,
  project,
  onClose,
  onUpdatePrint,
  onPreparePrintImages,
}: PrintDialogProps) {
  const t = (key: Parameters<typeof translate>[1]) => translate(lang, key);
  const [preparing, setPreparing] = useState(false);
  const [progress, setProgress] = useState<{ cur: number; total: number } | null>(null);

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
      let done = 0;

      for (let s = 0; s < totalFront; s++) {
        done++;
        setProgress({ cur: done, total: totalPages });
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
          done++;
          setProgress({ cur: done, total: totalPages });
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
          done++;
          setProgress({ cur: done, total: totalPages });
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

      // Ensure all generated page images are fully decoded before opening print dialog
      await Promise.all(urls.map(decodeDataUrl));
      onPreparePrintImages(urls);
      onClose();

      // Wait two animation frames so React mounts all .ep-print-page nodes cleanly
      await new Promise<void>((r) =>
        requestAnimationFrame(() => requestAnimationFrame(() => r())),
      );
      window.setTimeout(() => window.print(), 120);
    } finally {
      setPreparing(false);
      setProgress(null);
    }
  };

  return (
    <div
      className="ep-no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-[2px]"
      onClick={() => !preparing && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t("printTitle")}
        className="w-full max-w-[460px] overflow-hidden rounded-3xl border border-line bg-surface shadow-2xl"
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
          <div className="space-y-1.5 rounded-2xl border border-line bg-surface-subtle p-3.5">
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
              <span className="text-fg-muted">{lang === "cs" ? "Celkem stránek k tisku" : "Total pages to print"}</span>
              <span className="font-semibold text-primary tabular-nums">{totalPages}</span>
            </div>
            {includeBack && (
              <div className="flex justify-between">
                <span className="text-fg-muted">{lang === "cs" ? "Oboustranný tisk" : "Duplex"}</span>
                <span className="font-semibold text-fg">
                  {project.settings.backside.duplexEdge === "long" ? t("longEdge") : t("shortEdge")} · bleed{" "}
                  {project.settings.backside.bleedMm >= 0 ? "+" : ""}
                  {project.settings.backside.bleedMm} mm
                </span>
              </div>
            )}
          </div>

          {project.settings.backside.enabled && (
            <label className="flex items-center justify-between gap-2 rounded-xl border border-line px-3 py-2">
              <span className="font-medium text-fg-body">
                {lang === "cs" ? "Řazení stran:" : "Page order:"}
              </span>
              <select
                value={project.settings.print.duplexExportMode}
                onChange={(e) =>
                  onUpdatePrint({ duplexExportMode: e.target.value as DuplexExportMode })
                }
                className="rounded-lg border border-line bg-surface px-2 py-1 text-xs font-semibold text-fg outline-none focus:border-primary"
              >
                <option value="interleaved">
                  {lang === "cs" ? "Prokládaně (přední/zadní)" : "Interleaved (duplex)"}
                </option>
                <option value="front-then-back">
                  {lang === "cs" ? "Všechny přední, pak zadní" : "All fronts, then backs"}
                </option>
                <option value="front-only">
                  {lang === "cs" ? "Jen přední strany" : "Front sides only"}
                </option>
              </select>
            </label>
          )}

          {progress && (
            <div className="rounded-xl border border-accent-selected bg-accent-tint px-3 py-2 font-semibold text-primary">
              {lang === "cs" ? "Připravuji stránky k tisku..." : "Preparing print sheets..."} (
              {progress.cur} / {progress.total})
            </div>
          )}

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
                  ? `Otevřít tisk (${totalPages} str.)`
                  : `Print (${totalPages} pages)`}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
