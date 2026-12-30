import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DetailSide, Language, RibbonMode, ViewMode } from "./types/dobble";
import { generateDeckIndices, getVariantInfo, verifyDeck } from "./lib/math";
import { PAPER_DIMENSIONS } from "./lib/sheetLayout";
import {
  exportProjectFile,
  exportSettingsPreset,
  parseImportedPreset,
  parseImportedProject,
} from "./lib/exportZip";
import { translate } from "./lib/i18n";
import { useDobbleStore } from "./store/useDobbleStore";
import { EditorHeader } from "./components/EditorHeader";
import { EditorRibbon } from "./components/EditorRibbon";
import { LeftSidebar } from "./components/LeftSidebar";
import { CardCanvas } from "./components/CardCanvas";
import { SheetsView } from "./components/SheetsView";
import { CardsGridView } from "./components/CardsGridView";
import { PlaytestView } from "./components/PlaytestView";
import { RightInspector } from "./components/RightInspector";
import { CropModal } from "./components/CropModal";
import { SymbolLightbox } from "./components/SymbolLightbox";
import { ExportModal } from "./components/ExportModal";
import { PrintDialog } from "./components/PrintDialog";
import { McpModal } from "./components/McpModal";
import { StatusBar } from "./components/StatusBar";
import { OnboardingFlow } from "./components/OnboardingFlow";
import { useMcpBridge } from "./hooks/useMcpBridge";
import { ICONS, MdiIcon } from "./components/icons";

