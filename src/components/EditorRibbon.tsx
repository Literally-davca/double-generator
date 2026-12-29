import { useEffect, useRef, useState } from "react";
import type {
  DobbleSettings,
  Language,
  PaperSize,
  RibbonMode,
  SymbolsPerCard,
} from "../types/dobble";
import { VARIANTS, getVariantInfo } from "../lib/math";
import { translate } from "../lib/i18n";
import { ICONS, MdiIcon } from "./icons";

export type RibbonTabId = "home" | "style" | "back" | "print";

export interface EditorRibbonProps {
  lang: Language;
  mode: RibbonMode;
  onModeChange: (mode: RibbonMode) => void;
  settings: DobbleSettings;
  hasSelectedImage: boolean;
  onAddImages: () => void;
  onAddText: () => void;
  onCropSelected: () => void;
  onReplaceSelected: () => void;
  onReshuffle: () => void;
  onResetCard: () => void;
  onUpdateSettings: (patch: Partial<DobbleSettings>, recordHistory?: boolean) => void;
  onUpdateCaption: (patch: Partial<DobbleSettings["caption"]>, recordHistory?: boolean) => void;
  onUpdateBackside: (patch: Partial<DobbleSettings["backside"]>, recordHistory?: boolean) => void;
  onUpdatePrint: (patch: Partial<DobbleSettings["print"]>, recordHistory?: boolean) => void;
  onOpenExport: () => void;
  onOpenPrint: () => void;
  onSwitchToSheets: () => void;
}

function RibbonLargeButton({
  icon,
  label,
  active,
  disabled,
  onClick,
}: {
  icon: string;
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`group flex min-w-14 shrink-0 flex-col items-center justify-center gap-1 rounded-xl px-2 py-1.5 text-[11px] font-medium leading-tight transition-all active:scale-[0.97] disabled:opacity-40 ${
        active
          ? "bg-accent-surface text-primary shadow-2xs"
          : "text-fg-body hover:bg-canvas-hover hover:text-fg"
      }`}
    >
      <MdiIcon
        path={icon}
        size={19}
        className="transition-transform duration-150 group-hover:scale-105"
      />
      <span className="whitespace-nowrap">{label}</span>
    </button>
  );
}

