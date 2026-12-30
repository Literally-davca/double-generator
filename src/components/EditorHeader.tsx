import { useEffect, useRef, useState } from "react";
import type { Language, RibbonMode, ViewMode } from "../types/dobble";
import { translate } from "../lib/i18n";
import { ICONS, MdiIcon } from "./icons";

export interface EditorHeaderProps {
  lang: Language;
  onLangChange: (lang: Language) => void;
  title: string;
  onTitleChange: (title: string) => void;
  saveState: "saved" | "saving";
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onOpenHomeHub: () => void;
  onNewProjectWizard: () => void;
  onNewEmpty: () => void;
  onLoadSample: () => void;
  onOpenProject: () => void;
  onSaveProject: () => void;
  onExportPreset: () => void;
  onImportPreset: () => void;
  onReshuffle: () => void;
  onResetAllOverrides: () => void;
  onSetView: (view: ViewMode) => void;
  ribbonMode: RibbonMode;
  onRibbonModeChange: (mode: RibbonMode) => void;
  onOpenPrint: () => void;
  onOpenExport: () => void;
  mcpAvailable?: boolean;
  mcpExposed?: boolean;
  mcpConnectedAgents?: number;
  onOpenMcp?: () => void;
  children?: React.ReactNode;
}

interface MenuEntry {
  label: string;
  icon?: string;
  shortcut?: string;
  onClick: () => void;
  disabled?: boolean;
  dividerBefore?: boolean;
}

