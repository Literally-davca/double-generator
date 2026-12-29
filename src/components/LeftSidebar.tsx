import { useState } from "react";
import type { DobbleSettings, Language, SlotOverride, SymbolItem } from "../types/dobble";
import { translate } from "../lib/i18n";
import { ICONS, MdiIcon } from "./icons";
import { CardSvg } from "./CardSvg";

const SYMBOL_DND_MIME = "application/x-dobble-symbol";

export interface LeftSidebarProps {
  lang: Language;
  tab: "symbols" | "cards";
  onTabChange: (tab: "symbols" | "cards") => void;
  symbols: SymbolItem[];
  requiredSymbols: number;
  deck: number[][];
  settings: DobbleSettings;
  overrides: Record<string, SlotOverride>;
  selectedSymbolIndex: number;
  selectedCardIndex: number;
  onSelectSymbol: (index: number) => void;
  onOpenSymbolLightbox: (index: number) => void;
  onSelectCard: (cardIndex: number) => void;
  onAddImages: () => void;
  onDropFiles: (files: FileList) => void;
  onAddText: () => void;
  onFillCaptions: () => void;
  onClearCaptions: () => void;
  onUpdateCaption: (symbolId: string, caption: string) => void;
  onCropSymbol: (symbolId: string) => void;
  onReplaceImage: (symbolId: string) => void;
  onDeleteSymbol: (symbolId: string) => void;
  onReorderSymbol: (fromIndex: number, toIndex: number) => void;
  onActivateSymbol: (fromIndex: number) => void;
}

