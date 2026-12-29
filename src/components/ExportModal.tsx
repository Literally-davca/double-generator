import { useState } from "react";
import type { DobbleProject, DuplexExportMode, Language } from "../types/dobble";
import { getVariantInfo } from "../lib/math";
import { computeSheetGeometry } from "../lib/sheetLayout";
import { generateDobblePdfBytes, sanitizeFileSlug, triggerDownloadBlob } from "../lib/exportPdf";
import {
  exportCardsZip,
  exportProjectFile,
  exportSettingsPreset,
  exportSheetsPngZip,
} from "../lib/exportZip";
import { translate } from "../lib/i18n";
import { ICONS, MdiIcon } from "./icons";

export interface ExportModalProps {
  lang: Language;
  open: boolean;
  project: DobbleProject;
  onClose: () => void;
  onUpdatePrint: (patch: Partial<DobbleProject["settings"]["print"]>) => void;
  onImportPreset: () => void;
  onToast: (msg: string) => void;
}

export function ExportModal({
  lang,
  open,
  project,
  onClose,
  onUpdatePrint,
  onImportPreset,
  onToast,
}: ExportModalProps) {
  const t = (key: Parameters<typeof translate>[1], vars?: Record<string, string | number>) =>
    translate(lang, key, vars);
  const [busyLabel, setBusyLabel] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ cur: number; total: number } | null>(null);
  const [transparentPng, setTransparentPng] = useState(true);

  if (!open) return null;

  const variant = getVariantInfo(project.settings.symbolsPerCard);
  const filled = Math.min(project.symbols.length, variant.totalSymbols);
  const isIncomplete = filled < variant.totalSymbols;
  const geom = computeSheetGeometry(project.settings.print);

  const runPdf = async () => {
    setBusyLabel("PDF");
    try {
      const bytes = await generateDobblePdfBytes(project, (cur, total) =>
        setProgress({ cur, total }),
      );
      const blob = new Blob([bytes.buffer as ArrayBuffer], { type: "application/pdf" });
      triggerDownloadBlob(blob, `${sanitizeFileSlug(project.title)}.pdf`);
      onToast(lang === "cs" ? "PDF bylo vygenerováno a staženo." : "PDF exported successfully.");
    } catch (err) {
      onToast(String(err));
    } finally {
      setBusyLabel(null);
      setProgress(null);
    }
  };

  const runCardsZip = async () => {
    setBusyLabel("ZIP");
    try {
      await exportCardsZip(
        project,
        { transparentBg: transparentPng, cardPx: project.settings.print.dpi === 300 ? 1050 : 650 },
        (cur, total) => setProgress({ cur, total }),
      );
      onToast(lang === "cs" ? "ZIP s kartami PNG byl stažen." : "PNG cards ZIP downloaded.");
    } catch (err) {
      onToast(String(err));
    } finally {
      setBusyLabel(null);
      setProgress(null);
    }
  };

  const runSheetsPng = async () => {
    setBusyLabel("SHEETS");
    try {
      await exportSheetsPngZip(project, (cur, total) => setProgress({ cur, total }));
      onToast(lang === "cs" ? "Tiskové archy PNG byly staženy." : "Print sheets PNG downloaded.");
    } catch (err) {
      onToast(String(err));
    } finally {
      setBusyLabel(null);
      setProgress(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-[2px]"
      onClick={() => !busyLabel && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t("exportTitle")}
        className="w-full max-w-[580px] overflow-hidden rounded-3xl border border-line bg-surface shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-line-subtle px-6 py-4">
          <div>
            <h2 className="text-base font-semibold text-fg">{t("exportTitle")}</h2>
            <p className="text-xs text-fg-muted">
              {variant.totalCards} {lang === "cs" ? "karet" : "cards"} · {geom.paper.label} ·{" "}
              {geom.cardSizeMm} mm
            </p>
          </div>
          <button
            type="button"
            disabled={Boolean(busyLabel)}
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-full text-fg-muted hover:bg-surface-muted hover:text-fg"
          >
            <MdiIcon path={ICONS.close} size={18} />
          </button>
        </div>

        <div className="max-h-[75vh] space-y-3 overflow-y-auto px-6 py-4">
          {isIncomplete && (
            <div className="flex items-start gap-2.5 rounded-2xl border border-warning-line bg-warning-tint px-3.5 py-2.5 text-xs text-warning">
              <MdiIcon path={ICONS.alert} size={18} className="mt-0.5 shrink-0" />
              <span>
                {t("incompleteWarning", { filled, required: variant.totalSymbols })}
              </span>
            </div>
          )}

          {progress && (
            <div className="rounded-xl border border-accent-selected bg-accent-tint px-3.5 py-2 text-xs font-semibold text-primary">
              {lang === "cs" ? "Generuji..." : "Generating..."} ({progress.cur} / {progress.total})
            </div>
          )}

          {/* 1. PDF Print Export */}
          <div className="space-y-3 rounded-2xl border border-line p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent-surface text-primary">
                  <MdiIcon path={ICONS.pdf} size={20} />
                </div>
                <div>
                  <div className="text-sm font-semibold text-fg">
                    {lang === "cs" ? "PDF k tisku (přesné mm)" : "Print-ready PDF (exact mm)"}
                  </div>
                  <div className="text-xs text-fg-muted">
                    {geom.paper.label} · {geom.perPage} {lang === "cs" ? "karet/arch" : "cards/sheet"}
                    {project.settings.backside.enabled
                      ? ` · bleed ${project.settings.backside.bleedMm >= 0 ? "+" : ""}${project.settings.backside.bleedMm} mm`
                      : ""}
                  </div>
                </div>
              </div>
              <button
                type="button"
                disabled={Boolean(busyLabel)}
                onClick={runPdf}
                className="shrink-0 rounded-full bg-primary px-4 py-1.5 text-xs font-semibold text-on-fill shadow-xs hover:bg-primary-hover disabled:opacity-50"
              >
                {lang === "cs" ? "Stáhnout PDF" : "Download PDF"}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-3 border-t border-line-subtle pt-2.5 text-xs">
              <label className="flex items-center gap-1.5 font-medium text-fg-body">
                <span>DPI:</span>
                <select
                  value={project.settings.print.dpi}
                  onChange={(e) =>
                    onUpdatePrint({ dpi: Number(e.target.value) as 150 | 300 })
                  }
                  className="rounded-lg border border-line bg-surface px-2 py-1 text-xs font-semibold"
                >
                  <option value={150}>150 DPI (rychlé)</option>
                  <option value={300}>300 DPI (tisková kvalita)</option>
                </select>
              </label>

              {project.settings.backside.enabled && (
                <label className="flex items-center gap-1.5 font-medium text-fg-body">
                  <span>{lang === "cs" ? "Řazení:" : "Order:"}</span>
                  <select
                    value={project.settings.print.duplexExportMode}
                    onChange={(e) =>
                      onUpdatePrint({ duplexExportMode: e.target.value as DuplexExportMode })
                    }
                    className="rounded-lg border border-line bg-surface px-2 py-1 text-xs font-semibold"
                  >
                    <option value="interleaved">
                      {lang === "cs" ? "Prokládaně (duplex)" : "Interleaved (duplex)"}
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
            </div>
          </div>

          {/* 2. ZIP Individual PNG Cards */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line p-4">
            <div className="flex items-start gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-surface-muted text-fg-secondary">
                <MdiIcon path={ICONS.zip} size={20} />
              </div>
              <div>
                <div className="text-sm font-semibold text-fg">
                  {lang === "cs" ? "Jednotlivé karty jako PNG (ZIP)" : "Individual PNG cards (ZIP)"}
                </div>
                <label className="mt-1 flex items-center gap-1.5 text-xs text-fg-muted">
                  <input
                    type="checkbox"
                    checked={transparentPng}
                    onChange={(e) => setTransparentPng(e.target.checked)}
                    className="accent-primary"
                  />
                  <span>
                    {lang === "cs" ? "Průhledné pozadí mimo kartu" : "Transparent background outside card"}
                  </span>
                </label>
              </div>
            </div>
            <button
              type="button"
              disabled={Boolean(busyLabel)}
              onClick={runCardsZip}
              className="rounded-full border border-line bg-surface px-4 py-1.5 text-xs font-semibold text-fg hover:border-line-strong hover:bg-canvas-hover disabled:opacity-50"
            >
              {lang === "cs" ? "Stáhnout ZIP" : "Download ZIP"}
            </button>
          </div>

          {/* 3. Print Sheets PNG */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line p-4">
            <div className="flex items-start gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-surface-muted text-fg-secondary">
                <MdiIcon path={ICONS.image} size={20} />
              </div>
              <div>
                <div className="text-sm font-semibold text-fg">
                  {lang === "cs" ? "Tiskové archy jako PNG (ZIP)" : "Print sheets as PNG (ZIP)"}
                </div>
                <div className="text-xs text-fg-muted">
                  {lang === "cs"
                    ? "Každá stránka archu jako samostatný rastrový PNG soubor"
                    : "Each sheet page as an individual PNG image"}
                </div>
              </div>
            </div>
            <button
              type="button"
              disabled={Boolean(busyLabel)}
              onClick={runSheetsPng}
              className="rounded-full border border-line bg-surface px-4 py-1.5 text-xs font-semibold text-fg hover:border-line-strong hover:bg-canvas-hover disabled:opacity-50"
            >
              {lang === "cs" ? "Stáhnout PNG" : "Download PNG"}
            </button>
          </div>

          {/* 4. Settings Preset JSON & Full Project .dobble */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col justify-between gap-2.5 rounded-2xl border border-accent-selected bg-accent-tint p-3.5">
              <div>
                <div className="text-xs font-bold text-primary">
                  {lang === "cs" ? "Nastavení (JSON preset)" : "Settings Preset (JSON)"}
                </div>
                <div className="mt-0.5 text-[11px] text-fg-secondary">
                  {lang === "cs"
                    ? "Exportuje/importuje jen vzhled, popisky, bleed a kalibraci bez obrázků."
                    : "Export/import styling, captions, bleed & calibration without images."}
                </div>
              </div>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    exportSettingsPreset(project.settings, project.title);
                    onToast(lang === "cs" ? "Preset nastavení (JSON) uložen." : "Settings preset exported.");
                  }}
                  className="flex-1 rounded-full bg-surface px-3 py-1 text-[11.5px] font-semibold text-primary shadow-2xs hover:bg-accent-surface"
                >
                  Export JSON
                </button>
                <button
                  type="button"
                  onClick={onImportPreset}
                  className="flex-1 rounded-full border border-accent-selected bg-surface px-3 py-1 text-[11.5px] font-semibold text-fg-body hover:bg-accent-surface"
                >
                  Import JSON
                </button>
              </div>
            </div>

            <div className="flex flex-col justify-between gap-2.5 rounded-2xl border border-line bg-surface-subtle p-3.5">
              <div>
                <div className="text-xs font-bold text-fg">
                  {lang === "cs" ? "Celý projekt (.dobble)" : "Full Project (.dobble)"}
                </div>
                <div className="mt-0.5 text-[11px] text-fg-muted">
                  {lang === "cs"
                    ? "Uloží kompletní zálohu včetně všech obrázků, ořezů a ručních posunů."
                    : "Saves full backup including all images, crops & manual overrides."}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  exportProjectFile(project);
                  onToast(lang === "cs" ? "Projekt .dobble stažen." : "Project .dobble saved.");
                }}
                className="w-full rounded-full border border-line bg-surface px-3 py-1 text-[11.5px] font-semibold text-fg hover:border-line-strong hover:bg-canvas-hover"
              >
                {t("saveProject")}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