export function EditorHeader({
  lang,
  onLangChange,
  title,
  onTitleChange,
  saveState,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onOpenHomeHub,
  onNewProjectWizard,
  onNewEmpty,
  onLoadSample,
  onOpenProject,
  onSaveProject,
  onExportPreset,
  onImportPreset,
  onReshuffle,
  onResetAllOverrides,
  onSetView,
  ribbonMode,
  onRibbonModeChange,
  onOpenPrint,
  onOpenExport,
  mcpAvailable = false,
  mcpExposed = false,
  mcpConnectedAgents = 0,
  onOpenMcp,
  children,
}: EditorHeaderProps) {
  const t = (key: Parameters<typeof translate>[1]) => translate(lang, key);
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const navRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!openMenu) return;
    const onDocClick = (e: MouseEvent) => {
      if (!navRef.current?.contains(e.target as Node)) setOpenMenu(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenMenu(null);
    };
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [openMenu]);

  const menus: Array<{ id: string; label: string; items: MenuEntry[] }> = [
    {
      id: "file",
      label: t("menuFile"),
      items: [
        {
          label: lang === "cs" ? "Nový projekt s průvodcem..." : "New project wizard...",
          icon: ICONS.autoFix,
          onClick: onNewProjectWizard,
        },
        { label: t("newProject"), icon: ICONS.plus, onClick: onNewEmpty },
        { label: t("loadSample"), icon: ICONS.cards, onClick: onLoadSample },
        {
          label: lang === "cs" ? "Úvodní rozcestník" : "Welcome screen",
          icon: ICONS.layers,
          onClick: onOpenHomeHub,
          dividerBefore: true,
        },
        { label: t("openProject"), icon: ICONS.open, onClick: onOpenProject, dividerBefore: true },
        { label: t("saveProject"), icon: ICONS.save, shortcut: "Ctrl+S", onClick: onSaveProject },
        { label: t("exportPreset"), icon: ICONS.download, onClick: onExportPreset, dividerBefore: true },
        { label: t("importPreset"), icon: ICONS.upload, onClick: onImportPreset },
      ],
    },
    {
      id: "edit",
      label: t("menuEdit"),
      items: [
        { label: t("undo"), icon: ICONS.undo, shortcut: "Ctrl+Z", onClick: onUndo, disabled: !canUndo },
        { label: t("redo"), icon: ICONS.redo, shortcut: "Ctrl+Y", onClick: onRedo, disabled: !canRedo },
        { label: t("resetAllOverrides"), icon: ICONS.restore, onClick: onResetAllOverrides, dividerBefore: true },
      ],
    },
    {
      id: "view",
      label: t("menuView"),
      items: [
        { label: t("viewDetail"), icon: ICONS.circle, onClick: () => onSetView("detail") },
        { label: t("viewSheets"), icon: ICONS.sheets, onClick: () => onSetView("sheets") },
        { label: t("viewGrid"), icon: ICONS.viewGrid, onClick: () => onSetView("grid") },
        { label: t("viewPlay"), icon: ICONS.play, onClick: () => onSetView("play") },
        {
          label: ribbonMode === "ribbon" ? t("ribbonModeCompact") : t("ribbonModeFull"),
          icon: ICONS.tune,
          onClick: () => onRibbonModeChange(ribbonMode === "ribbon" ? "compact" : "ribbon"),
          dividerBefore: true,
        },
      ],
    },
    {
      id: "cards",
      label: t("menuCards"),
      items: [
        { label: t("reshuffle"), icon: ICONS.shuffle, onClick: onReshuffle },
        { label: t("resetAllOverrides"), icon: ICONS.restore, onClick: onResetAllOverrides },
      ],
    },
    {
      id: "export",
      label: t("menuExport"),
      items: [
        { label: `${t("export")} (PDF / ZIP / PNG / JSON)`, icon: ICONS.pdf, onClick: onOpenExport },
        { label: t("print"), icon: ICONS.print, shortcut: "Ctrl+P", onClick: onOpenPrint },
      ],
    },
  ];

  return (
    <header className="ep-no-print sticky top-0 z-30 shrink-0 border-b border-line bg-surface px-3 pb-2 pt-2 shadow-[0_1px_6px_rgba(60,64,67,0.07)] sm:px-4">
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
        {/* Left: App Icon + Title + Menu Bar */}
        <div className="flex min-w-0 flex-1 items-start gap-2.5">
          <button
            type="button"
            onClick={onOpenHomeHub}
            className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px] bg-gradient-to-br from-blue-600 to-blue-500 text-white shadow-sm transition-transform hover:scale-[1.03] active:scale-95"
            title={lang === "cs" ? "Úvodní obrazovka" : "Welcome screen"}
            aria-label={lang === "cs" ? "Úvodní obrazovka" : "Welcome screen"}
          >
            <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
              <circle cx="9.5" cy="12" r="6.3" />
              <circle cx="15.5" cy="12" r="6.3" opacity="0.72" />
              <circle cx="12.5" cy="12" r="1.7" fill="currentColor" stroke="none" />
            </svg>
          </button>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <input
                value={title}
                onChange={(e) => onTitleChange(e.target.value)}
                aria-label={t("appTitle")}
                className="w-48 max-w-[300px] truncate rounded-md border border-transparent bg-transparent px-1.5 py-0.5 text-[15px] font-semibold text-fg outline-none transition-colors hover:bg-surface-muted focus:border-primary focus:bg-surface focus:ring-2 focus:ring-primary/15 sm:w-64"
              />
              <span
                className="hidden items-center gap-1 rounded-full border border-line-subtle bg-surface-subtle px-2 py-0.5 text-[11px] text-fg-muted sm:inline-flex"
                title={t(saveState === "saved" ? "savedLocally" : "saving")}
              >
                <MdiIcon
                  path={saveState === "saved" ? ICONS.cloudSaved : ICONS.cloudSaving}
                  size={14}
                  className={saveState === "saved" ? "text-success-accent" : "animate-pulse text-primary"}
                />
                <span>{t(saveState === "saved" ? "savedLocally" : "saving")}</span>
              </span>
            </div>

            <nav ref={navRef} aria-label="Menu" className="mt-0.5 flex items-center gap-0.5">
              {menus.map((m) => (
                <div key={m.id} className="relative">
                  <button
                    type="button"
                    onClick={() => setOpenMenu((cur) => (cur === m.id ? null : m.id))}
                    className={`rounded-md px-2 py-0.5 text-[12.5px] font-medium transition-colors ${
                      openMenu === m.id
                        ? "bg-accent-surface text-primary"
                        : "text-fg-body hover:bg-surface-muted hover:text-fg"
                    }`}
                  >
                    {m.label}
                  </button>
                  {openMenu === m.id && (
                    <div
                      role="menu"
                      className="absolute left-0 top-full z-50 mt-1 w-64 rounded-2xl border border-line bg-surface p-1.5 shadow-xl"
                    >
                      {m.items.map((item, idx) => (
                        <div key={idx}>
                          {item.dividerBefore && <div className="my-1 h-px bg-line-subtle" />}
                          <button
                            type="button"
                            disabled={item.disabled}
                            onClick={() => {
                              setOpenMenu(null);
                              item.onClick();
                            }}
                            className="flex w-full items-center justify-between gap-3 rounded-xl px-2.5 py-1.5 text-left text-[12.5px] font-medium text-fg transition-colors hover:bg-canvas-hover disabled:opacity-40"
                          >
                            <span className="flex items-center gap-2 truncate">
                              {item.icon && <MdiIcon path={item.icon} size={15} className="text-fg-muted" />}
                              <span className="truncate">{item.label}</span>
                            </span>
                            {item.shortcut && (
                              <kbd className="shrink-0 font-mono text-[10px] text-fg-muted">
                                {item.shortcut}
                              </kbd>
                            )}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </nav>
          </div>
        </div>

        {/* Right: Undo/Redo, Language Switch, Print, Export CTA */}
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            disabled={!canUndo}
            onClick={onUndo}
            title={`${t("undo")} (Ctrl+Z)`}
            aria-label={t("undo")}
            className="flex h-8 w-8 items-center justify-center rounded-full text-fg-secondary transition-colors hover:bg-surface-muted hover:text-fg disabled:opacity-35"
          >
            <MdiIcon path={ICONS.undo} size={18} />
          </button>
          <button
            type="button"
            disabled={!canRedo}
            onClick={onRedo}
            title={`${t("redo")} (Ctrl+Y)`}
            aria-label={t("redo")}
            className="flex h-8 w-8 items-center justify-center rounded-full text-fg-secondary transition-colors hover:bg-surface-muted hover:text-fg disabled:opacity-35"
          >
            <MdiIcon path={ICONS.redo} size={18} />
          </button>

          <div className="mx-1 inline-flex rounded-full border border-line bg-surface-muted p-0.5">
            <button
              type="button"
              onClick={() => onLangChange("cs")}
              className={`rounded-full px-2 py-0.5 text-[11px] font-semibold transition-all ${
                lang === "cs" ? "bg-surface text-fg shadow-xs" : "text-fg-muted hover:text-fg"
              }`}
            >
              CS
            </button>
            <button
              type="button"
              onClick={() => onLangChange("en")}
              className={`rounded-full px-2 py-0.5 text-[11px] font-semibold transition-all ${
                lang === "en" ? "bg-surface text-fg shadow-xs" : "text-fg-muted hover:text-fg"
              }`}
            >
              EN
            </button>
          </div>

          {mcpAvailable && onOpenMcp && (
            <button
              type="button"
              onClick={onOpenMcp}
              className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3.5 text-[12.5px] font-semibold transition-colors ${
                mcpExposed
                  ? "border-success-line bg-success-tint text-success hover:bg-success-line"
                  : "border-accent-selected bg-accent-tint text-primary hover:bg-accent-selected"
              }`}
              title={
                mcpExposed
                  ? lang === "cs"
                    ? "Projekt je vystavený na MCP (klikni pro PIN a správu)"
                    : "Project exposed on MCP (click for PIN & controls)"
                  : lang === "cs"
                    ? "Vystavit tento projekt pro AI přes MCP"
                    : "Expose this project to AI via MCP"
              }
            >
              <MdiIcon path={mcpExposed ? ICONS.mcpOnline : ICONS.mcpOffline} size={15} />
              <span className="hidden sm:inline">
                {mcpExposed
                  ? mcpConnectedAgents > 0
                    ? `MCP Online (${mcpConnectedAgents})`
                    : "MCP Online"
                  : lang === "cs"
                    ? "Vystavit na MCP"
                    : "Expose MCP"}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={onOpenPrint}
            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line bg-surface px-3.5 text-[13px] font-medium text-fg transition-colors hover:border-line-strong hover:bg-surface-subtle"
          >
            <MdiIcon path={ICONS.print} size={16} className="text-fg-secondary" />
            <span className="hidden sm:inline">{t("print")}</span>
          </button>

          <button
            type="button"
            onClick={onOpenExport}
            className="inline-flex h-8 items-center gap-1.5 rounded-full bg-primary px-4 text-[13px] font-medium text-on-fill shadow-xs transition-colors hover:bg-primary-hover"
          >
            <MdiIcon path={ICONS.download} size={16} />
            <span>{t("export")}</span>
          </button>
        </div>
      </div>

      {/* OW Ribbon / Compact Toolbar slot */}
      {children}
    </header>
  );
}
