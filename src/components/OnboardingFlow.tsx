import { useEffect, useMemo, useRef, useState } from "react";
import type {
  CropConfig,
  CropShape,
  DobbleProject,
  DobbleSettings,
  Language,
  PaperSize,
  SymbolItem,
  SymbolsPerCard,
} from "../types/dobble";
import { createDefaultSettings, DEFAULT_BORDER_PALETTE } from "../store/useDobbleStore";
import { generateDeckIndices, getVariantInfo, VARIANTS } from "../lib/math";
import { bakeCroppedImage, DEFAULT_CROP, normalizeUploadedImage } from "../lib/cropImage";
import { buildSampleSymbols } from "../lib/sampleDeck";
import { computeSheetGeometry } from "../lib/sheetLayout";
import { generateDobblePdfBytes, sanitizeFileSlug, triggerDownloadBlob } from "../lib/exportPdf";
import { parseImportedPreset } from "../lib/exportZip";
import { BackCardSvg, CardSvg } from "./CardSvg";
import { CropModal } from "./CropModal";
import { ICONS, MdiIcon } from "./icons";

export interface OnboardingFlowProps {
  lang: Language;
  onLangChange: (lang: Language) => void;
  mode: "hub" | "wizard";
  onModeChange: (mode: "hub" | "wizard") => void;
  hasSavedProject: boolean;
  savedProject: DobbleProject;
  onContinueSaved: () => void;
  onOpenProjectFile: () => void;
  onLoadSampleIntoEditor: () => void;
  onSkipToEmptyEditor: () => void;
  onCompleteWizard: (draft: DobbleProject) => void;
  onToast: (msg: string) => void;
}

function makeFreshDraft(lang: Language, initialSettings?: DobbleSettings): DobbleProject {
  return {
    version: 1,
    title: lang === "cs" ? "Nová hra Dobble" : "New Dobble Game",
    updatedAt: Date.now(),
    symbols: [],
    settings: initialSettings ? { ...initialSettings } : createDefaultSettings(),
    overrides: {},
  };
}

const VARIANT_META: Record<SymbolsPerCard, { csTag: string; enTag: string }> = {
  3: { csTag: "Dětská / rychlý test", enTag: "Kids / quick test" },
  4: { csTag: "Malá sada", enTag: "Compact deck" },
  5: { csTag: "Střední sada", enTag: "Medium deck" },
  6: { csTag: "Klasická sada", enTag: "Classic deck" },
  8: { csTag: "Originální Dobble", enTag: "Original Dobble" },
  9: { csTag: "Velká sada", enTag: "Large deck" },
  10: { csTag: "Mega sada", enTag: "Mega deck" },
};

function formatRelativeTime(ts: number, lang: Language): string {
  try {
    return new Intl.DateTimeFormat(lang === "cs" ? "cs-CZ" : "en-GB", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(ts));
  } catch {
    return "";
  }
}

