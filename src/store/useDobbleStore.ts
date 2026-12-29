import { useCallback, useEffect, useRef, useState } from "react";
import type {
  CropConfig,
  DobbleProject,
  DobbleSettings,
  Language,
  SlotOverride,
  SymbolItem,
} from "../types/dobble";
import { bakeCroppedImage, DEFAULT_CROP, normalizeUploadedImage } from "../lib/cropImage";
import { buildSampleSymbols } from "../lib/sampleDeck";
import { loadActiveProjectFromIdb, saveActiveProjectToIdb } from "../lib/storage";
import { getVariantInfo } from "../lib/math";

export const DEFAULT_BORDER_PALETTE = [
  "#2563eb",
  "#16a34a",
  "#ea580c",
  "#9333ea",
  "#dc2626",
  "#0891b2",
  "#ca8a04",
  "#db2777",
  "#4f46e5",
  "#059669",
  "#64748b",
  "#171717",
];

export function createDefaultSettings(): DobbleSettings {
  return {
    symbolsPerCard: 4,
    seed: 42,
    cardShape: "circle",
    cardBgColor: "#ffffff",
    layoutMode: "organic",
    rotationMode: "full",
    rotationMaxDeg: 45,
    sizeVariation: 65,
    symbolGap: 14,
    edgePadding: 28,
    borderEnabled: true,
    borderWidthMm: 1.5,
    borderColors: ["#2563eb", "#16a34a", "#ea580c", "#9333ea"],
    favoriteBorderColors: [],
    textSymbolColorMode: "colorful",
    textSymbolColor: "#171717",
    textSymbolFont: "Inter, sans-serif",
    caption: {
      enabled: true,
      fontFamily: "Inter, sans-serif",
      fontSize: 28,
      gap: 12,
      color: "#1e293b",
      pillBackground: true,
      pillColor: "rgba(255,255,255,0.94)",
      bold: true,
    },
    backside: {
      enabled: true,
      mode: "text",
      imageDataUrl: null,
      croppedImageDataUrl: null,
      imageCrop: { ...DEFAULT_CROP, shape: "square" },
      imageFit: "contain",
      imageOffsetX: 0,
      imageOffsetY: 0,
      imageRotation: 0,
      imageRadius: 0,
      imageOpacity: 100,
      imageFlipH: false,
      imageFlipV: false,
      imageFrameEnabled: false,
      imageFrameColor: "#2563eb",
      imageFrameWidth: 3,
      text: "DOBBLE",
      textColor: "#1d4ed8",
      textPosition: "below",
      textPill: false,
      fontFamily: "Inter, sans-serif",
      bgColor: "#eaf1fb",
      pattern: "dots",
      patternColor: "rgba(37, 99, 235, 0.14)",
      motifScale: 75,
      bleedMm: 3,
      showBorder: false,
      borderColor: "#2563eb",
      borderWidthMm: 1,
      showCutline: true,
      duplexEdge: "long",
      offsetXMm: 0,
      offsetYMm: 0,
    },
    print: {
      paperSize: "A4",
      sizingMode: "per-page",
      cardsPerPage: 4,
      exactCardMm: 85,
      pageMarginMm: 10,
      cardGapMm: 6,
      showCropMarks: true,
      duplexExportMode: "interleaved",
      dpi: 300,
    },
  };
}

export function createInitialProject(lang: Language = "cs"): DobbleProject {
  const settings = createDefaultSettings();
  const variant = getVariantInfo(settings.symbolsPerCard);
  return {
    version: 1,
    title: lang === "cs" ? "Moje hra Dobble" : "My Dobble Game",
    updatedAt: Date.now(),
    symbols: buildSampleSymbols(variant.totalSymbols, lang),
    settings,
    overrides: {},
  };
}

const MAX_HISTORY = 35;