function RibbonSmallButton({
  icon,
  label,
  active,
  disabled,
  onClick,
}: {
  icon?: string;
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2 py-1 text-xs font-medium transition-colors active:scale-[0.98] disabled:opacity-40 ${
        active
          ? "border-accent-selected bg-accent-surface text-primary"
          : "border-transparent text-fg-body hover:bg-surface-muted hover:text-fg"
      }`}
    >
      {icon && <MdiIcon path={icon} size={15} />}
      <span>{label}</span>
    </button>
  );
}

function RibbonGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex shrink-0 flex-col justify-between border-r border-line-subtle px-3 first:pl-1 last:border-r-0">
      <div className="flex flex-1 items-center gap-1.5">{children}</div>
      <div className="mt-1 text-center text-[10px] font-medium tracking-wide text-fg-subtle">
        {label}
      </div>
    </div>
  );
}

export function EditorRibbon({
  lang,
  mode,
  onModeChange,
  settings,
  hasSelectedImage,
  onAddImages,
  onAddText,
  onCropSelected,
  onReplaceSelected,
  onReshuffle,
  onResetCard,
  onUpdateSettings,
  onUpdateCaption,
  onUpdateBackside,
  onUpdatePrint,
  onOpenExport,
  onOpenPrint,
  onSwitchToSheets,
}: EditorRibbonProps) {
  const t = (key: Parameters<typeof translate>[1]) => translate(lang, key);
  const [activeTab, setActiveTab] = useState<RibbonTabId>("home");
  const [tabsExpanded, setTabsExpanded] = useState(false);
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const modeMenuRef = useRef<HTMLDivElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (modeMenuOpen && !modeMenuRef.current?.contains(e.target as Node)) {
        setModeMenuOpen(false);
      }
      if (mode === "tabs-only" && tabsExpanded && !rootRef.current?.contains(e.target as Node)) {
        setTabsExpanded(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [modeMenuOpen, mode, tabsExpanded]);

  const variant = getVariantInfo(settings.symbolsPerCard);

  const modeToggle = (
    <div ref={modeMenuRef} className="relative mb-1 shrink-0">
      <button
        type="button"
        onClick={() => setModeMenuOpen((o) => !o)}
        className="inline-flex h-6 items-center gap-1 rounded-lg border border-line bg-surface-subtle px-2 text-[11px] font-medium text-fg-muted transition-colors hover:bg-surface-muted hover:text-fg"
        title={t("ribbonModeFull")}
      >
        <MdiIcon path={mode === "hidden" || mode === "tabs-only" ? ICONS.chevronDown : ICONS.chevronUp} size={14} />
      </button>
      {modeMenuOpen && (
        <div className="absolute right-0 top-full z-50 mt-1 w-52 rounded-2xl border border-line bg-surface p-1.5 shadow-xl">
          {(
            [
              ["ribbon", t("ribbonModeFull")],
              ["compact", t("ribbonModeCompact")],
              ["tabs-only", t("ribbonModeTabs")],
              ["hidden", t("ribbonModeHidden")],
            ] as Array<[RibbonMode, string]>
          ).map(([val, lbl]) => (
            <button
              key={val}
              type="button"
              onClick={() => {
                onModeChange(val);
                setModeMenuOpen(false);
              }}
              className={`flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs font-medium ${
                mode === val ? "bg-accent-surface text-primary" : "text-fg hover:bg-surface-muted"
              }`}
            >
              <span className="flex h-4 w-4 items-center justify-center">
                {mode === val && <MdiIcon path={ICONS.check} size={14} />}
              </span>
              <span>{lbl}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );

  if (mode === "hidden") {
    return <div className="flex justify-end">{modeToggle}</div>;
  }

  // OW signature rounded pill toolbar (#edf2fa) for Compact mode
  if (mode === "compact") {
    return (
      <div role="toolbar" aria-label={t("ribbonModeCompact")} className="flex items-center gap-1.5 overflow-x-auto rounded-[1.25rem] bg-toolbar px-2.5 py-1">
        <RibbonSmallButton icon={ICONS.imageAdd} label={t("addImages")} onClick={onAddImages} />
        <RibbonSmallButton icon={ICONS.text} label={t("addText")} onClick={onAddText} />
        <span className="mx-1 h-4 w-px shrink-0 bg-line-strong" />
        <select
          value={settings.symbolsPerCard}
          onChange={(e) => onUpdateSettings({ symbolsPerCard: Number(e.target.value) as SymbolsPerCard })}
          className="h-7 rounded-lg border border-line bg-surface px-2 text-xs font-medium text-fg outline-none focus:border-primary"
        >
          {VARIANTS.map((v) => (
            <option key={v.symbolsPerCard} value={v.symbolsPerCard}>
              {v.symbolsPerCard} ({v.totalCards})
            </option>
          ))}
        </select>
        <span className="mx-1 h-4 w-px shrink-0 bg-line-strong" />
        <RibbonSmallButton icon={ICONS.shuffle} label={t("reshuffle")} onClick={onReshuffle} />
        <RibbonSmallButton
          icon={ICONS.crop}
          label={t("cropImage")}
          disabled={!hasSelectedImage}
          onClick={onCropSelected}
        />
        <RibbonSmallButton
          icon={ICONS.imageReplace}
          label={t("replaceImage")}
          disabled={!hasSelectedImage}
          onClick={onReplaceSelected}
        />
        <span className="mx-1 h-4 w-px shrink-0 bg-line-strong" />
        <RibbonSmallButton
          icon={ICONS.textColor}
          label={t("captionsToggle")}
          active={settings.caption.enabled}
          onClick={() => onUpdateCaption({ enabled: !settings.caption.enabled })}
        />
        <RibbonSmallButton
          icon={ICONS.flip}
          label={t("backsideToggle")}
          active={settings.backside.enabled}
          onClick={() => onUpdateBackside({ enabled: !settings.backside.enabled })}
        />
        <div className="flex-1" />
        {modeToggle}
      </div>
    );
  }

  const tabs: Array<{ id: RibbonTabId; label: string }> = [
    { id: "home", label: t("ribbonHome") },
    { id: "style", label: t("ribbonStyle") },
    { id: "back", label: t("ribbonBack") },
    { id: "print", label: t("ribbonPrint") },
  ];

  const showPanel = mode === "ribbon" || (mode === "tabs-only" && tabsExpanded);

  return (
    <div
      ref={rootRef}
      role="toolbar"
      aria-label="Editor Ribbon"
      className="relative rounded-2xl border border-line bg-surface shadow-2xs"
    >
      <div
        className={`flex items-center justify-between gap-2 px-2.5 pt-1 ${
          showPanel ? "border-b border-line" : ""
        }`}
      >
        <div className="flex items-end gap-0.5 overflow-x-auto">
          {tabs.map((tab) => {
            const selected = activeTab === tab.id && showPanel;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  if (mode === "tabs-only") {
                    setTabsExpanded((prev) => (activeTab === tab.id ? !prev : true));
                  }
                  setActiveTab(tab.id);
                }}
                className={`relative whitespace-nowrap rounded-t-lg px-3 pb-1.5 pt-1 text-[12.5px] transition-colors ${
                  selected
                    ? "bg-surface font-semibold text-primary after:absolute after:bottom-0 after:left-2.5 after:right-2.5 after:h-0.5 after:rounded-t after:bg-primary"
                    : "font-medium text-fg-secondary hover:bg-surface-muted hover:text-fg"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
        {modeToggle}
      </div>

      {showPanel && (
        <div className="flex min-h-[76px] items-stretch overflow-x-auto px-2 py-1.5">
          {activeTab === "home" && (
            <>
              <RibbonGroup label={t("symbolsGroup")}>
                <RibbonLargeButton icon={ICONS.imageAdd} label={t("addImages")} onClick={onAddImages} />
                <RibbonLargeButton icon={ICONS.text} label={t("addText")} onClick={onAddText} />
                <RibbonLargeButton
                  icon={ICONS.crop}
                  label={t("cropImage")}
                  disabled={!hasSelectedImage}
                  onClick={onCropSelected}
                />
                <RibbonLargeButton
                  icon={ICONS.imageReplace}
                  label={t("replaceImage")}
                  disabled={!hasSelectedImage}
                  onClick={onReplaceSelected}
                />
              </RibbonGroup>

              <RibbonGroup label={t("variantGroup")}>
                <div className="flex flex-col gap-1">
                  <select
                    value={settings.symbolsPerCard}
                    onChange={(e) =>
                      onUpdateSettings({ symbolsPerCard: Number(e.target.value) as SymbolsPerCard })
                    }
                    className="h-7 rounded-lg border border-line bg-surface px-2 text-xs font-medium text-fg outline-none focus:border-primary"
                  >
                    {VARIANTS.map((v) => (
                      <option key={v.symbolsPerCard} value={v.symbolsPerCard}>
                        {v.symbolsPerCard} {lang === "cs" ? "symbolů" : "symbols"} · {v.totalCards}{" "}
                        {lang === "cs" ? "karet" : "cards"}
                      </option>
                    ))}
                  </select>
                  <span className="px-0.5 text-[10.5px] text-fg-muted">
                    PG(2, {variant.order}) · {variant.fieldLabel}
                  </span>
                </div>
              </RibbonGroup>

              <RibbonGroup label={t("rotationLayoutGroup")}>
                <RibbonLargeButton icon={ICONS.shuffle} label={t("reshuffle")} onClick={onReshuffle} />
                <div className="flex flex-col gap-1">
                  <div className="inline-flex rounded-lg bg-surface-muted p-0.5">
                    {(
                      [
                        ["full", t("rotFull")],
                        ["limited", t("rotLimited")],
                        ["step45", t("rotStep45")],
                        ["step90", t("rotStep90")],
                        ["none", t("rotNone")],
                      ] as const
                    ).map(([rot, lbl]) => (
                      <button
                        key={rot}
                        type="button"
                        onClick={() => onUpdateSettings({ rotationMode: rot })}
                        className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors ${
                          settings.rotationMode === rot
                            ? "bg-surface text-primary shadow-2xs"
                            : "text-fg-secondary hover:text-fg"
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                  <div className="inline-flex rounded-lg bg-surface-muted p-0.5">
                    <button
                      type="button"
                      onClick={() => onUpdateSettings({ layoutMode: "organic" })}
                      className={`flex-1 rounded-md px-2 py-0.5 text-[11px] font-medium ${
                        settings.layoutMode === "organic"
                          ? "bg-surface text-primary shadow-2xs"
                          : "text-fg-secondary"
                      }`}
                    >
                      {t("layoutOrganic")}
                    </button>
                    <button
                      type="button"
                      onClick={() => onUpdateSettings({ layoutMode: "ring" })}
                      className={`flex-1 rounded-md px-2 py-0.5 text-[11px] font-medium ${
                        settings.layoutMode === "ring"
                          ? "bg-surface text-primary shadow-2xs"
                          : "text-fg-secondary"
                      }`}
                    >
                      {t("layoutRing")}
                    </button>
                  </div>
                </div>
              </RibbonGroup>

              <RibbonGroup label={t("cardGroup")}>
                <RibbonLargeButton
                  icon={ICONS.textColor}
                  label={t("captionsToggle")}
                  active={settings.caption.enabled}
                  onClick={() => onUpdateCaption({ enabled: !settings.caption.enabled })}
                />
                <RibbonLargeButton icon={ICONS.restore} label={t("resetCard")} onClick={onResetCard} />
              </RibbonGroup>
            </>
          )}

          {activeTab === "style" && (
            <>
              <RibbonGroup label={t("shapeGroup")}>
                <RibbonSmallButton
                  icon={ICONS.circle}
                  label={t("shapeCircle")}
                  active={settings.cardShape === "circle"}
                  onClick={() => onUpdateSettings({ cardShape: "circle" })}
                />
                <RibbonSmallButton
                  icon={ICONS.rounded}
                  label={t("shapeRounded")}
                  active={settings.cardShape === "rounded"}
                  onClick={() => onUpdateSettings({ cardShape: "rounded" })}
                />
                <RibbonSmallButton
                  icon={ICONS.square}
                  label={t("shapeSquare")}
                  active={settings.cardShape === "square"}
                  onClick={() => onUpdateSettings({ cardShape: "square" })}
                />
              </RibbonGroup>

              <RibbonGroup label={t("borderGroup")}>
                <RibbonSmallButton
                  icon={ICONS.border}
                  label={t("borderColor")}
                  active={settings.borderEnabled}
                  onClick={() => onUpdateSettings({ borderEnabled: !settings.borderEnabled })}
                />
                <label className="flex items-center gap-2 text-xs font-medium text-fg-body">
                  <span>{t("borderThickness")}</span>
                  <input
                    type="range"
                    min={0.5}
                    max={4}
                    step={0.5}
                    value={settings.borderWidthMm}
                    onChange={(e) => onUpdateSettings({ borderWidthMm: Number(e.target.value) }, false)}
                    className="w-20"
                  />
                  <span className="w-10 text-right text-[11px] font-semibold text-primary tabular-nums">
                    {settings.borderWidthMm} mm
                  </span>
                </label>
              </RibbonGroup>

              <RibbonGroup label={t("captionsGroup")}>
                <RibbonSmallButton
                  icon={ICONS.textColor}
                  label={t("captionsToggle")}
                  active={settings.caption.enabled}
                  onClick={() => onUpdateCaption({ enabled: !settings.caption.enabled })}
                />
                <label className="flex items-center gap-2 text-xs font-medium text-fg-body">
                  <span>{t("captionGap")}</span>
                  <input
                    type="range"
                    min={0}
                    max={36}
                    value={settings.caption.gap}
                    onChange={(e) => onUpdateCaption({ gap: Number(e.target.value) }, false)}
                    className="w-20"
                  />
                  <span className="w-8 text-right text-[11px] font-semibold text-primary tabular-nums">
                    {settings.caption.gap}
                  </span>
                </label>
                <RibbonSmallButton
                  icon={ICONS.fill}
                  label={lang === "cs" ? "Podklad" : "Pill"}
                  active={settings.caption.pillBackground}
                  onClick={() => onUpdateCaption({ pillBackground: !settings.caption.pillBackground })}
                />
              </RibbonGroup>
            </>
          )}

          {activeTab === "back" && (
            <>
              <RibbonGroup label={t("backSide")}>
                <RibbonLargeButton
                  icon={ICONS.flip}
                  label={settings.backside.enabled ? (lang === "cs" ? "Aktivní" : "Enabled") : (lang === "cs" ? "Vypnuto" : "Off")}
                  active={settings.backside.enabled}
                  onClick={() => onUpdateBackside({ enabled: !settings.backside.enabled })}
                />
              </RibbonGroup>

              <RibbonGroup label={t("backSizeGroup")}>
                <div className="flex items-center gap-4">
                  <label className="flex items-center gap-2 text-xs font-medium text-fg-body">
                    <span>{t("motifScale")}</span>
                    <input
                      type="range"
                      min={15}
                      max={120}
                      value={settings.backside.motifScale}
                      onChange={(e) => onUpdateBackside({ motifScale: Number(e.target.value) }, false)}
                      className="w-24"
                    />
                    <span className="w-10 text-right text-[11px] font-semibold text-primary tabular-nums">
                      {settings.backside.motifScale} %
                    </span>
                  </label>
                  <label className="flex items-center gap-2 text-xs font-medium text-fg-body">
                    <span>{t("bleedMm")}</span>
                    <input
                      type="range"
                      min={-5}
                      max={10}
                      step={0.5}
                      value={settings.backside.bleedMm}
                      onChange={(e) => onUpdateBackside({ bleedMm: Number(e.target.value) }, false)}
                      className="w-24"
                    />
                    <span className="w-12 text-right text-[11px] font-semibold text-primary tabular-nums">
                      {settings.backside.bleedMm >= 0 ? "+" : ""}
                      {settings.backside.bleedMm} mm
                    </span>
                  </label>
                </div>
              </RibbonGroup>

              <RibbonGroup label={t("backStyleGroup")}>
                <div className="inline-flex rounded-lg bg-surface-muted p-0.5">
                  {(
                    [
                      ["none", lang === "cs" ? "Bez vzoru" : "None"],
                      ["dots", lang === "cs" ? "Tečky" : "Dots"],
                      ["rings", lang === "cs" ? "Kruhy" : "Rings"],
                      ["grid", lang === "cs" ? "Mřížka" : "Grid"],
                    ] as const
                  ).map(([pat, lbl]) => (
                    <button
                      key={pat}
                      type="button"
                      onClick={() => onUpdateBackside({ pattern: pat })}
                      className={`rounded-md px-2 py-1 text-[11px] font-medium ${
                        settings.backside.pattern === pat
                          ? "bg-surface text-primary shadow-2xs"
                          : "text-fg-secondary"
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
                <RibbonSmallButton
                  icon={ICONS.cut}
                  label={t("cutline")}
                  active={settings.backside.showCutline}
                  onClick={() => onUpdateBackside({ showCutline: !settings.backside.showCutline })}
                />
              </RibbonGroup>
            </>
          )}

          {activeTab === "print" && (
            <>
              <RibbonGroup label={t("sheetLayoutGroup")}>
                <select
                  value={settings.print.paperSize}
                  onChange={(e) => {
                    onUpdatePrint({ paperSize: e.target.value as PaperSize });
                    onSwitchToSheets();
                  }}
                  className="h-7 rounded-lg border border-line bg-surface px-2 text-xs font-medium text-fg"
                >
                  <option value="A4">A4</option>
                  <option value="A3">A3</option>
                  <option value="Letter">Letter</option>
                </select>

                <div className="inline-flex rounded-lg bg-surface-muted p-0.5">
                  <button
                    type="button"
                    onClick={() => onUpdatePrint({ sizingMode: "per-page" })}
                    className={`rounded-md px-2 py-1 text-[11px] font-medium ${
                      settings.print.sizingMode === "per-page"
                        ? "bg-surface text-primary shadow-2xs"
                        : "text-fg-secondary"
                    }`}
                  >
                    {t("perPage")}
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdatePrint({ sizingMode: "exact-mm" })}
                    className={`rounded-md px-2 py-1 text-[11px] font-medium ${
                      settings.print.sizingMode === "exact-mm"
                        ? "bg-surface text-primary shadow-2xs"
                        : "text-fg-secondary"
                    }`}
                  >
                    {t("exactMm")}
                  </button>
                </div>

                {settings.print.sizingMode === "per-page" ? (
                  <select
                    value={settings.print.cardsPerPage}
                    onChange={(e) => {
                      onUpdatePrint({
                        cardsPerPage: Number(e.target.value) as DobbleSettings["print"]["cardsPerPage"],
                      });
                      onSwitchToSheets();
                    }}
                    className="h-7 rounded-lg border border-line bg-surface px-2 text-xs font-medium text-fg"
                  >
                    {[1, 2, 3, 4, 6, 8, 9, 12].map((n) => (
                      <option key={n} value={n}>
                        {n} / {settings.print.paperSize}
                      </option>
                    ))}
                  </select>
                ) : (
                  <label className="flex items-center gap-1.5 text-xs font-medium">
                    <input
                      type="number"
                      min={30}
                      max={190}
                      value={settings.print.exactCardMm}
                      onChange={(e) => onUpdatePrint({ exactCardMm: Number(e.target.value) || 85 })}
                      className="h-7 w-16 rounded-lg border border-line bg-surface px-2 text-xs font-semibold text-primary tabular-nums"
                    />
                    <span className="text-fg-muted">mm</span>
                  </label>
                )}
              </RibbonGroup>

              <RibbonGroup label={t("duplexGroup")}>
                <div className="inline-flex rounded-lg bg-surface-muted p-0.5">
                  <button
                    type="button"
                    onClick={() => onUpdateBackside({ duplexEdge: "long" })}
                    className={`rounded-md px-2 py-1 text-[11px] font-medium ${
                      settings.backside.duplexEdge === "long"
                        ? "bg-surface text-primary shadow-2xs"
                        : "text-fg-secondary"
                    }`}
                  >
                    {t("longEdge")}
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateBackside({ duplexEdge: "short" })}
                    className={`rounded-md px-2 py-1 text-[11px] font-medium ${
                      settings.backside.duplexEdge === "short"
                        ? "bg-surface text-primary shadow-2xs"
                        : "text-fg-secondary"
                    }`}
                  >
                    {t("shortEdge")}
                  </button>
                </div>
                <RibbonSmallButton
                  icon={ICONS.cut}
                  label={t("cropMarks")}
                  active={settings.print.showCropMarks}
                  onClick={() => onUpdatePrint({ showCropMarks: !settings.print.showCropMarks })}
                />
              </RibbonGroup>

              <RibbonGroup label={t("outputGroup")}>
                <RibbonLargeButton icon={ICONS.pdf} label="PDF / ZIP" onClick={onOpenExport} />
                <RibbonLargeButton icon={ICONS.print} label={t("print")} onClick={onOpenPrint} />
              </RibbonGroup>
            </>
          )}
        </div>
      )}
    </div>
  );
}