export default function App() {
  const [lang, setLang] = useState<Language>("cs");
  const [screen, setScreen] = useState<"hub" | "wizard" | "editor">("hub");
  const [wizardInstanceKey, setWizardInstanceKey] = useState(0);
  const store = useDobbleStore(lang, screen === "editor");
  const { project } = store;

  const [ribbonMode, setRibbonMode] = useState<RibbonMode>("ribbon");
  const [leftTab, setLeftTab] = useState<"symbols" | "cards">("symbols");
  const [view, setView] = useState<ViewMode>("detail");
  const [detailSide, setDetailSide] = useState<DetailSide>("both");
  const [selectedCardIndex, setSelectedCardIndex] = useState(0);
  const [selectedSymbolIndex, setSelectedSymbolIndex] = useState(0);
  const [selectedSlot, setSelectedSlot] = useState<number | null>(null);
  const [zoom, setZoom] = useState(100);

  const [cropSymbolId, setCropSymbolId] = useState<string | null>(null);
  const [cropBacksideOpen, setCropBacksideOpen] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [replaceTargetId, setReplaceTargetId] = useState<string | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [printOpen, setPrintOpen] = useState(false);
  const [mcpOpen, setMcpOpen] = useState(false);
  const [printPageUrls, setPrintPageUrls] = useState<string[]>([]);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // Hidden file inputs
  const addImagesInputRef = useRef<HTMLInputElement | null>(null);
  const replaceImageInputRef = useRef<HTMLInputElement | null>(null);
  const backsideImageInputRef = useRef<HTMLInputElement | null>(null);
  const openProjectInputRef = useRef<HTMLInputElement | null>(null);
  const importPresetInputRef = useRef<HTMLInputElement | null>(null);

  const t = (key: Parameters<typeof translate>[1], vars?: Record<string, string | number>) =>
    translate(lang, key, vars);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMsg(null), 2800);
  }, []);

  const mcp = useMcpBridge({
    project,
    hydrated: store.hydrated,
    lang,
    onApplyAiProject: (next, summary) => {
      store.replaceEntireProject(next);
      showToast(summary);
    },
    onSyncFromServer: (next) => {
      store.replaceEntireProject(next);
    },
    onToast: showToast,
  });

  const variant = useMemo(
    () => getVariantInfo(project.settings.symbolsPerCard),
    [project.settings.symbolsPerCard],
  );
  const deck = useMemo(
    () => generateDeckIndices(project.settings.symbolsPerCard),
    [project.settings.symbolsPerCard],
  );
  const verification = useMemo(() => verifyDeck(deck), [deck]);

  // Clamp selected indices when variant or symbol list changes
  const safeCardIndex = Math.min(selectedCardIndex, Math.max(0, deck.length - 1));
  const safeSymbolIndex = Math.min(selectedSymbolIndex, Math.max(0, project.symbols.length - 1));
  const selectedSymbol = project.symbols[safeSymbolIndex] ?? null;
  const cropTargetSymbol = cropSymbolId
    ? project.symbols.find((s) => s.id === cropSymbolId) ?? null
    : cropBacksideOpen && project.settings.backside.imageDataUrl
      ? {
          id: "__backside__",
          kind: "image" as const,
          imageDataUrl: project.settings.backside.imageDataUrl,
          croppedDataUrl: project.settings.backside.croppedImageDataUrl ?? undefined,
          filename: lang === "cs" ? "Obrázek zadní strany" : "Backside image",
          caption: lang === "cs" ? "Obrázek zadní strany" : "Backside image",
          crop: project.settings.backside.imageCrop,
        }
      : null;

  // Global keyboard shortcuts (Undo/Redo, Save, Print, Ribbon toggle, Paste image)
  useEffect(() => {
    if (screen !== "editor") return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable);

      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "z" && !inInput) {
        e.preventDefault();
        if (store.undo()) showToast(lang === "cs" ? "Vráceno zpět" : "Undone");
      } else if (
        (e.ctrlKey || e.metaKey) &&
        ((e.key.toLowerCase() === "y" && !inInput) ||
          (e.shiftKey && e.key.toLowerCase() === "z" && !inInput))
      ) {
        e.preventDefault();
        if (store.redo()) showToast(lang === "cs" ? "Obnoveno" : "Redone");
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        exportProjectFile(project);
        showToast(lang === "cs" ? "Projekt .dobble uložen" : "Project .dobble saved");
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "p") {
        e.preventDefault();
        setPrintOpen(true);
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "f") {
        e.preventDefault();
        setRibbonMode((m) => (m === "hidden" ? "ribbon" : "hidden"));
      }
    };

    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.files;
      if (items && items.length > 0) {
        const imgs = Array.from(items).filter((f) => f.type.startsWith("image/"));
        if (imgs.length > 0) {
          e.preventDefault();
          void store.appendImageFiles(imgs).then((added) => {
            if (added > 0) {
              showToast(
                lang === "cs"
                  ? `Vloženo ${added} obrázků ze schránky`
                  : `Pasted ${added} image(s) from clipboard`,
              );
            }
          });
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("paste", onPaste);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("paste", onPaste);
    };
  }, [lang, project, screen, showToast, store]);

  const triggerReplaceImage = (symbolId: string) => {
    setReplaceTargetId(symbolId);
    replaceImageInputRef.current?.click();
  };

  return (
    <div className="ep-app-root flex h-screen w-screen flex-col overflow-hidden bg-canvas text-fg">
      {/* Hidden File Inputs */}
      <input
        ref={addImagesInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          const files = e.target.files;
          if (files?.length) {
            void store.appendImageFiles(files).then((n) => {
              if (n > 0) {
                showToast(
                  lang === "cs" ? `Přidáno ${n} obrázků` : `Added ${n} image(s)`,
                );
              }
            });
          }
          e.target.value = "";
        }}
      />

      <input
        ref={replaceImageInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file && replaceTargetId) {
            void store.replaceSymbolImage(replaceTargetId, file).then((ok) => {
              if (ok) {
                showToast(
                  lang === "cs"
                    ? "Obrázek nahrazen (popisek i pozice zachovány)"
                    : "Image replaced (caption and slot preserved)",
                );
              }
            });
          }
          e.target.value = "";
        }}
      />

      <input
        ref={backsideImageInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            void store.uploadBacksideImage(file).then(() => {
              showToast(
                lang === "cs" ? "Obrázek zadní strany nahrán" : "Backside image uploaded",
              );
            });
          }
          e.target.value = "";
        }}
      />

      <input
        ref={openProjectInputRef}
        type="file"
        accept=".dobble,.json,application/json"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            void parseImportedProject(file)
              .then((loaded) => {
                store.replaceEntireProject(loaded);
                setSelectedCardIndex(0);
                setSelectedSymbolIndex(0);
                setSelectedSlot(null);
                setScreen("editor");
                showToast(lang === "cs" ? "Projekt načten" : "Project loaded");
              })
              .catch(() =>
                showToast(lang === "cs" ? "Neplatný soubor projektu" : "Invalid project file"),
              );
          }
          e.target.value = "";
        }}
      />

      <input
        ref={importPresetInputRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            void parseImportedPreset(file)
              .then((loadedSettings) => {
                store.updateSettings(loadedSettings);
                showToast(
                  lang === "cs"
                    ? "Preset nastavení byl importován"
                    : "Settings preset imported",
                );
              })
              .catch(() =>
                showToast(lang === "cs" ? "Neplatný soubor nastavení JSON" : "Invalid JSON preset"),
              );
          }
          e.target.value = "";
        }}
      />

      {/* Welcome Hub / 4-Step Onboarding Wizard */}
      {screen !== "editor" ? (
        <OnboardingFlow
          key={wizardInstanceKey}
          lang={lang}
          onLangChange={setLang}
          mode={screen}
          onModeChange={(nextMode) => setScreen(nextMode)}
          hasSavedProject={store.hasSavedProject}
          savedProject={project}
          onContinueSaved={() => setScreen("editor")}
          onOpenProjectFile={() => openProjectInputRef.current?.click()}
          onLoadSampleIntoEditor={() => {
            store.loadSampleDeck(lang);
            setSelectedCardIndex(0);
            setSelectedSymbolIndex(0);
            setSelectedSlot(null);
            setScreen("editor");
            showToast(lang === "cs" ? "Ukázková sada načtena" : "Sample deck loaded");
          }}
          onSkipToEmptyEditor={() => {
            store.createEmptyProject(lang);
            setSelectedCardIndex(0);
            setSelectedSymbolIndex(0);
            setSelectedSlot(null);
            setScreen("editor");
          }}
          onCompleteWizard={(draft) => {
            store.replaceEntireProject(draft);
            setSelectedCardIndex(0);
            setSelectedSymbolIndex(0);
            setSelectedSlot(null);
            setScreen("editor");
            showToast(lang === "cs" ? "Nový projekt připraven v editoru" : "New project ready in editor");
          }}
          onToast={showToast}
        />
      ) : (
        <>
          {/* OW Header + Ribbon */}
          <EditorHeader
            lang={lang}
            onLangChange={setLang}
            title={project.title}
            onTitleChange={store.setTitle}
            saveState={store.saveState}
            canUndo={store.canUndo}
            canRedo={store.canRedo}
            onUndo={() => store.undo()}
            onRedo={() => store.redo()}
            onOpenHomeHub={() => setScreen("hub")}
            onNewProjectWizard={() => {
              setWizardInstanceKey((k) => k + 1);
              setScreen("wizard");
            }}
            onNewEmpty={() => {
          store.createEmptyProject(lang);
          setSelectedCardIndex(0);
          setSelectedSlot(null);
          showToast(lang === "cs" ? "Vytvořen prázdný projekt" : "Created empty project");
        }}
        onLoadSample={() => {
          store.loadSampleDeck(lang);
          setSelectedCardIndex(0);
          setSelectedSlot(null);
          showToast(lang === "cs" ? "Ukázková sada načtena" : "Sample deck loaded");
        }}
        onOpenProject={() => openProjectInputRef.current?.click()}
        onSaveProject={() => {
          exportProjectFile(project);
          showToast(lang === "cs" ? "Projekt .dobble stažen" : "Project .dobble saved");
        }}
        onExportPreset={() => {
          exportSettingsPreset(project.settings, project.title);
          showToast(lang === "cs" ? "Nastavení (JSON) exportováno" : "Settings JSON exported");
        }}
        onImportPreset={() => importPresetInputRef.current?.click()}
        onReshuffle={() => {
          store.reshuffleDeck();
          setSelectedSlot(null);
          showToast(lang === "cs" ? "Karty přemíchány" : "Deck reshuffled");
        }}
        onResetAllOverrides={() => {
          store.resetAllOverrides();
          setSelectedSlot(null);
          showToast(lang === "cs" ? "Ruční úpravy resetovány" : "Manual overrides reset");
        }}
        onSetView={setView}
        ribbonMode={ribbonMode}
        onRibbonModeChange={setRibbonMode}
        onOpenPrint={() => setPrintOpen(true)}
        onOpenExport={() => setExportOpen(true)}
        mcpAvailable={mcp.mcpAvailable}
        mcpExposed={mcp.isExposed}
        mcpConnectedAgents={mcp.connectedAgents}
        onOpenMcp={() => {
          if (!mcp.isExposed) mcp.exposeProject();
          setMcpOpen(true);
        }}
      >
        <EditorRibbon
          lang={lang}
          mode={ribbonMode}
          onModeChange={setRibbonMode}
          settings={project.settings}
          hasSelectedImage={selectedSymbol?.kind === "image"}
          onAddImages={() => addImagesInputRef.current?.click()}
          onAddText={() => {
            store.addTextSymbol();
            setSelectedSymbolIndex(project.symbols.length);
            setLeftTab("symbols");
          }}
          onCropSelected={() => selectedSymbol && setCropSymbolId(selectedSymbol.id)}
          onReplaceSelected={() => selectedSymbol && triggerReplaceImage(selectedSymbol.id)}
          onReshuffle={() => {
            store.reshuffleDeck();
            setSelectedSlot(null);
          }}
          onResetCard={() => {
            store.resetCardOverrides(safeCardIndex);
            setSelectedSlot(null);
          }}
          onUpdateSettings={store.updateSettings}
          onUpdateCaption={store.updateCaptionSettings}
          onUpdateBackside={store.updateBacksideSettings}
          onUpdatePrint={store.updatePrintSettings}
          onOpenExport={() => setExportOpen(true)}
          onOpenPrint={() => setPrintOpen(true)}
          onSwitchToSheets={() => setView("sheets")}
        />
      </EditorHeader>

      {/* 3-Pane OW Workspace */}
      <div className="ep-no-print flex min-h-0 flex-1 overflow-hidden">
        {/* Left Sidebar: Symbols / Cards */}
        <LeftSidebar
          lang={lang}
          tab={leftTab}
          onTabChange={setLeftTab}
          symbols={project.symbols}
          requiredSymbols={variant.totalSymbols}
          deck={deck}
          settings={project.settings}
          overrides={project.overrides}
          selectedSymbolIndex={safeSymbolIndex}
          selectedCardIndex={safeCardIndex}
          onSelectSymbol={(idx) => setSelectedSymbolIndex(idx)}
          onOpenSymbolLightbox={(idx) => setLightboxIndex(idx)}
          onSelectCard={(idx) => {
            setSelectedCardIndex(idx);
            setSelectedSlot(null);
            setView("detail");
          }}
          onAddImages={() => addImagesInputRef.current?.click()}
          onDropFiles={(files) => {
            void store.appendImageFiles(files).then((n) => {
              if (n > 0) showToast(lang === "cs" ? `Přidáno ${n} obrázků` : `Added ${n} image(s)`);
            });
          }}
          onAddText={() => {
            store.addTextSymbol();
            setSelectedSymbolIndex(project.symbols.length);
          }}
          onFillCaptions={() => {
            store.fillCaptionsFromFilenames();
            showToast(lang === "cs" ? "Popisky předvyplněny z názvů" : "Captions filled from filenames");
          }}
          onClearCaptions={() => {
            store.clearImageCaptions();
            showToast(lang === "cs" ? "Popisky vymazány" : "Captions cleared");
          }}
          onUpdateCaption={store.updateSymbolCaption}
          onCropSymbol={(id) => setCropSymbolId(id)}
          onReplaceImage={triggerReplaceImage}
          onDeleteSymbol={(id) => {
            store.deleteSymbol(id);
            setSelectedSlot(null);
          }}
          onReorderSymbol={(from, to) => {
            store.reorderSymbols(from, to);
            setSelectedSlot(null);
          }}
          onActivateSymbol={(from) => {
            store.activateOverLimitSymbol(from);
            setSelectedSlot(null);
            showToast(
              lang === "cs"
                ? "Symbol přesunut do aktivní sady"
                : "Symbol moved into active deck",
            );
          }}
        />

        {/* Center Live Canvas */}
        <main className="relative flex min-w-0 flex-1 flex-col overflow-hidden bg-canvas">
          {/* Top View Switcher Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 pb-1.5 pt-2.5">
            <div
              role="tablist"
              className="inline-flex rounded-xl border border-line bg-surface p-0.5 shadow-2xs"
            >
              {(
                [
                  ["detail", t("viewDetail"), ICONS.circle],
                  ["sheets", t("viewSheets"), ICONS.sheets],
                  ["grid", t("viewGrid"), ICONS.viewGrid],
                  ["play", t("viewPlay"), ICONS.play],
                ] as const
              ).map(([vId, label, icon]) => (
                <button
                  key={vId}
                  type="button"
                  role="tab"
                  aria-selected={view === vId}
                  onClick={() => setView(vId)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                    view === vId
                      ? "bg-accent-surface font-semibold text-primary"
                      : "text-fg-secondary hover:bg-surface-subtle hover:text-fg"
                  }`}
                >
                  <MdiIcon path={icon} size={15} />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            {view === "detail" && (
              <div className="inline-flex rounded-xl border border-line bg-surface p-0.5 shadow-2xs">
                {(
                  [
                    ["both", t("sideBoth")],
                    ["front", t("sideFront")],
                    ["back", t("sideBack")],
                  ] as const
                ).map(([s, lbl]) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setDetailSide(s)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                      detailSide === s
                        ? "bg-accent-surface font-semibold text-primary"
                        : "text-fg-secondary hover:text-fg"
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Live Scrollable Viewport */}
          <div className="flex flex-1 flex-col items-center overflow-auto px-6 py-2">
            {view === "detail" && (
              <CardCanvas
                lang={lang}
                cardIndex={safeCardIndex}
                totalCards={deck.length}
                symbolIndices={deck[safeCardIndex] ?? []}
                symbols={project.symbols}
                settings={project.settings}
                overrides={project.overrides}
                detailSide={detailSide}
                zoom={zoom}
                selectedSlot={selectedSlot}
                onSelectCard={(idx) => {
                  setSelectedCardIndex(idx);
                  setSelectedSlot(null);
                }}
                onSelectSlot={(slot, symIdx) => {
                  setSelectedSlot(slot);
                  if (symIdx !== undefined && symIdx < project.symbols.length) {
                    setSelectedSymbolIndex(symIdx);
                  }
                }}
                onUpdateSlotOverride={store.setSlotOverride}
                onUpdateBackside={store.updateBacksideSettings}
              />
            )}

            {view === "sheets" && (
              <SheetsView
                lang={lang}
                deck={deck}
                symbols={project.symbols}
                settings={project.settings}
                overrides={project.overrides}
                zoom={zoom}
                onSelectCard={(idx) => {
                  setSelectedCardIndex(idx);
                  setView("detail");
                }}
              />
            )}

            {view === "grid" && (
              <CardsGridView
                lang={lang}
                deck={deck}
                symbols={project.symbols}
                settings={project.settings}
                overrides={project.overrides}
                selectedSymbolIndex={safeSymbolIndex}
                zoom={zoom}
                onSelectCard={(idx) => {
                  setSelectedCardIndex(idx);
                  setView("detail");
                }}
              />
            )}

            {view === "play" && (
              <PlaytestView
                lang={lang}
                deck={deck}
                symbols={project.symbols}
                settings={project.settings}
                overrides={project.overrides}
                zoom={zoom}
              />
            )}
          </div>
        </main>

        {/* Right Context Inspector */}
        <RightInspector
          lang={lang}
          selectedSymbol={selectedSymbol}
          selectedSymbolIndex={safeSymbolIndex}
          selectedCardIndex={safeCardIndex}
          selectedSlot={selectedSlot}
          settings={project.settings}
          overrides={project.overrides}
          onUpdateSymbolCaption={store.updateSymbolCaption}
          onCropSymbol={(id) => setCropSymbolId(id)}
          onReplaceImage={triggerReplaceImage}
          onUpdateSlotOverride={store.setSlotOverride}
          onResetCardOverrides={() => {
            store.resetCardOverrides(safeCardIndex);
            setSelectedSlot(null);
          }}
          onUpdateSettings={store.updateSettings}
          onUpdateCaption={store.updateCaptionSettings}
          onUpdateBackside={store.updateBacksideSettings}
          onUploadBacksideImage={() => backsideImageInputRef.current?.click()}
          onCropBacksideImage={() => setCropBacksideOpen(true)}
          onRemoveBacksideImage={() =>
            store.updateBacksideSettings({
              imageDataUrl: null,
              croppedImageDataUrl: null,
              mode: "text",
            })
          }
          onResetBacksideImage={() => {
            store.resetBacksideImageTransform();
            showToast(
              lang === "cs"
                ? "Obrázek zadní strany vycentrován"
                : "Backside image centered",
            );
          }}
        />
      </div>

      {/* Bottom Status Bar */}
      <StatusBar
        lang={lang}
        filledSymbols={project.symbols.length}
        settings={project.settings}
        deckValid={verification.valid}
        zoom={zoom}
        onZoomChange={setZoom}
      />
        </>
      )}

      {/* Modals */}
      <SymbolLightbox
        lang={lang}
        symbols={project.symbols}
        activeIndex={lightboxIndex}
        requiredSymbols={variant.totalSymbols}
        onClose={() => setLightboxIndex(null)}
        onNavigate={(nextIdx) => {
          setLightboxIndex(nextIdx);
          setSelectedSymbolIndex(nextIdx);
        }}
        onUpdateCaption={store.updateSymbolCaption}
        onQuickCropChange={async (id, crop) => {
          await store.updateSymbolCrop(id, crop);
          showToast(lang === "cs" ? "Výřez aktualizován" : "Crop updated");
        }}
        onOpenDetailedCrop={(id) => setCropSymbolId(id)}
        onReplaceImage={triggerReplaceImage}
      />

      <CropModal
        lang={lang}
        symbol={cropTargetSymbol}
        onClose={() => {
          setCropSymbolId(null);
          setCropBacksideOpen(false);
        }}
        onSave={async (id, crop) => {
          if (id === "__backside__") {
            await store.updateBacksideImageCrop(crop);
            showToast(
              lang === "cs"
                ? "Ořez obrázku zadní strany uložen"
                : "Backside image crop saved",
            );
          } else {
            await store.updateSymbolCrop(id, crop);
            showToast(lang === "cs" ? "Ořez uložen" : "Crop saved");
          }
        }}
        onApplyShapeToAll={
          cropBacksideOpen
            ? undefined
            : async (shape) => {
                await store.applyCropShapeToAll(shape);
                showToast(
                  lang === "cs"
                    ? "Tvar výřezu použit na všechny obrázky"
                    : "Crop shape applied to all",
                );
              }
        }
        onReplaceImage={(id) => {
          if (id === "__backside__") {
            backsideImageInputRef.current?.click();
          } else {
            triggerReplaceImage(id);
          }
        }}
      />

      <ExportModal
        lang={lang}
        open={exportOpen}
        project={project}
        onClose={() => setExportOpen(false)}
        onUpdatePrint={store.updatePrintSettings}
        onImportPreset={() => importPresetInputRef.current?.click()}
        onToast={showToast}
      />

      <PrintDialog
        lang={lang}
        open={printOpen}
        project={project}
        onClose={() => setPrintOpen(false)}
        onUpdatePrint={store.updatePrintSettings}
        onPreparePrintImages={setPrintPageUrls}
      />

      <McpModal
        lang={lang}
        open={mcpOpen}
        onClose={() => setMcpOpen(false)}
        projectTitle={project.title}
        serverInfo={mcp.serverInfo}
        isExposed={mcp.isExposed}
        isConnecting={mcp.isConnecting}
        error={mcp.error}
        wsConnected={mcp.wsConnected}
        transportKind={mcp.transportKind}
        projectId={mcp.projectId}
        pin={mcp.pin}
        accessMode={mcp.accessMode}
        connectedAgents={mcp.connectedAgents}
        activityLog={mcp.activityLog}
        onExpose={mcp.exposeProject}
        onUnpublish={mcp.unpublishProject}
        onSetAccessMode={mcp.setAccessMode}
        onRegeneratePin={mcp.regeneratePin}
        onToast={showToast}
      />

      {/* Print-Only Sheet Container with exact physical page sizing */}
      {printPageUrls.length > 0 && (
        <div className="ep-print-only">
          <style>{`@media print { @page { size: ${PAPER_DIMENSIONS[project.settings.print.paperSize].widthMm}mm ${PAPER_DIMENSIONS[project.settings.print.paperSize].heightMm}mm; margin: 0; } }`}</style>
          {printPageUrls.map((url, idx) => (
            <div
              key={idx}
              className="ep-print-page"
              style={{
                width: `${PAPER_DIMENSIONS[project.settings.print.paperSize].widthMm}mm`,
                height: `${PAPER_DIMENSIONS[project.settings.print.paperSize].heightMm}mm`,
              }}
            >
              <img src={url} alt="" />
            </div>
          ))}
        </div>
      )}

      {/* Toast Notification */}
      {toastMsg && (
        <div className="ep-no-print fixed bottom-11 left-1/2 z-50 -translate-x-1/2 rounded-xl bg-fg px-4 py-2 text-xs font-medium text-surface shadow-lg">
          {toastMsg}
        </div>
      )}
    </div>
  );
}