export function useDobbleStore(lang: Language, persistEnabled = true) {
  const [project, setProjectRaw] = useState<DobbleProject>(() => createInitialProject(lang));
  const [hydrated, setHydrated] = useState(false);
  const [hasSavedProject, setHasSavedProject] = useState(false);
  const [saveState, setSaveState] = useState<"saved" | "saving">("saved");
  const pastRef = useRef<DobbleProject[]>([]);
  const futureRef = useRef<DobbleProject[]>([]);
  const [, setHistoryTick] = useState(0);

  // Load persisted project from IndexedDB on mount
  useEffect(() => {
    let active = true;
    void loadActiveProjectFromIdb().then((loaded) => {
      if (!active) return;
      if (loaded && loaded.settings && Array.isArray(loaded.symbols)) {
        // Merge with defaults in case newer fields were added
        const def = createDefaultSettings();
        const mergedSettings: DobbleSettings = {
          ...def,
          ...loaded.settings,
          caption: { ...def.caption, ...loaded.settings.caption },
          backside: { ...def.backside, ...loaded.settings.backside },
          print: { ...def.print, ...loaded.settings.print },
        };
        let symbols = loaded.symbols;
        const targetCount = getVariantInfo(mergedSettings.symbolsPerCard).totalSymbols;
        const isSampleOnly =
          symbols.length > 0 && symbols.every((s) => s.id.startsWith("sample-"));
        if (isSampleOnly && symbols.length !== targetCount) {
          const freshSample = buildSampleSymbols(targetCount, lang);
          symbols = freshSample.map((fresh, idx) =>
            idx < symbols.length ? symbols[idx] : fresh,
          );
        }
        setProjectRaw({
          ...loaded,
          symbols,
          settings: mergedSettings,
          overrides: loaded.overrides || {},
        });
        setHasSavedProject(true);
      }
      setHydrated(true);
    });
    return () => {
      active = false;
    };
  }, []);

  // Debounced auto-save to IndexedDB (only once user enters/commits a project)
  useEffect(() => {
    if (!hydrated || !persistEnabled) return;
    setSaveState("saving");
    const timer = window.setTimeout(() => {
      void saveActiveProjectToIdb(project).finally(() => {
        setSaveState("saved");
        setHasSavedProject(true);
      });
    }, 450);
    return () => window.clearTimeout(timer);
  }, [project, hydrated, persistEnabled]);

  const commit = useCallback(
    (updater: (prev: DobbleProject) => DobbleProject, recordHistory = true) => {
      setProjectRaw((prev) => {
        const next = updater(prev);
        if (next === prev) return prev;
        if (recordHistory) {
          pastRef.current = [...pastRef.current.slice(-(MAX_HISTORY - 1)), prev];
          futureRef.current = [];
          setHistoryTick((t) => t + 1);
        }
        return { ...next, updatedAt: Date.now() };
      });
    },
    [],
  );

  const undo = useCallback(() => {
    if (pastRef.current.length === 0) return false;
    setProjectRaw((cur) => {
      const previous = pastRef.current[pastRef.current.length - 1];
      pastRef.current = pastRef.current.slice(0, -1);
      futureRef.current = [cur, ...futureRef.current.slice(0, MAX_HISTORY - 1)];
      setHistoryTick((t) => t + 1);
      return previous;
    });
    return true;
  }, []);

  const redo = useCallback(() => {
    if (futureRef.current.length === 0) return false;
    setProjectRaw((cur) => {
      const next = futureRef.current[0];
      futureRef.current = futureRef.current.slice(1);
      pastRef.current = [...pastRef.current.slice(-(MAX_HISTORY - 1)), cur];
      setHistoryTick((t) => t + 1);
      return next;
    });
    return true;
  }, []);

  const updateSettings = useCallback(
    (patch: Partial<DobbleSettings>, recordHistory = true) => {
      commit(
        (p) => {
          const nextSettings = { ...p.settings, ...patch };
          let nextSymbols = p.symbols;
          let nextOverrides = p.overrides;

          // If switching deck size while using the built-in sample deck, auto-adjust
          // sample symbol count to match the new variant (7..91) so no placeholders appear!
          if (
            patch.symbolsPerCard !== undefined &&
            patch.symbolsPerCard !== p.settings.symbolsPerCard
          ) {
            nextOverrides = {};
            const isSampleOnly =
              p.symbols.length > 0 && p.symbols.every((s) => s.id.startsWith("sample-"));
            if (isSampleOnly) {
              const targetCount = getVariantInfo(patch.symbolsPerCard).totalSymbols;
              const freshSample = buildSampleSymbols(targetCount, lang);
              // Preserve any custom captions or crops the user made on earlier sample slots
              nextSymbols = freshSample.map((fresh, idx) =>
                idx < p.symbols.length ? p.symbols[idx] : fresh,
              );
            }
          }

          return {
            ...p,
            symbols: nextSymbols,
            settings: nextSettings,
            overrides: nextOverrides,
          };
        },
        recordHistory,
      );
    },
    [commit, lang],
  );

  const updateCaptionSettings = useCallback(
    (patch: Partial<DobbleSettings["caption"]>, recordHistory = true) => {
      commit(
        (p) => ({
          ...p,
          settings: { ...p.settings, caption: { ...p.settings.caption, ...patch } },
        }),
        recordHistory,
      );
    },
    [commit],
  );

  const updateBacksideSettings = useCallback(
    (patch: Partial<DobbleSettings["backside"]>, recordHistory = true) => {
      commit(
        (p) => ({
          ...p,
          settings: { ...p.settings, backside: { ...p.settings.backside, ...patch } },
        }),
        recordHistory,
      );
    },
    [commit],
  );

  const updatePrintSettings = useCallback(
    (patch: Partial<DobbleSettings["print"]>, recordHistory = true) => {
      commit(
        (p) => ({
          ...p,
          settings: { ...p.settings, print: { ...p.settings.print, ...patch } },
        }),
        recordHistory,
      );
    },
    [commit],
  );

  /** Appends uploaded image files without wiping existing symbols */
  const appendImageFiles = useCallback(
    async (files: FileList | File[]) => {
      const validFiles = Array.from(files).filter((f) => f.type.startsWith("image/"));
      if (validFiles.length === 0) return 0;

      const created: SymbolItem[] = [];
      for (const file of validFiles) {
        const { dataUrl, aspectRatio, filename } = await normalizeUploadedImage(file);
        const crop: CropConfig = { ...DEFAULT_CROP, shape: "free", aspectRatio };
        const croppedDataUrl = await bakeCroppedImage(dataUrl, crop);
        created.push({
          id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          kind: "image",
          imageDataUrl: dataUrl,
          croppedDataUrl,
          filename,
          // Default caption is EMPTY per user decision (user can fill manually or click "Fill from filenames")
          caption: "",
          crop,
        });
      }

      commit((p) => ({
        ...p,
        symbols: [...p.symbols, ...created],
      }));
      return created.length;
    },
    [commit],
  );

  /** Replaces image of an existing symbol while preserving its caption and slot index! */
  const replaceSymbolImage = useCallback(
    async (symbolId: string, file: File) => {
      if (!file.type.startsWith("image/")) return false;
      const { dataUrl, aspectRatio, filename } = await normalizeUploadedImage(file);

      // Compute cropped image preserving existing crop shape if possible
      const existing = project.symbols.find((s) => s.id === symbolId);
      const nextCrop: CropConfig = {
        ...DEFAULT_CROP,
        shape: existing?.crop.shape ?? "free",
        aspectRatio,
      };
      const croppedDataUrl = await bakeCroppedImage(dataUrl, nextCrop);

      commit((p) => ({
        ...p,
        symbols: p.symbols.map((s) =>
          s.id === symbolId
            ? {
                ...s,
                kind: "image",
                imageDataUrl: dataUrl,
                croppedDataUrl,
                filename,
                crop: nextCrop,
              }
            : s,
        ),
      }));
      return true;
    },
    [commit, project.symbols],
  );

  const addTextSymbol = useCallback(
    (initialText = "") => {
      const id = `txt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      commit((p) => ({
        ...p,
        symbols: [
          ...p.symbols,
          {
            id,
            kind: "text",
            caption: initialText || `${lang === "cs" ? "Slovo" : "Word"} ${p.symbols.length + 1}`,
            crop: { ...DEFAULT_CROP },
          },
        ],
      }));
      return id;
    },
    [commit, lang],
  );

  const updateSymbolCaption = useCallback(
    (symbolId: string, caption: string) => {
      commit(
        (p) => ({
          ...p,
          symbols: p.symbols.map((s) => (s.id === symbolId ? { ...s, caption } : s)),
        }),
        false,
      );
    },
    [commit],
  );

  const updateSymbolCrop = useCallback(
    async (symbolId: string, crop: CropConfig) => {
      const sym = project.symbols.find((s) => s.id === symbolId);
      if (!sym?.imageDataUrl) return;
      const croppedDataUrl = await bakeCroppedImage(sym.imageDataUrl, crop);
      commit((p) => ({
        ...p,
        symbols: p.symbols.map((s) =>
          s.id === symbolId ? { ...s, crop, croppedDataUrl } : s,
        ),
      }));
    },
    [commit, project.symbols],
  );

  const applyCropShapeToAll = useCallback(
    async (shape: CropConfig["shape"]) => {
      const updated = await Promise.all(
        project.symbols.map(async (s) => {
          if (s.kind !== "image" || !s.imageDataUrl) return s;
          const nextCrop: CropConfig = { ...s.crop, shape };
          const croppedDataUrl = await bakeCroppedImage(s.imageDataUrl, nextCrop);
          return { ...s, crop: nextCrop, croppedDataUrl };
        }),
      );
      commit((p) => ({ ...p, symbols: updated }));
    },
    [commit, project.symbols],
  );

  const deleteSymbol = useCallback(
    (symbolId: string) => {
      commit((p) => ({
        ...p,
        symbols: p.symbols.filter((s) => s.id !== symbolId),
      }));
    },
    [commit],
  );

  const reorderSymbols = useCallback(
    (fromIndex: number, toIndex: number) => {
      if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0) return;
      commit((p) => {
        if (fromIndex >= p.symbols.length || toIndex >= p.symbols.length) return p;
        const next = [...p.symbols];
        const [moved] = next.splice(fromIndex, 1);
        next.splice(toIndex, 0, moved);
        return { ...p, symbols: next };
      });
    },
    [commit],
  );

  const activateOverLimitSymbol = useCallback(
    (fromIndex: number) => {
      commit((p) => {
        const limit = getVariantInfo(p.settings.symbolsPerCard).totalSymbols;
        if (fromIndex < limit || fromIndex >= p.symbols.length) return p;
        const next = [...p.symbols];
        const [moved] = next.splice(fromIndex, 1);
        // Place right into the last active slot so it immediately enters the deck
        // and shifts the previous last active item cleanly into the over-limit tray
        const target = Math.max(0, limit - 1);
        next.splice(target, 0, moved);
        return { ...p, symbols: next };
      });
    },
    [commit],
  );

  const fillCaptionsFromFilenames = useCallback(() => {
    commit((p) => ({
      ...p,
      symbols: p.symbols.map((s) =>
        s.kind === "image" && s.filename ? { ...s, caption: s.filename } : s,
      ),
    }));
  }, [commit]);

  const clearImageCaptions = useCallback(() => {
    commit((p) => ({
      ...p,
      symbols: p.symbols.map((s) => (s.kind === "image" ? { ...s, caption: "" } : s)),
    }));
  }, [commit]);

  const setSlotOverride = useCallback(
    (cardIndex: number, slotIndex: number, override: SlotOverride, recordHistory = false) => {
      const key = `${cardIndex}-${slotIndex}`;
      commit(
        (p) => ({
          ...p,
          overrides: { ...p.overrides, [key]: override },
        }),
        recordHistory,
      );
    },
    [commit],
  );

  const resetCardOverrides = useCallback(
    (cardIndex: number) => {
      commit((p) => {
        const next: Record<string, SlotOverride> = {};
        const prefix = `${cardIndex}-`;
        for (const [k, v] of Object.entries(p.overrides)) {
          if (!k.startsWith(prefix)) next[k] = v;
        }
        return { ...p, overrides: next };
      });
    },
    [commit],
  );

  const reshuffleDeck = useCallback(() => {
    commit((p) => ({
      ...p,
      settings: { ...p.settings, seed: Math.floor(Math.random() * 99999) + 1 },
      overrides: {},
    }));
  }, [commit]);

  const loadSampleDeck = useCallback(
    (targetLang: Language) => {
      commit((p) => {
        const variant = getVariantInfo(p.settings.symbolsPerCard);
        return {
          ...p,
          symbols: buildSampleSymbols(variant.totalSymbols, targetLang),
          overrides: {},
        };
      });
    },
    [commit],
  );

  const createEmptyProject = useCallback(
    (targetLang: Language) => {
      commit((p) => ({
        ...p,
        title: targetLang === "cs" ? "Nová hra Dobble" : "New Dobble Game",
        symbols: [],
        overrides: {},
      }));
    },
    [commit],
  );

  const replaceEntireProject = useCallback(
    (next: DobbleProject) => {
      commit(() => next);
    },
    [commit],
  );

  const uploadBacksideImage = useCallback(
    async (file: File) => {
      if (!file.type.startsWith("image/")) return;
      const { dataUrl, aspectRatio } = await normalizeUploadedImage(file);
      const isSquare = Math.abs(aspectRatio - 1) < 0.08;
      const crop: CropConfig = {
        ...DEFAULT_CROP,
        shape: isSquare ? "square" : "free",
        aspectRatio,
      };
      const croppedImageDataUrl = await bakeCroppedImage(dataUrl, crop, 900);
      updateBacksideSettings({
        imageDataUrl: dataUrl,
        croppedImageDataUrl,
        imageCrop: crop,
        imageOffsetX: 0,
        imageOffsetY: 0,
        imageRotation: 0,
        imageFlipH: false,
        imageFlipV: false,
        mode: project.settings.backside.mode === "text" ? "both" : project.settings.backside.mode,
      });
    },
    [project.settings.backside.mode, updateBacksideSettings],
  );

  const updateBacksideImageCrop = useCallback(
    async (crop: CropConfig) => {
      const src = project.settings.backside.imageDataUrl;
      if (!src) return;
      const croppedImageDataUrl = await bakeCroppedImage(src, crop, 900);
      updateBacksideSettings({
        imageCrop: crop,
        croppedImageDataUrl,
      });
    },
    [project.settings.backside.imageDataUrl, updateBacksideSettings],
  );

  const resetBacksideImageTransform = useCallback(() => {
    updateBacksideSettings({
      imageOffsetX: 0,
      imageOffsetY: 0,
      imageRotation: 0,
      imageRadius: 0,
      imageOpacity: 100,
      imageFlipH: false,
      imageFlipV: false,
      imageFrameEnabled: false,
      motifScale: 75,
    });
  }, [updateBacksideSettings]);

  return {
    project,
    hydrated,
    hasSavedProject,
    saveState,
    canUndo: pastRef.current.length > 0,
    canRedo: futureRef.current.length > 0,
    undo,
    redo,
    setTitle: (title: string) => commit((p) => ({ ...p, title }), false),
    updateSettings,
    updateCaptionSettings,
    updateBacksideSettings,
    updatePrintSettings,
    appendImageFiles,
    replaceSymbolImage,
    addTextSymbol,
    updateSymbolCaption,
    updateSymbolCrop,
    applyCropShapeToAll,
    deleteSymbol,
    reorderSymbols,
    activateOverLimitSymbol,
    fillCaptionsFromFilenames,
    clearImageCaptions,
    setSlotOverride,
    resetCardOverrides,
    resetAllOverrides: () => commit((p) => ({ ...p, overrides: {} })),
    reshuffleDeck,
    loadSampleDeck,
    createEmptyProject,
    replaceEntireProject,
    uploadBacksideImage,
    updateBacksideImageCrop,
    resetBacksideImageTransform,
  };
}