export function OnboardingFlow({
  lang,
  onLangChange,
  mode,
  onModeChange,
  hasSavedProject,
  savedProject,
  onContinueSaved,
  onOpenProjectFile,
  onLoadSampleIntoEditor,
  onSkipToEmptyEditor,
  onCompleteWizard,
  onToast,
}: OnboardingFlowProps) {
  const cs = lang === "cs";
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [draft, setDraft] = useState<DobbleProject>(() => makeFreshDraft(lang));
  const [presetLoadedName, setPresetLoadedName] = useState<string | null>(null);
  const [bulkText, setBulkText] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const [previewCardIdx, setPreviewCardIdx] = useState(0);
  const [cropSymbolId, setCropSymbolId] = useState<string | null>(null);
  const [replaceTargetId, setReplaceTargetId] = useState<string | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [globalCropShape, setGlobalCropShape] = useState<CropShape>("free");

  const addImagesInputRef = useRef<HTMLInputElement | null>(null);
  const replaceImageInputRef = useRef<HTMLInputElement | null>(null);
  const backsideImageInputRef = useRef<HTMLInputElement | null>(null);
  const presetInputRef = useRef<HTMLInputElement | null>(null);
  const wizardMainRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (wizardMainRef.current) wizardMainRef.current.scrollTop = 0;
  }, [step, mode]);

  const variant = useMemo(
    () => getVariantInfo(draft.settings.symbolsPerCard),
    [draft.settings.symbolsPerCard],
  );
  const deck = useMemo(
    () => generateDeckIndices(draft.settings.symbolsPerCard),
    [draft.settings.symbolsPerCard],
  );
  const savedDeck = useMemo(
    () => generateDeckIndices(savedProject.settings.symbolsPerCard),
    [savedProject.settings.symbolsPerCard],
  );
  const savedVariant = useMemo(
    () => getVariantInfo(savedProject.settings.symbolsPerCard),
    [savedProject.settings.symbolsPerCard],
  );
  const sheetGeom = useMemo(
    () => computeSheetGeometry(draft.settings.print),
    [draft.settings.print],
  );

  // Suggest switching deck size if uploaded symbol count fits a larger variant cleanly
  const suggestedVariant = useMemo(() => {
    const count = draft.symbols.length;
    if (count <= variant.totalSymbols) return null;
    const match = VARIANTS.find((v) => v.totalSymbols >= count);
    return match && match.symbolsPerCard !== variant.symbolsPerCard ? match : null;
  }, [draft.symbols.length, variant]);

  const startFreshWizard = (initialSettings?: DobbleSettings, presetName?: string) => {
    setDraft(makeFreshDraft(lang, initialSettings));
    setPresetLoadedName(presetName ?? null);
    setBulkText("");
    setStep(1);
    setPreviewCardIdx(0);
    onModeChange("wizard");
  };

  const updateDraftSettings = (patch: Partial<DobbleSettings>) => {
    setDraft((prev) => ({
      ...prev,
      settings: { ...prev.settings, ...patch },
    }));
  };

  const updateDraftCaption = (patch: Partial<DobbleSettings["caption"]>) => {
    setDraft((prev) => ({
      ...prev,
      settings: { ...prev.settings, caption: { ...prev.settings.caption, ...patch } },
    }));
  };

  const updateDraftBackside = (patch: Partial<DobbleSettings["backside"]>) => {
    setDraft((prev) => ({
      ...prev,
      settings: { ...prev.settings, backside: { ...prev.settings.backside, ...patch } },
    }));
  };

  const updateDraftPrint = (patch: Partial<DobbleSettings["print"]>) => {
    setDraft((prev) => ({
      ...prev,
      settings: { ...prev.settings, print: { ...prev.settings.print, ...patch } },
    }));
  };

  const appendImagesToDraft = async (files: FileList | File[]) => {
    const valid = Array.from(files).filter((f) => f.type.startsWith("image/"));
    if (valid.length === 0) return;

    const created: SymbolItem[] = [];
    for (const file of valid) {
      const { dataUrl, aspectRatio, filename } = await normalizeUploadedImage(file);
      const crop: CropConfig = { ...DEFAULT_CROP, shape: globalCropShape, aspectRatio };
      const croppedDataUrl = await bakeCroppedImage(dataUrl, crop);
      created.push({
        id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        kind: "image",
        imageDataUrl: dataUrl,
        croppedDataUrl,
        filename,
        caption: "",
        crop,
      });
    }
    setDraft((prev) => ({ ...prev, symbols: [...prev.symbols, ...created] }));
    onToast(cs ? `Přidáno ${created.length} obrázků` : `Added ${created.length} image(s)`);
  };

  // Clipboard Ctrl+V support on Step 2
  useEffect(() => {
    if (mode !== "wizard" || step !== 2) return;
    const onPaste = (e: ClipboardEvent) => {
      const files = e.clipboardData?.files;
      if (files && files.length > 0) {
        const imgs = Array.from(files).filter((f) => f.type.startsWith("image/"));
        if (imgs.length > 0) {
          e.preventDefault();
          void appendImagesToDraft(imgs);
        }
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  });

  const handleReplaceDraftImage = async (symbolId: string, file: File) => {
    if (!file.type.startsWith("image/")) return;
    const { dataUrl, aspectRatio, filename } = await normalizeUploadedImage(file);
    const existing = draft.symbols.find((s) => s.id === symbolId);
    const nextCrop: CropConfig = {
      ...DEFAULT_CROP,
      shape: existing?.crop.shape ?? globalCropShape,
      aspectRatio,
    };
    const croppedDataUrl = await bakeCroppedImage(dataUrl, nextCrop);
    setDraft((prev) => ({
      ...prev,
      symbols: prev.symbols.map((s) =>
        s.id === symbolId
          ? { ...s, kind: "image", imageDataUrl: dataUrl, croppedDataUrl, filename, crop: nextCrop }
          : s,
      ),
    }));
    onToast(cs ? "Obrázek nahrazen (popisek zachován)" : "Image replaced (caption preserved)");
  };

  const handleAddBulkTexts = () => {
    const lines = bulkText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
    if (lines.length === 0) return;

    const added: SymbolItem[] = lines.map((line, idx) => ({
      id: `txt-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      kind: "text",
      caption: line,
      crop: { ...DEFAULT_CROP },
    }));
    setDraft((prev) => ({ ...prev, symbols: [...prev.symbols, ...added] }));
    setBulkText("");
    onToast(cs ? `Přidáno ${added.length} textových symbolů` : `Added ${added.length} text symbol(s)`);
  };

  const handleApplyGlobalCropShape = async (shape: CropShape) => {
    setGlobalCropShape(shape);
    const updated = await Promise.all(
      draft.symbols.map(async (s) => {
        if (s.kind !== "image" || !s.imageDataUrl) return s;
        const nextCrop: CropConfig = { ...s.crop, shape };
        const croppedDataUrl = await bakeCroppedImage(s.imageDataUrl, nextCrop);
        return { ...s, crop: nextCrop, croppedDataUrl };
      }),
    );
    setDraft((prev) => ({ ...prev, symbols: updated }));
  };

  const handleFillRemainingWithSample = () => {
    const needed = variant.totalSymbols - draft.symbols.length;
    if (needed <= 0) return;
    const pool = buildSampleSymbols(variant.totalSymbols, lang);
    const slice = pool.slice(draft.symbols.length, variant.totalSymbols).map((item, i) => ({
      ...item,
      id: `sample-fill-${Date.now()}-${i}`,
    }));
    setDraft((prev) => ({ ...prev, symbols: [...prev.symbols, ...slice] }));
    onToast(
      cs
        ? `Doplněno ${slice.length} ukázkových symbolů`
        : `Filled ${slice.length} remaining symbols with samples`,
    );
  };

  const handlePresetFile = async (file: File) => {
    try {
      const loaded = await parseImportedPreset(file);
      if (mode === "hub") {
        startFreshWizard(loaded, file.name);
      } else {
        setDraft((prev) => ({ ...prev, settings: loaded }));
        setPresetLoadedName(file.name);
      }
      onToast(cs ? `Preset ${file.name} načten` : `Preset ${file.name} loaded`);
    } catch {
      onToast(cs ? "Neplatný soubor nastavení JSON" : "Invalid JSON preset file");
    }
  };

  const handleBacksideImage = async (file: File) => {
    if (!file.type.startsWith("image/")) return;
    const { dataUrl, aspectRatio } = await normalizeUploadedImage(file);
    const crop: CropConfig = { ...DEFAULT_CROP, shape: "circle", aspectRatio };
    const croppedImageDataUrl = await bakeCroppedImage(dataUrl, crop);
    updateDraftBackside({
      imageDataUrl: dataUrl,
      croppedImageDataUrl,
      imageCrop: crop,
      mode: draft.settings.backside.mode === "text" ? "both" : draft.settings.backside.mode,
    });
  };

  const handleExportPdfDirectly = async () => {
    setExportingPdf(true);
    try {
      const finalized: DobbleProject = { ...draft, updatedAt: Date.now() };
      const bytes = await generateDobblePdfBytes(finalized);
      const blob = new Blob([bytes.buffer as ArrayBuffer], { type: "application/pdf" });
      triggerDownloadBlob(blob, `${sanitizeFileSlug(finalized.title)}.pdf`);
      onToast(cs ? "PDF vygenerováno a staženo." : "PDF exported and downloaded.");
      onCompleteWizard(finalized);
    } catch (err) {
      onToast(String(err));
    } finally {
      setExportingPdf(false);
    }
  };

  const toggleBorderColor = (hex: string) => {
    const cur = draft.settings.borderColors;
    if (cur.includes(hex) && cur.length > 1) {
      updateDraftSettings({ borderColors: cur.filter((c) => c !== hex) });
    } else if (!cur.includes(hex)) {
      updateDraftSettings({ borderColors: [...cur, hex] });
    }
  };

  const cropSymbol = cropSymbolId
    ? draft.symbols.find((s) => s.id === cropSymbolId) ?? null
    : null;

  const stepsMeta = [
    { num: 1 as const, label: cs ? "Název & velikost" : "Name & Size" },
    { num: 2 as const, label: cs ? "Fotky & texty" : "Images & Text" },
    { num: 3 as const, label: cs ? "Vzhled karet" : "Card Style" },
    { num: 4 as const, label: cs ? "Zadní strana & tisk" : "Card Back & Print" },
  ];

  const totalFrontSheets = Math.ceil(deck.length / sheetGeom.perPage);
  const totalPages = draft.settings.backside.enabled ? totalFrontSheets * 2 : totalFrontSheets;
  const fillPct = Math.min(100, Math.round((draft.symbols.length / variant.totalSymbols) * 100));
  const safePreviewCard = Math.min(previewCardIdx, Math.max(0, deck.length - 1));

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-canvas text-fg">
      {/* Hidden File Inputs */}
      <input
        ref={addImagesInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) void appendImagesToDraft(e.target.files);
          e.target.value = "";
        }}
      />
      <input
        ref={replaceImageInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f && replaceTargetId) void handleReplaceDraftImage(replaceTargetId, f);
          e.target.value = "";
        }}
      />
      <input
        ref={backsideImageInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleBacksideImage(f);
          e.target.value = "";
        }}
      />
      <input
        ref={presetInputRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handlePresetFile(f);
          e.target.value = "";
        }}
      />

      {/* Clean OW Top Header */}
      <header className="flex h-14 shrink-0 items-center justify-between border-b border-line bg-surface px-5 shadow-[0_1px_4px_rgba(60,64,67,0.06)]">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => onModeChange("hub")}
            className="flex items-center gap-2.5 rounded-xl pr-2 text-left transition-colors hover:bg-surface-muted"
          >
            <div className="flex h-9 w-9 items-center justify-center rounded-[11px] bg-gradient-to-br from-blue-600 to-blue-500 text-white shadow-sm">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                <circle cx="9.5" cy="12" r="6.3" />
                <circle cx="15.5" cy="12" r="6.3" opacity="0.72" />
                <circle cx="12.5" cy="12" r="1.7" fill="currentColor" stroke="none" />
              </svg>
            </div>
            <div>
              <div className="text-[15px] font-semibold leading-tight text-fg">Double Generator</div>
              <div className="text-[11px] text-fg-muted">
                {mode === "hub"
                  ? cs
                    ? "Úvodní obrazovka"
                    : "Welcome"
                  : cs
                    ? "Průvodce novým projektem"
                    : "New Project Wizard"}
              </div>
            </div>
          </button>
        </div>

        {/* Center Stepper (Wizard mode only) */}
        {mode === "wizard" && (
          <nav aria-label="Wizard steps" className="hidden items-center gap-1 md:flex">
            {stepsMeta.map((s, i) => {
              const isCurrent = step === s.num;
              const isDone = step > s.num;
              return (
                <div key={s.num} className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setStep(s.num)}
                    className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                      isCurrent
                        ? "bg-accent-surface text-primary"
                        : isDone
                          ? "text-fg hover:bg-surface-muted"
                          : "text-fg-muted hover:bg-surface-muted hover:text-fg"
                    }`}
                  >
                    <span
                      className={`flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold ${
                        isCurrent
                          ? "bg-primary text-white"
                          : isDone
                            ? "bg-success-tint text-success"
                            : "bg-surface-muted text-fg-muted"
                      }`}
                    >
                      {isDone ? <MdiIcon path={ICONS.check} size={12} /> : s.num}
                    </span>
                    <span>{s.label}</span>
                  </button>
                  {i < stepsMeta.length - 1 && (
                    <span className="h-px w-4 bg-line-strong" aria-hidden="true" />
                  )}
                </div>
              );
            })}
          </nav>
        )}

        {/* Right Controls: Language + Skip to Editor */}
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-full border border-line bg-surface-muted p-0.5">
            <button
              type="button"
              onClick={() => onLangChange("cs")}
              className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                cs ? "bg-surface text-fg shadow-xs" : "text-fg-muted"
              }`}
            >
              CS
            </button>
            <button
              type="button"
              onClick={() => onLangChange("en")}
              className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                !cs ? "bg-surface text-fg shadow-xs" : "text-fg-muted"
              }`}
            >
              EN
            </button>
          </div>

          {mode === "wizard" && (
            <>
              <button
                type="button"
                onClick={() => onCompleteWizard({ ...draft, updatedAt: Date.now() })}
                className="hidden h-8 items-center gap-1 rounded-full border border-line bg-surface px-3 text-xs font-medium text-fg-secondary hover:border-line-strong hover:bg-canvas-hover hover:text-fg sm:inline-flex"
              >
                <span>{cs ? "Přeskočit do editoru" : "Skip to editor"}</span>
              </button>
              <button
                type="button"
                disabled={exportingPdf}
                onClick={() => {
                  if (step < 4) setStep((s) => (s + 1) as 1 | 2 | 3 | 4);
                  else onCompleteWizard({ ...draft, updatedAt: Date.now() });
                }}
                className="inline-flex h-8 items-center gap-1 rounded-full bg-primary px-4 text-xs font-semibold text-on-fill shadow-xs transition-colors hover:bg-primary-hover disabled:opacity-50"
              >
                <span>
                  {step < 4
                    ? cs
                      ? "Pokračovat"
                      : "Continue"
                    : cs
                      ? "Pokračovat do editoru"
                      : "Continue to editor"}
                </span>
                <MdiIcon path={step < 4 ? ICONS.chevronRight : ICONS.check} size={15} />
              </button>
            </>
          )}
        </div>
      </header>

      {/* ==================== WELCOME HUB ==================== */}
      {mode === "hub" && (
        <main className="flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-5 py-10">
          <div className="w-full max-w-[920px] space-y-7">
            <div className="text-center">
              <h1 className="text-2xl font-bold tracking-tight text-fg sm:text-3xl">
                {cs ? "Vytvoř si vlastní hru Dobble" : "Create your own Dobble game"}
              </h1>
              <p className="mt-1.5 text-sm text-fg-muted">
                {cs
                  ? "Vše běží 100 % lokálně bez odesílání obrázků. Vyber, jak chceš začít."
                  : "Everything runs 100% locally with no uploads. Choose how to start."}
              </p>
            </div>

            {/* Primary 2-Column Hero Cards: Continue Saved + New Wizard */}
            <div className={`grid gap-4 ${hasSavedProject ? "md:grid-cols-2" : "md:grid-cols-1 max-w-[540px] mx-auto"}`}>
              {hasSavedProject && (
                <div className="flex flex-col justify-between rounded-3xl border border-line bg-surface p-5 shadow-xs transition-all hover:border-primary/50 hover:shadow-md">
                  <div className="flex items-start gap-4">
                    <div className="shrink-0 rounded-2xl border border-line-subtle bg-canvas p-2">
                      <CardSvg
                        cardIndex={0}
                        symbolIndices={savedDeck[0] ?? []}
                        symbols={savedProject.symbols}
                        settings={savedProject.settings}
                        overrides={savedProject.overrides}
                        sizePx={96}
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <span className="inline-flex items-center gap-1 rounded-full bg-success-tint px-2 py-0.5 text-[11px] font-semibold text-success">
                        <MdiIcon path={ICONS.cloudSaved} size={13} />
                        {cs ? "Rozpracovaný projekt" : "Recent project"}
                      </span>
                      <h2 className="mt-1.5 truncate text-lg font-bold text-fg">
                        {savedProject.title}
                      </h2>
                      <p className="mt-0.5 text-xs text-fg-muted tabular-nums">
                        {Math.min(savedProject.symbols.length, savedVariant.totalSymbols)}/
                        {savedVariant.totalSymbols} {cs ? "symbolů" : "symbols"} ·{" "}
                        {savedVariant.totalCards} {cs ? "karet" : "cards"}
                      </p>
                      <p className="mt-1 text-[11px] text-fg-subtle">
                        {cs ? "Uloženo:" : "Saved:"} {formatRelativeTime(savedProject.updatedAt, lang)}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onContinueSaved}
                    className="mt-5 flex w-full items-center justify-center gap-2 rounded-full bg-primary py-2.5 text-sm font-semibold text-on-fill shadow-xs transition-colors hover:bg-primary-hover"
                  >
                    <MdiIcon path={ICONS.play} size={17} />
                    <span>{cs ? "Pokračovat v posledním projektu" : "Continue recent project"}</span>
                  </button>
                </div>
              )}

              <div className="flex flex-col justify-between rounded-3xl border border-accent-selected bg-surface p-5 shadow-xs transition-all hover:border-primary hover:shadow-md">
                <div>
                  <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-accent-surface text-primary">
                    <MdiIcon path={ICONS.autoFix} size={24} />
                  </div>
                  <h2 className="mt-3 text-lg font-bold text-fg">
                    {cs ? "Nový projekt s průvodcem" : "New project with wizard"}
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-fg-muted">
                    {cs
                      ? "4 jednoduché kroky: výběr velikosti sady, nahrání fotek nebo textů s ořezem, vzhled karet, zadní strana a hned živý náhled před vstupem do editoru."
                      : "4 simple steps: pick deck size, add images or text with cropping, style front cards, set up card back & paper, then jump straight into the editor."}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => startFreshWizard()}
                  className={`mt-5 flex w-full items-center justify-center gap-2 rounded-full py-2.5 text-sm font-semibold transition-colors ${
                    hasSavedProject
                      ? "bg-accent-surface text-primary hover:bg-accent-selected"
                      : "bg-primary text-on-fill shadow-xs hover:bg-primary-hover"
                  }`}
                >
                  <MdiIcon path={ICONS.plus} size={18} />
                  <span>{cs ? "Spustit průvodce novým projektem" : "Start new project wizard"}</span>
                </button>
              </div>
            </div>

            {/* Secondary Quick Actions Grid */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <button
                type="button"
                onClick={onOpenProjectFile}
                className="flex flex-col items-start gap-2 rounded-2xl border border-line bg-surface p-4 text-left transition-all hover:border-line-strong hover:bg-canvas-hover"
              >
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-surface-muted text-fg-secondary">
                  <MdiIcon path={ICONS.open} size={20} />
                </div>
                <div>
                  <div className="text-xs font-bold text-fg">
                    {cs ? "Otevřít .dobble" : "Open .dobble"}
                  </div>
                  <div className="mt-0.5 text-[11px] text-fg-muted">
                    {cs ? "Načíst uložený projekt z disku" : "Load a saved project file"}
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={onLoadSampleIntoEditor}
                className="flex flex-col items-start gap-2 rounded-2xl border border-line bg-surface p-4 text-left transition-all hover:border-line-strong hover:bg-canvas-hover"
              >
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-surface-muted text-fg-secondary">
                  <MdiIcon path={ICONS.cards} size={20} />
                </div>
                <div>
                  <div className="text-xs font-bold text-fg">
                    {cs ? "Ukázková sada" : "Sample deck"}
                  </div>
                  <div className="mt-0.5 text-[11px] text-fg-muted">
                    {cs ? "Rovnou vyzkoušet plný editor" : "Try the full editor immediately"}
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => presetInputRef.current?.click()}
                className="flex flex-col items-start gap-2 rounded-2xl border border-line bg-surface p-4 text-left transition-all hover:border-line-strong hover:bg-canvas-hover"
              >
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-surface-muted text-fg-secondary">
                  <MdiIcon path={ICONS.tune} size={20} />
                </div>
                <div>
                  <div className="text-xs font-bold text-fg">
                    {cs ? "Načíst preset (JSON)" : "Import preset (JSON)"}
                  </div>
                  <div className="mt-0.5 text-[11px] text-fg-muted">
                    {cs ? "Začít s uloženým nastavením" : "Start with saved settings"}
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={onSkipToEmptyEditor}
                className="flex flex-col items-start gap-2 rounded-2xl border border-line bg-surface p-4 text-left transition-all hover:border-line-strong hover:bg-canvas-hover"
              >
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-surface-muted text-fg-secondary">
                  <MdiIcon path={ICONS.layers} size={20} />
                </div>
                <div>
                  <div className="text-xs font-bold text-fg">
                    {cs ? "Prázdný editor" : "Empty editor"}
                  </div>
                  <div className="mt-0.5 text-[11px] text-fg-muted">
                    {cs ? "Přeskočit průvodce bez dat" : "Skip wizard to blank canvas"}
                  </div>
                </div>
              </button>
            </div>
          </div>
        </main>
      )}

      {/* ==================== 4-STEP WIZARD ==================== */}
      {mode === "wizard" && (
        <>
          <main ref={wizardMainRef} className="min-h-0 flex-1 overflow-y-auto px-5 py-6">
            <div className="mx-auto w-full max-w-[1040px]">
              {/* STEP 1: Name & Deck Size */}
              {step === 1 && (
                <div className="mx-auto max-w-[780px] space-y-6 rounded-3xl border border-line bg-surface p-6 shadow-xs sm:p-8">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <span className="text-xs font-bold uppercase tracking-wider text-primary">
                        {cs ? "Krok 1 ze 4" : "Step 1 of 4"}
                      </span>
                      <h1 className="mt-1 text-xl font-bold text-fg">
                        {cs ? "Pojmenuj hru a vyber velikost sady" : "Name your game and choose deck size"}
                      </h1>
                      <p className="mt-1 text-xs text-fg-muted">
                        {cs
                          ? "Velikost sady určuje, kolik symbolů bude na jedné kartě a kolik obrázků/textů celkem potřebuješ."
                          : "Deck size determines symbols per card and total unique symbols needed."}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => presetInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface-subtle px-3.5 py-1.5 text-xs font-semibold text-fg-body hover:border-primary hover:bg-accent-tint hover:text-primary"
                    >
                      <MdiIcon path={ICONS.upload} size={15} />
                      <span>{cs ? "Importovat JSON preset" : "Import JSON preset"}</span>
                    </button>
                  </div>

                  {presetLoadedName && (
                    <div className="flex items-center gap-2 rounded-2xl border border-success-line bg-success-tint px-3.5 py-2 text-xs font-medium text-success">
                      <MdiIcon path={ICONS.checkCircle} size={16} />
                      <span>
                        {cs
                          ? `Aplikováno nastavení z presetu: ${presetLoadedName}`
                          : `Loaded settings from preset: ${presetLoadedName}`}
                      </span>
                    </div>
                  )}

                  <label className="block space-y-1.5">
                    <span className="text-xs font-semibold text-fg-body">
                      {cs ? "Název projektu" : "Project title"}
                    </span>
                    <input
                      value={draft.title}
                      onChange={(e) => setDraft((p) => ({ ...p, title: e.target.value }))}
                      placeholder={cs ? "Např. Rodinné Dobble, Zvířátka..." : "e.g. Family Dobble, Animals..."}
                      className="w-full rounded-xl border border-line bg-surface px-3.5 py-2.5 text-sm font-semibold text-fg outline-none transition-colors focus:border-primary focus:ring-2 focus:ring-primary/15"
                    />
                  </label>

                  <div className="space-y-2">
                    <span className="text-xs font-semibold text-fg-body">
                      {cs ? "Počet symbolů na jedné kartě" : "Symbols per card"}
                    </span>
                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                      {VARIANTS.map((v) => {
                        const active = draft.settings.symbolsPerCard === v.symbolsPerCard;
                        const meta = VARIANT_META[v.symbolsPerCard];
                        return (
                          <button
                            key={v.symbolsPerCard}
                            type="button"
                            onClick={() => updateDraftSettings({ symbolsPerCard: v.symbolsPerCard })}
                            className={`flex flex-col items-start rounded-2xl border p-3.5 text-left transition-all ${
                              active
                                ? "border-primary bg-accent-tint shadow-[0_0_0_2px_rgba(37,99,235,0.14)]"
                                : "border-line bg-surface hover:border-line-strong hover:bg-canvas-hover"
                            }`}
                          >
                            <div className="flex w-full items-center justify-between">
                              <span
                                className={`text-xl font-bold tabular-nums ${
                                  active ? "text-primary" : "text-fg"
                                }`}
                              >
                                {v.symbolsPerCard}
                              </span>
                              <span className="rounded-full bg-surface-muted px-2 py-0.5 text-[10px] font-semibold text-fg-muted">
                                {v.fieldLabel}
                              </span>
                            </div>
                            <div className="mt-1 text-xs font-semibold text-fg">
                              {v.totalCards} {cs ? "karet / symbolů" : "cards / symbols"}
                            </div>
                            <div className="mt-0.5 text-[11px] text-fg-muted">
                              {cs ? meta.csTag : meta.enTag}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* STEP 2: Images & Bulk Text + Crop & Replace */}
              {step === 2 && (
                <div className="space-y-5 rounded-3xl border border-line bg-surface p-6 shadow-xs">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <span className="text-xs font-bold uppercase tracking-wider text-primary">
                        {cs ? "Krok 2 ze 4" : "Step 2 of 4"}
                      </span>
                      <h1 className="mt-1 text-xl font-bold text-fg">
                        {cs ? "Nahraj fotky nebo vlož texty" : "Upload photos or enter texts"}
                      </h1>
                      <p className="mt-0.5 text-xs text-fg-muted">
                        {cs
                          ? "Můžeš libovolně kombinovat fotky (včetně Ctrl+V) i textové symboly. Pokračovat můžeš i s neúplnou sadou."
                          : "Mix images (including Ctrl+V paste) and text symbols freely. You can also continue with an incomplete set."}
                      </p>
                    </div>

                    {/* Progress Pill */}
                    <div className="flex flex-col items-end gap-1">
                      <div className="flex items-center gap-2 text-xs font-bold tabular-nums">
                        <span className={draft.symbols.length >= variant.totalSymbols ? "text-success" : "text-primary"}>
                          {draft.symbols.length} / {variant.totalSymbols} {cs ? "symbolů" : "symbols"}
                        </span>
                      </div>
                      <div className="h-2 w-44 overflow-hidden rounded-full bg-surface-muted">
                        <div
                          className={`h-full rounded-full transition-all ${
                            draft.symbols.length >= variant.totalSymbols ? "bg-success-accent" : "bg-primary"
                          }`}
                          style={{ width: `${fillPct}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Smart Variant Suggestion Banner */}
                  {suggestedVariant && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-accent-selected bg-accent-tint px-4 py-2.5 text-xs">
                      <span className="font-medium text-fg-body">
                        {cs
                          ? `Máš už ${draft.symbols.length} symbolů (aktuální varianta pojme ${variant.totalSymbols}). Chceš rovnou přepnout na ${suggestedVariant.symbolsPerCard} symbolů na kartě (${suggestedVariant.totalCards} karet)?`
                          : `You have ${draft.symbols.length} symbols (current deck uses ${variant.totalSymbols}). Switch to ${suggestedVariant.symbolsPerCard} symbols/card (${suggestedVariant.totalCards} cards)?`}
                      </span>
                      <button
                        type="button"
                        onClick={() => updateDraftSettings({ symbolsPerCard: suggestedVariant.symbolsPerCard })}
                        className="rounded-full bg-primary px-3.5 py-1 text-xs font-semibold text-on-fill hover:bg-primary-hover"
                      >
                        {cs
                          ? `Přepnout na ${suggestedVariant.symbolsPerCard} (${suggestedVariant.totalCards})`
                          : `Switch to ${suggestedVariant.symbolsPerCard} (${suggestedVariant.totalCards})`}
                      </button>
                    </div>
                  )}

                  {/* Combined Input Zone: Images Dropzone + Bulk Text Box */}
                  <div className="grid gap-4 md:grid-cols-2">
                    <div
                      onDragOver={(e) => {
                        e.preventDefault();
                        setDragOver(true);
                      }}
                      onDragLeave={() => setDragOver(false)}
                      onDrop={(e) => {
                        e.preventDefault();
                        setDragOver(false);
                        if (e.dataTransfer.files?.length) void appendImagesToDraft(e.dataTransfer.files);
                      }}
                      onClick={() => addImagesInputRef.current?.click()}
                      className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-5 py-7 text-center transition-colors ${
                        dragOver
                          ? "border-primary bg-accent-tint"
                          : "border-line-strong bg-surface-subtle hover:border-primary hover:bg-accent-tint/40"
                      }`}
                    >
                      <div className="mb-2 flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-surface text-primary">
                        <MdiIcon path={ICONS.imageAdd} size={26} />
                      </div>
                      <div className="text-sm font-semibold text-fg">
                        {cs ? "Přetáhni fotky sem nebo klikni pro výběr" : "Drop photos here or click to browse"}
                      </div>
                      <div className="mt-1 text-xs text-fg-muted">
                        {cs
                          ? "PNG, JPG, WEBP, SVG · můžete vybrat více souborů i vložit Ctrl+V"
                          : "PNG, JPG, WEBP, SVG · multi-select & Ctrl+V supported"}
                      </div>
                    </div>

                    <div className="flex flex-col justify-between rounded-2xl border border-line bg-surface-subtle p-4">
                      <div className="mb-1.5 flex items-center justify-between">
                        <span className="flex items-center gap-1.5 text-xs font-semibold text-fg">
                          <MdiIcon path={ICONS.text} size={16} className="text-primary" />
                          {cs ? "Hromadné vložení textů (1 řádek = 1 symbol)" : "Bulk text symbols (1 line = 1 symbol)"}
                        </span>
                      </div>
                      <textarea
                        rows={4}
                        value={bulkText}
                        onChange={(e) => setBulkText(e.target.value)}
                        placeholder={cs ? "slunce\nmrak\nduha\n..." : "sun\ncloud\nrainbow\n..."}
                        className="w-full resize-none rounded-xl border border-line bg-surface px-3 py-2 text-xs text-fg outline-none focus:border-primary"
                      />
                      <div className="mt-2 flex justify-end">
                        <button
                          type="button"
                          disabled={!bulkText.trim()}
                          onClick={handleAddBulkTexts}
                          className="inline-flex items-center gap-1.5 rounded-full bg-accent-surface px-3.5 py-1.5 text-xs font-semibold text-primary hover:bg-accent-selected disabled:opacity-40"
                        >
                          <MdiIcon path={ICONS.plus} size={15} />
                          <span>{cs ? "Přidat texty do sady" : "Add texts to deck"}</span>
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Toolbar above uploaded items: Global Crop Shape + Fill captions + Fill samples */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line-subtle pt-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-fg-secondary">
                        {cs ? "Výřez všech fotek:" : "Crop all photos:"}
                      </span>
                      <div className="inline-flex rounded-xl bg-surface-muted p-0.5">
                        {(
                          [
                            ["free", cs ? "Volný" : "Free"],
                            ["square", cs ? "Čtverec 1:1" : "Square 1:1"],
                            ["circle", cs ? "Kruh" : "Circle"],
                          ] as const
                        ).map(([sh, lbl]) => (
                          <button
                            key={sh}
                            type="button"
                            onClick={() => void handleApplyGlobalCropShape(sh)}
                            className={`rounded-lg px-2.5 py-1 text-xs font-medium ${
                              globalCropShape === sh
                                ? "bg-surface text-primary shadow-2xs"
                                : "text-fg-secondary hover:text-fg"
                            }`}
                          >
                            {lbl}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {draft.symbols.some((s) => s.kind === "image" && s.filename) && (
                        <button
                          type="button"
                          onClick={() =>
                            setDraft((p) => ({
                              ...p,
                              symbols: p.symbols.map((s) =>
                                s.kind === "image" && s.filename ? { ...s, caption: s.filename } : s,
                              ),
                            }))
                          }
                          className="inline-flex items-center gap-1 rounded-full border border-line bg-surface px-3 py-1 text-xs font-medium text-fg-body hover:border-line-strong hover:bg-canvas-hover"
                        >
                          <MdiIcon path={ICONS.textColor} size={14} />
                          <span>{cs ? "Popisky z názvů souborů" : "Captions from filenames"}</span>
                        </button>
                      )}
                      {draft.symbols.length < variant.totalSymbols && (
                        <button
                          type="button"
                          onClick={handleFillRemainingWithSample}
                          className="inline-flex items-center gap-1 rounded-full border border-accent-selected bg-accent-tint px-3 py-1 text-xs font-semibold text-primary hover:bg-accent-selected"
                        >
                          <MdiIcon path={ICONS.autoFix} size={14} />
                          <span>
                            {cs
                              ? `Doplnit zbytek (${variant.totalSymbols - draft.symbols.length}) ukázkami`
                              : `Fill remaining (${variant.totalSymbols - draft.symbols.length}) with samples`}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Grid of uploaded symbols with inline caption, Crop, Replace, Delete */}
                  {draft.symbols.length > 0 ? (
                    <div className="grid max-h-[290px] grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
                      {draft.symbols.map((sym, idx) => (
                        <div
                          key={sym.id}
                          className="flex items-center gap-2 rounded-xl border border-line bg-surface-subtle p-2"
                        >
                          <div
                            className={`relative flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden border border-line bg-surface ${
                              sym.kind === "image" && sym.crop.shape === "circle"
                                ? "rounded-full"
                                : "rounded-lg"
                            }`}
                          >
                            <span className="absolute left-0.5 top-0 rounded bg-surface/85 px-1 text-[9px] font-bold text-fg-muted">
                              {idx + 1}
                            </span>
                            {sym.kind === "image" && (sym.croppedDataUrl || sym.imageDataUrl) ? (
                              <img
                                src={sym.croppedDataUrl || sym.imageDataUrl}
                                alt=""
                                className="h-full w-full object-contain"
                              />
                            ) : (
                              <span className="truncate px-1 text-xs font-bold text-fg">
                                {sym.caption || "Aa"}
                              </span>
                            )}
                          </div>

                          <input
                            value={sym.caption}
                            onChange={(e) =>
                              setDraft((p) => ({
                                ...p,
                                symbols: p.symbols.map((s) =>
                                  s.id === sym.id ? { ...s, caption: e.target.value } : s,
                                ),
                              }))
                            }
                            placeholder={cs ? "Volitelný popisek..." : "Optional caption..."}
                            className="min-w-0 flex-1 rounded-lg border border-transparent bg-transparent px-1.5 py-1 text-xs font-medium text-fg outline-none hover:border-line hover:bg-surface focus:border-primary focus:bg-surface"
                          />

                          <div className="flex shrink-0 items-center gap-0.5">
                            {sym.kind === "image" && (
                              <button
                                type="button"
                                onClick={() => setCropSymbolId(sym.id)}
                                title={cs ? "Ořezat obrázek" : "Crop image"}
                                className="flex h-7 w-7 items-center justify-center rounded-lg text-fg-muted hover:bg-surface hover:text-primary"
                              >
                                <MdiIcon path={ICONS.crop} size={15} />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setReplaceTargetId(sym.id);
                                replaceImageInputRef.current?.click();
                              }}
                              title={cs ? "Nahradit obrázek" : "Replace image"}
                              className="flex h-7 w-7 items-center justify-center rounded-lg text-fg-muted hover:bg-surface hover:text-primary"
                            >
                              <MdiIcon path={ICONS.imageReplace} size={15} />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setDraft((p) => ({
                                  ...p,
                                  symbols: p.symbols.filter((s) => s.id !== sym.id),
                                }))
                              }
                              title={cs ? "Smazat" : "Delete"}
                              className="flex h-7 w-7 items-center justify-center rounded-lg text-fg-muted hover:bg-danger-tint hover:text-danger"
                            >
                              <MdiIcon path={ICONS.delete} size={15} />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="rounded-2xl border border-line-subtle bg-canvas px-4 py-4 text-center text-xs text-fg-muted">
                      {cs
                        ? "Zatím nejsou nahrané žádné symboly — můžeš je přidat výše, doplnit ukázkami, nebo rovnou pokračovat dál s placeholdery."
                        : "No symbols added yet — upload above, fill with samples, or continue with placeholders."}
                    </div>
                  )}
                </div>
              )}

              {/* STEP 3: Front Card Style & Captions + Live Front Preview */}
              {step === 3 && (
                <div className="grid gap-6 lg:grid-cols-[1fr_390px]">
                  <div className="space-y-5 rounded-3xl border border-line bg-surface p-6 shadow-xs">
                    <div>
                      <span className="text-xs font-bold uppercase tracking-wider text-primary">
                        {cs ? "Krok 3 ze 4" : "Step 3 of 4"}
                      </span>
                      <h1 className="mt-1 text-xl font-bold text-fg">
                        {cs ? "Vzhled přední strany & popisky" : "Front card style & captions"}
                      </h1>
                    </div>

                    {/* Shape & Border */}
                    <div className="space-y-3 border-b border-line-subtle pb-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-fg-body">
                          {cs ? "Tvar karty" : "Card shape"}
                        </span>
                        <div className="inline-flex rounded-xl bg-surface-muted p-0.5">
                          {(
                            [
                              ["circle", cs ? "Kruh" : "Circle", ICONS.circle],
                              ["rounded", cs ? "Zaoblený" : "Rounded", ICONS.rounded],
                              ["square", cs ? "Čtverec" : "Square", ICONS.square],
                            ] as const
                          ).map(([sh, lbl, icon]) => (
                            <button
                              key={sh}
                              type="button"
                              onClick={() => updateDraftSettings({ cardShape: sh })}
                              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium ${
                                draft.settings.cardShape === sh
                                  ? "bg-surface text-primary shadow-2xs"
                                  : "text-fg-secondary"
                              }`}
                            >
                              <MdiIcon path={icon} size={14} />
                              <span>{lbl}</span>
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="flex items-center gap-2 text-xs font-semibold text-fg-body">
                          <input
                            type="checkbox"
                            checked={draft.settings.borderEnabled}
                            onChange={(e) => updateDraftSettings({ borderEnabled: e.target.checked })}
                            className="accent-primary"
                          />
                          <span>{cs ? "Barevný okraj karet (střídání barev)" : "Colored borders (cycling)"}</span>
                        </label>
                        <label className="flex items-center gap-1.5 text-xs font-medium text-fg-muted">
                          <span>{cs ? "Pozadí karty" : "Card bg"}</span>
                          <input
                            type="color"
                            value={draft.settings.cardBgColor}
                            onChange={(e) => updateDraftSettings({ cardBgColor: e.target.value })}
                            className="h-6 w-7 cursor-pointer rounded border border-line"
                          />
                        </label>
                      </div>

                      {draft.settings.borderEnabled && (
                        <div className="flex flex-wrap gap-1.5">
                          {DEFAULT_BORDER_PALETTE.map((hex) => {
                            const active = draft.settings.borderColors.includes(hex);
                            return (
                              <button
                                key={hex}
                                type="button"
                                onClick={() => toggleBorderColor(hex)}
                                style={{ backgroundColor: hex }}
                                className={`h-6 w-6 rounded-full border-2 transition-transform hover:scale-110 ${
                                  active ? "scale-110 border-fg ring-2 ring-primary/30" : "border-white shadow-xs"
                                }`}
                              />
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Rotation, Size Variation & Margins */}
                    <div className="space-y-3 border-b border-line-subtle pb-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-fg-body">
                          {cs ? "Náhodné otáčení symbolů" : "Random symbol rotation"}
                        </span>
                        <div className="inline-flex rounded-xl bg-surface-muted p-0.5">
                          {(
                            [
                              ["full", "0–360°"],
                              ["limited", "±45°"],
                              ["step90", "90°"],
                              ["none", "0°"],
                            ] as const
                          ).map(([rot, lbl]) => (
                            <button
                              key={rot}
                              type="button"
                              onClick={() => updateDraftSettings({ rotationMode: rot })}
                              className={`rounded-lg px-2.5 py-1 text-xs font-medium ${
                                draft.settings.rotationMode === rot
                                  ? "bg-surface text-primary shadow-2xs"
                                  : "text-fg-secondary"
                              }`}
                            >
                              {lbl}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="grid gap-3 sm:grid-cols-3">
                        <label className="space-y-1">
                          <div className="flex justify-between text-xs font-medium text-fg-body">
                            <span>{cs ? "Rozdíly velikostí" : "Size variation"}</span>
                            <span className="font-semibold text-primary">{draft.settings.sizeVariation}%</span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={100}
                            value={draft.settings.sizeVariation}
                            onChange={(e) => updateDraftSettings({ sizeVariation: Number(e.target.value) })}
                            className="w-full"
                          />
                        </label>
                        <label className="space-y-1">
                          <div className="flex justify-between text-xs font-medium text-fg-body">
                            <span>{cs ? "Mezera symbolů" : "Symbol gap"}</span>
                            <span className="font-semibold text-primary">{draft.settings.symbolGap}</span>
                          </div>
                          <input
                            type="range"
                            min={4}
                            max={36}
                            value={draft.settings.symbolGap}
                            onChange={(e) => updateDraftSettings({ symbolGap: Number(e.target.value) })}
                            className="w-full"
                          />
                        </label>
                        <label className="space-y-1">
                          <div className="flex justify-between text-xs font-medium text-fg-body">
                            <span>{cs ? "Bezpečný okraj" : "Edge margin"}</span>
                            <span className="font-semibold text-primary">{draft.settings.edgePadding}</span>
                          </div>
                          <input
                            type="range"
                            min={12}
                            max={60}
                            value={draft.settings.edgePadding}
                            onChange={(e) => updateDraftSettings({ edgePadding: Number(e.target.value) })}
                            className="w-full"
                          />
                        </label>
                      </div>
                    </div>

                    {/* Captions */}
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="flex items-center gap-2 text-xs font-semibold text-fg-body">
                          <input
                            type="checkbox"
                            checked={draft.settings.caption.enabled}
                            onChange={(e) => updateDraftCaption({ enabled: e.target.checked })}
                            className="accent-primary"
                          />
                          <span>{cs ? "Zobrazovat popisky pod obrázky" : "Show captions under images"}</span>
                        </label>
                        <button
                          type="button"
                          onClick={() =>
                            setDraft((p) => ({
                              ...p,
                              symbols: p.symbols.map((s) =>
                                s.kind === "image" && s.filename ? { ...s, caption: s.filename } : s,
                              ),
                            }))
                          }
                          className="rounded-full border border-line bg-surface-subtle px-3 py-1 text-[11px] font-semibold text-fg-body hover:border-line-strong hover:text-primary"
                        >
                          {cs ? "Předvyplnit z názvů souborů" : "Fill from filenames"}
                        </button>
                      </div>

                      {draft.settings.caption.enabled && (
                        <div className="grid gap-3 sm:grid-cols-2">
                          <label className="space-y-1">
                            <div className="flex justify-between text-xs font-medium text-fg-body">
                              <span>{cs ? "Odsazení textu od obrázku" : "Caption gap"}</span>
                              <span className="font-semibold text-primary">{draft.settings.caption.gap} u</span>
                            </div>
                            <input
                              type="range"
                              min={0}
                              max={40}
                              value={draft.settings.caption.gap}
                              onChange={(e) => updateDraftCaption({ gap: Number(e.target.value) })}
                              className="w-full"
                            />
                          </label>
                          <label className="space-y-1">
                            <div className="flex justify-between text-xs font-medium text-fg-body">
                              <span>{cs ? "Velikost písma" : "Font size"}</span>
                              <span className="font-semibold text-primary">{draft.settings.caption.fontSize} px</span>
                            </div>
                            <input
                              type="range"
                              min={18}
                              max={44}
                              value={draft.settings.caption.fontSize}
                              onChange={(e) => updateDraftCaption({ fontSize: Number(e.target.value) })}
                              className="w-full"
                            />
                          </label>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Sticky Live Front Card Preview */}
                  <div className="flex flex-col items-center justify-center rounded-3xl border border-line bg-surface p-5 shadow-xs">
                    <div className="mb-3 flex w-full items-center justify-between">
                      <span className="text-xs font-bold text-fg-secondary">
                        {cs ? `Živý náhled — Karta #${safePreviewCard + 1}` : `Live Preview — Card #${safePreviewCard + 1}`}
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setPreviewCardIdx((i) => (i - 1 + deck.length) % deck.length)}
                          className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-surface-muted"
                        >
                          <MdiIcon path={ICONS.chevronLeft} size={17} />
                        </button>
                        <button
                          type="button"
                          onClick={() => setPreviewCardIdx((i) => (i + 1) % deck.length)}
                          className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-surface-muted"
                        >
                          <MdiIcon path={ICONS.chevronRight} size={17} />
                        </button>
                      </div>
                    </div>

                    <div className="my-2 drop-shadow-[0_10px_24px_rgba(15,23,42,0.10)]">
                      <CardSvg
                        cardIndex={safePreviewCard}
                        symbolIndices={deck[safePreviewCard] ?? []}
                        symbols={draft.symbols}
                        settings={draft.settings}
                        overrides={{}}
                        sizePx={290}
                      />
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        updateDraftSettings({ seed: Math.floor(Math.random() * 99999) + 1 })
                      }
                      className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-accent-surface px-4 py-1.5 text-xs font-semibold text-primary hover:bg-accent-selected"
                    >
                      <MdiIcon path={ICONS.shuffle} size={15} />
                      <span>{cs ? "Přemíchat rozložení a otočení" : "Shuffle layout & angles"}</span>
                    </button>
                  </div>
                </div>
              )}

              {/* STEP 4: Backside & Print Sheet + Live Back Preview */}
              {step === 4 && (
                <div className="grid gap-6 lg:grid-cols-[1fr_390px]">
                  <div className="space-y-5 rounded-3xl border border-line bg-surface p-6 shadow-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="text-xs font-bold uppercase tracking-wider text-primary">
                          {cs ? "Krok 4 ze 4" : "Step 4 of 4"}
                        </span>
                        <h1 className="mt-1 text-xl font-bold text-fg">
                          {cs ? "Zadní strana & tiskový arch" : "Card back & print sheet"}
                        </h1>
                      </div>
                      <label className="flex items-center gap-2 rounded-full border border-line bg-surface-subtle px-3 py-1.5 text-xs font-semibold text-fg">
                        <input
                          type="checkbox"
                          checked={draft.settings.backside.enabled}
                          onChange={(e) => updateDraftBackside({ enabled: e.target.checked })}
                          className="accent-primary"
                        />
                        <span>{cs ? "Přidat zadní stranu" : "Include card back"}</span>
                      </label>
                    </div>

                    {draft.settings.backside.enabled && (
                      <div className="space-y-3.5 border-b border-line-subtle pb-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-fg-body">
                            {cs ? "Obsah zadní strany" : "Back content"}
                          </span>
                          <div className="inline-flex rounded-xl bg-surface-muted p-0.5">
                            {(
                              [
                                ["text", "Text"],
                                ["image", cs ? "Obrázek" : "Image"],
                                ["both", cs ? "Obojí" : "Both"],
                              ] as const
                            ).map(([m, lbl]) => (
                              <button
                                key={m}
                                type="button"
                                onClick={() => updateDraftBackside({ mode: m })}
                                className={`rounded-lg px-3 py-1 text-xs font-semibold ${
                                  draft.settings.backside.mode === m
                                    ? "bg-surface text-primary shadow-2xs"
                                    : "text-fg-secondary"
                                }`}
                              >
                                {lbl}
                              </button>
                            ))}
                          </div>
                        </div>

                        {(draft.settings.backside.mode === "text" ||
                          draft.settings.backside.mode === "both") && (
                          <div className="flex items-center gap-2">
                            <input
                              value={draft.settings.backside.text}
                              onChange={(e) => updateDraftBackside({ text: e.target.value })}
                              placeholder={cs ? "Text na zadní straně" : "Text on card back"}
                              className="flex-1 rounded-xl border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-fg outline-none focus:border-primary"
                            />
                            <input
                              type="color"
                              value={draft.settings.backside.textColor}
                              onChange={(e) => updateDraftBackside({ textColor: e.target.value })}
                              className="h-8 w-8 cursor-pointer rounded-lg border border-line"
                            />
                          </div>
                        )}

                        {(draft.settings.backside.mode === "image" ||
                          draft.settings.backside.mode === "both") && (
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => backsideImageInputRef.current?.click()}
                              className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface-subtle px-3 py-1.5 text-xs font-semibold text-fg-body hover:border-primary hover:bg-accent-tint hover:text-primary"
                            >
                              <MdiIcon path={ICONS.imageAdd} size={15} />
                              <span>
                                {draft.settings.backside.imageDataUrl
                                  ? cs
                                    ? "Nahradit obrázek"
                                    : "Replace image"
                                  : cs
                                    ? "Nahrát obrázek zadní strany"
                                    : "Upload backside image"}
                              </span>
                            </button>
                            {draft.settings.backside.mode === "image" && (
                              <div className="inline-flex rounded-lg bg-surface-muted p-0.5">
                                <button
                                  type="button"
                                  onClick={() => updateDraftBackside({ imageFit: "contain" })}
                                  className={`rounded-md px-2.5 py-1 text-[11px] font-medium ${
                                    draft.settings.backside.imageFit === "contain"
                                      ? "bg-surface text-primary shadow-2xs"
                                      : "text-fg-secondary"
                                  }`}
                                >
                                  Contain
                                </button>
                                <button
                                  type="button"
                                  onClick={() => updateDraftBackside({ imageFit: "cover" })}
                                  className={`rounded-md px-2.5 py-1 text-[11px] font-medium ${
                                    draft.settings.backside.imageFit === "cover"
                                      ? "bg-surface text-primary shadow-2xs"
                                      : "text-fg-secondary"
                                  }`}
                                >
                                  Cover
                                </button>
                              </div>
                            )}
                          </div>
                        )}

                        <div className="grid gap-3 sm:grid-cols-2">
                          <label className="space-y-1">
                            <div className="flex justify-between text-xs font-medium text-fg-body">
                              <span>{cs ? "Velikost motivu" : "Motif scale"}</span>
                              <span className="font-semibold text-primary">
                                {draft.settings.backside.motifScale} %
                              </span>
                            </div>
                            <input
                              type="range"
                              min={15}
                              max={120}
                              value={draft.settings.backside.motifScale}
                              onChange={(e) =>
                                updateDraftBackside({ motifScale: Number(e.target.value) })
                              }
                              className="w-full"
                            />
                          </label>
                          <label className="space-y-1">
                            <div className="flex justify-between text-xs font-medium text-fg-body">
                              <span>{cs ? "Přesah zadní strany (bleed)" : "Backside bleed (mm)"}</span>
                              <span className="font-semibold text-primary">
                                {draft.settings.backside.bleedMm >= 0 ? "+" : ""}
                                {draft.settings.backside.bleedMm} mm
                              </span>
                            </div>
                            <input
                              type="range"
                              min={-5}
                              max={10}
                              step={0.5}
                              value={draft.settings.backside.bleedMm}
                              onChange={(e) =>
                                updateDraftBackside({ bleedMm: Number(e.target.value) })
                              }
                              className="w-full"
                            />
                          </label>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-medium text-fg-body">
                              {cs ? "Pozadí:" : "Bg:"}
                            </span>
                            {["#eaf1fb", "#f0fdf4", "#fef3c7", "#fce7f3", "#f3e8ff", "#ffffff"].map(
                              (bg) => (
                                <button
                                  key={bg}
                                  type="button"
                                  onClick={() => updateDraftBackside({ bgColor: bg })}
                                  style={{ backgroundColor: bg }}
                                  className={`h-5 w-5 rounded-full border ${
                                    draft.settings.backside.bgColor === bg
                                      ? "border-primary ring-2 ring-primary/25"
                                      : "border-line-strong"
                                  }`}
                                />
                              ),
                            )}
                          </div>

                          <div className="inline-flex rounded-lg bg-surface-muted p-0.5">
                            {(
                              [
                                ["none", cs ? "Bez vzoru" : "None"],
                                ["dots", cs ? "Tečky" : "Dots"],
                                ["rings", cs ? "Kruhy" : "Rings"],
                                ["grid", cs ? "Mřížka" : "Grid"],
                              ] as const
                            ).map(([pat, lbl]) => (
                              <button
                                key={pat}
                                type="button"
                                onClick={() => updateDraftBackside({ pattern: pat })}
                                className={`rounded-md px-2 py-0.5 text-[11px] font-medium ${
                                  draft.settings.backside.pattern === pat
                                    ? "bg-surface text-primary shadow-2xs"
                                    : "text-fg-secondary"
                                }`}
                              >
                                {lbl}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Paper Size & Cards Per Sheet / Exact mm */}
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-fg-body">
                          {cs ? "Tiskový arch a velikost karet" : "Paper & card sizing"}
                        </span>
                        <select
                          value={draft.settings.print.paperSize}
                          onChange={(e) =>
                            updateDraftPrint({ paperSize: e.target.value as PaperSize })
                          }
                          className="rounded-lg border border-line bg-surface px-2.5 py-1 text-xs font-semibold"
                        >
                          <option value="A4">A4 (210 × 297 mm)</option>
                          <option value="A3">A3 (297 × 420 mm)</option>
                          <option value="Letter">Letter (216 × 279 mm)</option>
                        </select>
                      </div>

                      <div className="flex flex-wrap items-center gap-3">
                        <div className="inline-flex rounded-xl bg-surface-muted p-0.5">
                          <button
                            type="button"
                            onClick={() => updateDraftPrint({ sizingMode: "per-page" })}
                            className={`rounded-lg px-2.5 py-1 text-xs font-medium ${
                              draft.settings.print.sizingMode === "per-page"
                                ? "bg-surface text-primary shadow-2xs"
                                : "text-fg-secondary"
                            }`}
                          >
                            {cs ? "Karet na arch" : "Cards per sheet"}
                          </button>
                          <button
                            type="button"
                            onClick={() => updateDraftPrint({ sizingMode: "exact-mm" })}
                            className={`rounded-lg px-2.5 py-1 text-xs font-medium ${
                              draft.settings.print.sizingMode === "exact-mm"
                                ? "bg-surface text-primary shadow-2xs"
                                : "text-fg-secondary"
                            }`}
                          >
                            {cs ? "Přesný rozměr (mm)" : "Exact size (mm)"}
                          </button>
                        </div>

                        {draft.settings.print.sizingMode === "per-page" ? (
                          <div className="flex flex-wrap gap-1">
                            {([1, 2, 3, 4, 6, 8, 9, 12] as const).map((n) => (
                              <button
                                key={n}
                                type="button"
                                onClick={() => updateDraftPrint({ cardsPerPage: n })}
                                className={`h-7 min-w-8 rounded-lg border px-2 text-xs font-semibold tabular-nums ${
                                  draft.settings.print.cardsPerPage === n
                                    ? "border-primary bg-accent-tint text-primary"
                                    : "border-line bg-surface text-fg-secondary hover:border-line-strong"
                                }`}
                              >
                                {n}
                              </button>
                            ))}
                          </div>
                        ) : (
                          <label className="flex items-center gap-1.5 text-xs font-semibold">
                            <input
                              type="number"
                              min={30}
                              max={190}
                              value={draft.settings.print.exactCardMm}
                              onChange={(e) =>
                                updateDraftPrint({ exactCardMm: Number(e.target.value) || 85 })
                              }
                              className="h-7 w-20 rounded-lg border border-line bg-surface px-2 text-xs font-bold text-primary tabular-nums"
                            />
                            <span className="text-fg-muted">mm</span>
                          </label>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line-subtle bg-canvas px-4 py-2.5 text-xs">
                        <span className="font-medium text-fg-secondary">
                          {cs ? "Výsledná velikost karty:" : "Card diameter:"}{" "}
                          <strong className="text-fg">{sheetGeom.cardSizeMm} mm</strong> ({sheetGeom.perPage}/arch)
                        </span>
                        <span className="font-semibold text-primary tabular-nums">
                          {cs
                            ? `Celkem ${totalPages} stran (${totalFrontSheets} předních${
                                draft.settings.backside.enabled ? ` + ${totalFrontSheets} zadních` : ""
                              })`
                            : `${totalPages} pages total (${totalFrontSheets} front${
                                draft.settings.backside.enabled ? ` + ${totalFrontSheets} back` : ""
                              })`}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Sticky Live Back Card Preview */}
                  <div className="flex flex-col items-center justify-center rounded-3xl border border-line bg-surface p-5 shadow-xs">
                    <div className="mb-2 flex w-full items-center justify-between">
                      <span className="text-xs font-bold text-fg-secondary">
                        {draft.settings.backside.enabled
                          ? cs
                            ? "Živý náhled zadní strany"
                            : "Live backside preview"
                          : cs
                            ? "Zadní strana vypnuta"
                            : "Card back disabled"}
                      </span>
                      {draft.settings.backside.enabled && (
                        <span className="rounded-full bg-accent-tint px-2 py-0.5 text-[11px] font-semibold text-primary tabular-nums">
                          {draft.settings.backside.motifScale}% ·{" "}
                          {draft.settings.backside.bleedMm >= 0 ? "+" : ""}
                          {draft.settings.backside.bleedMm} mm
                        </span>
                      )}
                    </div>

                    {draft.settings.backside.enabled ? (
                      <div className="my-1 drop-shadow-[0_10px_24px_rgba(15,23,42,0.10)]">
                        <BackCardSvg
                          settings={draft.settings}
                          sizePx={320}
                          cardSizeMm={sheetGeom.cardSizeMm}
                        />
                      </div>
                    ) : (
                      <div className="my-6 flex h-56 w-56 flex-col items-center justify-center rounded-full border-2 border-dashed border-line-strong bg-canvas text-center text-xs text-fg-muted">
                        <MdiIcon path={ICONS.flip} size={28} className="mb-2 opacity-40" />
                        <span>{cs ? "Tisknou se jen přední strany" : "Front sides only"}</span>
                      </div>
                    )}

                    <p className="mt-2 text-center text-[11px] text-fg-muted">
                      {cs
                        ? "Čárkovaná modrá linka ukazuje přesnou velikost přední karty — vše za ní je bezpečnostní přesah (bleed)."
                        : "Dashed blue line marks the exact front card size; area beyond it is bleed tolerance."}
                    </p>
                  </div>
                </div>
              )}
            </div>
          </main>

          {/* Bottom Wizard Navigation Footer (always pinned & visible) */}
          <footer className="z-20 flex h-16 shrink-0 items-center justify-between border-t border-line bg-surface px-6 shadow-[0_-4px_16px_rgba(15,23,42,0.05)]">
            <button
              type="button"
              onClick={() => {
                if (step === 1) onModeChange("hub");
                else setStep((s) => (s - 1) as 1 | 2 | 3 | 4);
              }}
              className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-4 py-2 text-xs font-semibold text-fg-body hover:border-line-strong hover:bg-surface-muted"
            >
              <MdiIcon path={ICONS.chevronLeft} size={16} />
              <span>
                {step === 1
                  ? cs
                    ? "Zpět na rozcestník"
                    : "Back to home"
                  : cs
                    ? "Zpět"
                    : "Back"}
              </span>
            </button>

            <span className="hidden text-xs font-medium text-fg-muted sm:inline">
              {cs ? `Krok ${step} ze 4 · ${stepsMeta[step - 1].label}` : `Step ${step} of 4 · ${stepsMeta[step - 1].label}`}
            </span>

            <div className="flex items-center gap-2.5">
              {step < 4 ? (
                <button
                  type="button"
                  onClick={() => setStep((s) => (s + 1) as 1 | 2 | 3 | 4)}
                  className="inline-flex items-center gap-2 rounded-full bg-primary px-6 py-2.5 text-sm font-semibold text-on-fill shadow-sm transition-colors hover:bg-primary-hover"
                >
                  <span>
                    {cs
                      ? `Pokračovat (${stepsMeta[step].label})`
                      : `Continue (${stepsMeta[step].label})`}
                  </span>
                  <MdiIcon path={ICONS.chevronRight} size={18} />
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={exportingPdf}
                    onClick={() => void handleExportPdfDirectly()}
                    className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-4 py-2.5 text-xs font-semibold text-fg hover:border-line-strong hover:bg-canvas-hover disabled:opacity-50"
                  >
                    <MdiIcon path={ICONS.pdf} size={16} className="text-primary" />
                    <span>
                      {exportingPdf
                        ? cs
                          ? "Generuji PDF..."
                          : "Generating PDF..."
                        : cs
                          ? "Rovnou exportovat PDF"
                          : "Export PDF directly"}
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={exportingPdf}
                    onClick={() => onCompleteWizard({ ...draft, updatedAt: Date.now() })}
                    className="inline-flex items-center gap-2 rounded-full bg-primary px-6 py-2.5 text-sm font-semibold text-on-fill shadow-sm transition-colors hover:bg-primary-hover disabled:opacity-50"
                  >
                    <MdiIcon path={ICONS.check} size={18} />
                    <span>{cs ? "Pokračovat do editoru" : "Continue to editor"}</span>
                  </button>
                </>
              )}
            </div>
          </footer>
        </>
      )}

      {/* Crop Modal for Step 2 */}
      <CropModal
        lang={lang}
        symbol={cropSymbol}
        onClose={() => setCropSymbolId(null)}
        onSave={async (id, crop) => {
          const sym = draft.symbols.find((s) => s.id === id);
          if (!sym?.imageDataUrl) return;
          const croppedDataUrl = await bakeCroppedImage(sym.imageDataUrl, crop);
          setDraft((p) => ({
            ...p,
            symbols: p.symbols.map((s) => (s.id === id ? { ...s, crop, croppedDataUrl } : s)),
          }));
          onToast(cs ? "Ořez uložen" : "Crop saved");
        }}
        onApplyShapeToAll={async (sh) => {
          await handleApplyGlobalCropShape(sh);
          onToast(cs ? "Tvar výřezu použit na všechny fotky" : "Crop shape applied to all photos");
        }}
        onReplaceImage={(id) => {
          setReplaceTargetId(id);
          replaceImageInputRef.current?.click();
        }}
      />
    </div>
  );
}