export function LeftSidebar({
  lang,
  tab,
  onTabChange,
  symbols,
  requiredSymbols,
  deck,
  settings,
  overrides,
  selectedSymbolIndex,
  selectedCardIndex,
  onSelectSymbol,
  onOpenSymbolLightbox,
  onSelectCard,
  onAddImages,
  onDropFiles,
  onAddText,
  onFillCaptions,
  onClearCaptions,
  onUpdateCaption,
  onCropSymbol,
  onReplaceImage,
  onDeleteSymbol,
  onReorderSymbol,
  onActivateSymbol,
}: LeftSidebarProps) {
  const cs = lang === "cs";
  const t = (key: Parameters<typeof translate>[1]) => translate(lang, key);
  const [fileDragOver, setFileDragOver] = useState(false);
  const [draggingIdx, setDraggingIdx] = useState<number | null>(null);
  const [dropTargetIdx, setDropTargetIdx] = useState<number | null>(null);

  const filledCount = Math.min(symbols.length, requiredSymbols);
  const hasAnyImageCaption = symbols.some((s) => s.kind === "image" && s.caption.trim().length > 0);
  const extraCount = Math.max(0, symbols.length - requiredSymbols);

  const isInternalSymbolDrag = (dt: DataTransfer) =>
    draggingIdx !== null || Array.from(dt.types).includes(SYMBOL_DND_MIME);

  return (
    <aside
      onDragOver={(e) => {
        if (isInternalSymbolDrag(e.dataTransfer)) return;
        e.preventDefault();
        setFileDragOver(true);
      }}
      onDragLeave={(e) => {
        if (isInternalSymbolDrag(e.dataTransfer)) return;
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setFileDragOver(false);
        }
      }}
      onDrop={(e) => {
        if (isInternalSymbolDrag(e.dataTransfer)) return;
        e.preventDefault();
        setFileDragOver(false);
        if (e.dataTransfer.files?.length) onDropFiles(e.dataTransfer.files);
      }}
      className={`ep-no-print flex w-[316px] shrink-0 flex-col border-r border-line bg-surface transition-colors ${
        fileDragOver ? "bg-accent-tint ring-2 ring-inset ring-primary" : ""
      }`}
    >
      {/* Top Tabs: Symbols | Cards */}
      <div className="flex gap-1.5 border-b border-line-subtle px-3 pb-2 pt-2.5">
        <button
          type="button"
          onClick={() => onTabChange("symbols")}
          className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[12.5px] font-semibold transition-colors ${
            tab === "symbols"
              ? "bg-accent-surface text-primary"
              : "bg-surface-muted text-fg-secondary hover:text-fg"
          }`}
        >
          <MdiIcon path={ICONS.shape} size={15} />
          <span>{t("tabSymbols")}</span>
          <span
            className={`rounded-full px-1.5 py-0.5 text-[10.5px] font-bold tabular-nums ${
              filledCount === requiredSymbols
                ? "bg-success-tint text-success"
                : "bg-primary/15 text-primary"
            }`}
          >
            {filledCount}/{requiredSymbols}
          </span>
        </button>

        <button
          type="button"
          onClick={() => onTabChange("cards")}
          className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[12.5px] font-semibold transition-colors ${
            tab === "cards"
              ? "bg-accent-surface text-primary"
              : "bg-surface-muted text-fg-secondary hover:text-fg"
          }`}
        >
          <MdiIcon path={ICONS.cards} size={15} />
          <span>{t("tabCards")}</span>
          <span className="rounded-full bg-primary/15 px-1.5 py-0.5 text-[10.5px] font-bold text-primary tabular-nums">
            {deck.length}
          </span>
        </button>
      </div>

      {/* Action bar for Symbols tab */}
      {tab === "symbols" && (
        <div className="flex flex-wrap items-center gap-1.5 border-b border-line-subtle bg-surface-subtle px-3 py-2">
          <button
            type="button"
            onClick={onAddImages}
            className="inline-flex items-center gap-1 rounded-lg border border-accent-selected bg-accent-tint px-2.5 py-1 text-[11.5px] font-semibold text-primary transition-colors hover:bg-accent-selected"
          >
            <MdiIcon path={ICONS.imageAdd} size={14} />
            <span>{t("addImages")}</span>
          </button>
          <button
            type="button"
            onClick={onAddText}
            className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1 text-[11.5px] font-medium text-fg-body transition-colors hover:border-line-strong hover:bg-canvas-hover"
          >
            <MdiIcon path={ICONS.text} size={14} />
            <span>{t("addText")}</span>
          </button>
          <button
            type="button"
            onClick={hasAnyImageCaption ? onClearCaptions : onFillCaptions}
            className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2 py-1 text-[11px] font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg"
            title={hasAnyImageCaption ? t("clearCaptions") : t("fillCaptionsFromNames")}
          >
            <MdiIcon path={ICONS.textColor} size={13} />
            <span>{hasAnyImageCaption ? t("clearCaptions") : t("fillCaptionsFromNames")}</span>
          </button>
        </div>
      )}

      {/* Main Scrollable List */}
      <div className="flex-1 space-y-1.5 overflow-y-auto px-2.5 py-2">
        {tab === "symbols" ? (
          <>
            {symbols.length === 0 && (
              <div
                onClick={onAddImages}
                className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-line-strong bg-surface-subtle px-4 py-8 text-center transition-colors hover:border-primary hover:bg-accent-tint/50"
              >
                <MdiIcon path={ICONS.imageAdd} size={32} className="mb-2 text-primary" />
                <p className="text-xs font-semibold text-fg">
                  {cs ? "Přetáhni obrázky sem nebo klikni" : "Drop images here or click"}
                </p>
                <p className="mt-1 text-[11px] text-fg-muted">
                  {cs
                    ? `Potřeba ${requiredSymbols} symbolů (nebo vlož Ctrl+V)`
                    : `Need ${requiredSymbols} symbols (or paste Ctrl+V)`}
                </p>
              </div>
            )}

            {symbols.map((sym, idx) => {
              const isUnused = idx >= requiredSymbols;
              const isSelected = selectedSymbolIndex === idx;
              const isDragging = draggingIdx === idx;
              const showDropLineBefore =
                dropTargetIdx === idx && draggingIdx !== null && draggingIdx !== idx;

              return (
                <div key={sym.id}>
                  {/* Clear visual divider before over-limit tray */}
                  {idx === requiredSymbols && (
                    <div className="my-2.5 flex items-center gap-2 px-1">
                      <span className="h-px flex-1 bg-warning/35" />
                      <span className="rounded-full border border-warning-line bg-warning-tint px-2.5 py-0.5 text-[10.5px] font-bold text-warning">
                        {cs
                          ? `Nad limit — zásobník (${extraCount})`
                          : `Over limit — tray (${extraCount})`}
                      </span>
                      <span className="h-px flex-1 bg-warning/35" />
                    </div>
                  )}

                  {/* Blue insertion line during drag & drop */}
                  {showDropLineBefore && (
                    <div className="mb-1 h-0.5 rounded-full bg-primary shadow-[0_0_0_2px_rgba(37,99,235,0.2)]" />
                  )}

                  <div
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData(SYMBOL_DND_MIME, String(idx));
                      e.dataTransfer.effectAllowed = "move";
                      setDraggingIdx(idx);
                    }}
                    onDragOver={(e) => {
                      if (!isInternalSymbolDrag(e.dataTransfer)) return;
                      e.preventDefault();
                      e.stopPropagation();
                      e.dataTransfer.dropEffect = "move";
                      if (dropTargetIdx !== idx) setDropTargetIdx(idx);
                    }}
                    onDrop={(e) => {
                      if (!isInternalSymbolDrag(e.dataTransfer)) return;
                      e.preventDefault();
                      e.stopPropagation();
                      const raw = e.dataTransfer.getData(SYMBOL_DND_MIME);
                      const from = draggingIdx ?? (raw !== "" ? Number(raw) : null);
                      if (from !== null && !Number.isNaN(from) && from !== idx) {
                        onReorderSymbol(from, idx);
                        onSelectSymbol(idx);
                      }
                      setDraggingIdx(null);
                      setDropTargetIdx(null);
                    }}
                    onDragEnd={() => {
                      setDraggingIdx(null);
                      setDropTargetIdx(null);
                    }}
                    onClick={() => onSelectSymbol(idx)}
                    onDoubleClick={() => onOpenSymbolLightbox(idx)}
                    className={`group flex cursor-pointer items-center gap-1.5 rounded-xl border p-1.5 transition-all ${
                      isDragging
                        ? "opacity-40 border-dashed border-primary bg-accent-tint"
                        : isSelected
                          ? "border-primary bg-accent-tint shadow-[0_0_0_1px_rgba(37,99,235,0.14)]"
                          : isUnused
                            ? "border-line-subtle bg-surface-subtle/80 opacity-80 hover:border-line hover:bg-canvas-hover hover:opacity-100"
                            : "border-line-subtle bg-surface hover:border-line hover:bg-canvas-hover"
                    }`}
                  >
                    {/* Drag Handle */}
                    <span
                      title={cs ? "Přetáhni pro změnu pořadí" : "Drag to reorder"}
                      className="flex h-7 w-4 shrink-0 cursor-grab items-center justify-center text-fg-subtle transition-colors group-hover:text-fg-muted active:cursor-grabbing"
                    >
                      <MdiIcon path={ICONS.drag} size={15} />
                    </span>

                    {/* Thumbnail with hover zoom button */}
                    <div
                      className={`group/thumb relative flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden border border-line bg-surface-subtle ${
                        sym.kind === "image" && sym.crop.shape === "circle" ? "rounded-full" : "rounded-lg"
                      }`}
                    >
                      <span className="pointer-events-none absolute left-0.5 top-0 z-10 rounded bg-surface/85 px-1 text-[9px] font-bold text-fg-muted">
                        {idx + 1}
                      </span>
                      {sym.kind === "image" && (sym.croppedDataUrl || sym.imageDataUrl) ? (
                        <img
                          src={sym.croppedDataUrl || sym.imageDataUrl}
                          alt={sym.caption || sym.filename || ""}
                          className="h-full w-full object-contain"
                        />
                      ) : (
                        <span className="truncate px-1 text-center text-[11px] font-bold text-fg">
                          {sym.caption || "Aa"}
                        </span>
                      )}

                      {/* Hover Magnify Overlay */}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectSymbol(idx);
                          onOpenSymbolLightbox(idx);
                        }}
                        title={cs ? "Zvětšit náhled a rychlý ořez" : "Enlarge preview & quick crop"}
                        aria-label={cs ? "Zvětšit náhled" : "Enlarge preview"}
                        className="absolute inset-0 z-20 flex items-center justify-center bg-slate-900/45 text-white opacity-0 transition-opacity group-hover/thumb:opacity-100 focus:opacity-100"
                      >
                        <MdiIcon path={ICONS.magnify} size={17} />
                      </button>
                    </div>

                    {/* Inline Caption Input */}
                    <div className="min-w-0 flex-1">
                      <input
                        value={sym.caption}
                        placeholder={
                          sym.kind === "image"
                            ? t("captionPlaceholder")
                            : t("textSymbolPlaceholder")
                        }
                        onClick={(e) => e.stopPropagation()}
                        onDoubleClick={(e) => e.stopPropagation()}
                        onChange={(e) => onUpdateCaption(sym.id, e.target.value)}
                        className="w-full rounded-md border border-transparent bg-transparent px-1.5 py-0.5 text-[12.5px] font-medium text-fg outline-none placeholder:font-normal placeholder:text-fg-subtle hover:border-line hover:bg-surface/80 focus:border-primary focus:bg-surface"
                      />
                      <div className="flex items-center gap-1.5 px-1.5 text-[10.5px] text-fg-muted">
                        <span>
                          {sym.kind === "text"
                            ? "Text"
                            : sym.crop.shape === "circle"
                              ? t("cropCircle")
                              : sym.crop.shape === "square"
                                ? "1:1"
                                : t("cropFree")}
                        </span>
                        {isUnused && (
                          <span className="font-medium text-warning">
                            · {cs ? "mimo hru" : "inactive"}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Row Actions: Activate (if over limit), Crop, Replace Image, Delete */}
                    <div
                      className="flex shrink-0 items-center gap-0.5"
                      onClick={(e) => e.stopPropagation()}
                      onDoubleClick={(e) => e.stopPropagation()}
                    >
                      {isUnused && (
                        <button
                          type="button"
                          onClick={() => {
                            onActivateSymbol(idx);
                            onSelectSymbol(Math.max(0, requiredSymbols - 1));
                          }}
                          title={cs ? "Aktivovat do herní sady" : "Move into active deck"}
                          aria-label={cs ? "Aktivovat" : "Activate"}
                          className="flex h-6 w-6 items-center justify-center rounded-md text-primary transition-colors hover:bg-accent-surface"
                        >
                          <MdiIcon path={ICONS.activate} size={16} />
                        </button>
                      )}
                      {sym.kind === "image" && (
                        <button
                          type="button"
                          onClick={() => onCropSymbol(sym.id)}
                          title={t("cropImage")}
                          aria-label={t("cropImage")}
                          className="flex h-6 w-6 items-center justify-center rounded-md text-fg-muted transition-colors hover:bg-surface hover:text-primary hover:shadow-2xs"
                        >
                          <MdiIcon path={ICONS.crop} size={14} />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onReplaceImage(sym.id)}
                        title={t("replaceImage")}
                        aria-label={t("replaceImage")}
                        className="flex h-6 w-6 items-center justify-center rounded-md text-fg-muted transition-colors hover:bg-surface hover:text-primary hover:shadow-2xs"
                      >
                        <MdiIcon path={ICONS.imageReplace} size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteSymbol(sym.id)}
                        title={t("deleteSymbol")}
                        aria-label={t("deleteSymbol")}
                        className="flex h-6 w-6 items-center justify-center rounded-md text-fg-muted transition-colors hover:bg-danger-tint hover:text-danger"
                      >
                        <MdiIcon path={ICONS.delete} size={14} />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}

            {/* Remaining placeholder slots indicator */}
            {symbols.length < requiredSymbols && (
              <div
                onClick={onAddImages}
                className="flex cursor-pointer items-center justify-between rounded-xl border border-dashed border-line-strong bg-surface-subtle px-3 py-2 text-xs text-fg-muted transition-colors hover:border-primary hover:bg-accent-tint/50 hover:text-primary"
              >
                <span className="flex items-center gap-1.5 font-medium">
                  <MdiIcon path={ICONS.plus} size={15} />
                  {cs
                    ? `Zbývá doplnit ${requiredSymbols - symbols.length} symbolů`
                    : `${requiredSymbols - symbols.length} symbols remaining`}
                </span>
                <span className="text-[11px] font-semibold">
                  #{symbols.length + 1}–#{requiredSymbols}
                </span>
              </div>
            )}
          </>
        ) : (
          /* Cards Filmstrip */
          deck.map((symIndices, cardIdx) => {
            const active = selectedCardIndex === cardIdx;
            return (
              <button
                key={cardIdx}
                type="button"
                onClick={() => onSelectCard(cardIdx)}
                className={`flex w-full items-center gap-2.5 rounded-xl border p-2 text-left transition-all ${
                  active
                    ? "border-primary bg-accent-tint"
                    : "border-line-subtle bg-surface hover:border-line hover:bg-canvas-hover"
                }`}
              >
                <span
                  className={`w-7 shrink-0 text-right text-xs font-bold tabular-nums ${
                    active ? "text-primary" : "text-fg-muted"
                  }`}
                >
                  #{cardIdx + 1}
                </span>
                <div className="shrink-0">
                  <CardSvg
                    cardIndex={cardIdx}
                    symbolIndices={symIndices}
                    symbols={symbols}
                    settings={settings}
                    overrides={overrides}
                    sizePx={66}
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-fg">
                    {t("cardLabel")} {cardIdx + 1}
                  </div>
                  <div className="mt-0.5 truncate text-[11px] text-fg-muted">
                    {symIndices
                      .map((si) => symbols[si]?.caption || symbols[si]?.filename || `#${si + 1}`)
                      .join(", ")}
                  </div>
                </div>
              </button>
            );
          })
        )}
      </div>
    </aside>
  );
}
