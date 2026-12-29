import { useEffect, useState } from "react";
import type { CropConfig, CropShape, Language, SymbolItem } from "../types/dobble";
import { ICONS, MdiIcon } from "./icons";

export interface SymbolLightboxProps {
  lang: Language;
  symbols: SymbolItem[];
  activeIndex: number | null;
  requiredSymbols: number;
  onClose: () => void;
  onNavigate: (nextIndex: number) => void;
  onUpdateCaption: (symbolId: string, caption: string) => void;
  onQuickCropChange: (symbolId: string, nextCrop: CropConfig) => Promise<void>;
  onOpenDetailedCrop: (symbolId: string) => void;
  onReplaceImage: (symbolId: string) => void;
}

export function SymbolLightbox({
  lang,
  symbols,
  activeIndex,
  requiredSymbols,
  onClose,
  onNavigate,
  onUpdateCaption,
  onQuickCropChange,
  onOpenDetailedCrop,
  onReplaceImage,
}: SymbolLightboxProps) {
  const cs = lang === "cs";
  const [busy, setBusy] = useState(false);

  const isOpen = activeIndex !== null && activeIndex >= 0 && activeIndex < symbols.length;
  const symbol = isOpen ? symbols[activeIndex] : null;

  useEffect(() => {
    if (!isOpen || activeIndex === null) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (tag !== "INPUT" && tag !== "TEXTAREA") {
        if (e.key === "ArrowLeft") {
          e.preventDefault();
          onNavigate((activeIndex - 1 + symbols.length) % symbols.length);
        } else if (e.key === "ArrowRight") {
          e.preventDefault();
          onNavigate((activeIndex + 1) % symbols.length);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen, activeIndex, symbols.length, onClose, onNavigate]);

  if (!isOpen || !symbol || activeIndex === null) return null;

  const isOverLimit = activeIndex >= requiredSymbols;
  const imgSrc = symbol.croppedDataUrl || symbol.imageDataUrl;

  const applyQuickShape = async (shape: CropShape) => {
    if (symbol.kind !== "image" || busy) return;
    setBusy(true);
    try {
      await onQuickCropChange(symbol.id, { ...symbol.crop, shape });
    } finally {
      setBusy(false);
    }
  };

  const applyQuickRotate = async (deltaDeg: number) => {
    if (symbol.kind !== "image" || busy) return;
    setBusy(true);
    try {
      let nextRot = symbol.crop.rotation + deltaDeg;
      if (nextRot > 180) nextRot -= 360;
      if (nextRot < -180) nextRot += 360;
      await onQuickCropChange(symbol.id, { ...symbol.crop, rotation: nextRot });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="ep-no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={cs ? "Zvětšený náhled symbolu" : "Symbol preview"}
        className="w-full max-w-[560px] overflow-hidden rounded-3xl border border-line bg-surface shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top bar */}
        <div className="flex items-center justify-between border-b border-line-subtle px-5 py-3.5">
          <div className="flex items-center gap-2">
            <span className="rounded-full bg-accent-surface px-2.5 py-0.5 text-xs font-bold text-primary tabular-nums">
              #{activeIndex + 1} / {symbols.length}
            </span>
            <span className="text-sm font-semibold text-fg truncate max-w-[260px]">
              {symbol.caption || symbol.filename || (cs ? "Symbol" : "Symbol")}
            </span>
            {isOverLimit && (
              <span className="rounded-full bg-warning-tint px-2 py-0.5 text-[11px] font-semibold text-warning">
                {cs ? "Nad limit" : "Over limit"}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={cs ? "Zavřít" : "Close"}
            className="flex h-8 w-8 items-center justify-center rounded-full text-fg-muted hover:bg-surface-muted hover:text-fg"
          >
            <MdiIcon path={ICONS.close} size={18} />
          </button>
        </div>

        {/* Large Preview Stage with Prev/Next arrows */}
        <div className="relative flex items-center justify-center bg-canvas px-12 py-6">
          {symbols.length > 1 && (
            <button
              type="button"
              onClick={() => onNavigate((activeIndex - 1 + symbols.length) % symbols.length)}
              aria-label={cs ? "Předchozí symbol" : "Previous symbol"}
              className="absolute left-3 flex h-10 w-10 items-center justify-center rounded-full border border-line bg-surface text-fg-secondary shadow-sm transition-colors hover:border-primary hover:text-primary"
            >
              <MdiIcon path={ICONS.chevronLeft} size={22} />
            </button>
          )}

          <div
            className={`crop-checkerboard flex h-[300px] w-[300px] items-center justify-center overflow-hidden border border-line bg-surface shadow-sm ${
              symbol.kind === "image" && symbol.crop.shape === "circle"
                ? "rounded-full"
                : "rounded-2xl"
            }`}
          >
            {symbol.kind === "image" && imgSrc ? (
              <img
                src={imgSrc}
                alt={symbol.caption || symbol.filename || ""}
                className="max-h-full max-w-full object-contain"
              />
            ) : (
              <span className="px-6 text-center text-3xl font-bold text-fg">
                {symbol.caption || `#${activeIndex + 1}`}
              </span>
            )}
          </div>

          {symbols.length > 1 && (
            <button
              type="button"
              onClick={() => onNavigate((activeIndex + 1) % symbols.length)}
              aria-label={cs ? "Další symbol" : "Next symbol"}
              className="absolute right-3 flex h-10 w-10 items-center justify-center rounded-full border border-line bg-surface text-fg-secondary shadow-sm transition-colors hover:border-primary hover:text-primary"
            >
              <MdiIcon path={ICONS.chevronRight} size={22} />
            </button>
          )}
        </div>

        {/* Inline Caption & Quick Crop Controls */}
        <div className="space-y-3.5 px-5 py-4">
          <label className="block space-y-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-fg-muted">
              {symbol.kind === "image"
                ? cs
                  ? "Popisek pod obrázkem"
                  : "Caption below image"
                : cs
                  ? "Text symbolu"
                  : "Symbol text"}
            </span>
            <input
              value={symbol.caption}
              onChange={(e) => onUpdateCaption(symbol.id, e.target.value)}
              placeholder={cs ? "Zadej popisek..." : "Enter caption..."}
              className="w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm font-medium text-fg outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
            />
          </label>

          {symbol.kind === "image" && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line-subtle bg-surface-subtle p-2.5">
              {/* Quick Crop Shapes */}
              <div className="flex items-center gap-1.5">
                <span className="px-1 text-xs font-semibold text-fg-secondary">
                  {cs ? "Rychlý výřez:" : "Quick crop:"}
                </span>
                <div className="inline-flex rounded-xl bg-surface-muted p-0.5">
                  {(
                    [
                      ["free", cs ? "Volný" : "Free", ICONS.cropFree],
                      ["square", "1:1", ICONS.cropSquare],
                      ["circle", cs ? "Kruh" : "Circle", ICONS.circle],
                    ] as const
                  ).map(([sh, lbl, icon]) => (
                    <button
                      key={sh}
                      type="button"
                      disabled={busy}
                      onClick={() => void applyQuickShape(sh)}
                      className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                        symbol.crop.shape === sh
                          ? "bg-surface text-primary shadow-2xs"
                          : "text-fg-secondary hover:text-fg"
                      }`}
                    >
                      <MdiIcon path={icon} size={14} />
                      <span>{lbl}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Quick ±90° Rotate */}
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void applyQuickRotate(-90)}
                  title={cs ? "Otočit o -90°" : "Rotate -90°"}
                  className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1 text-xs font-medium text-fg-body hover:border-line-strong hover:text-primary"
                >
                  <MdiIcon path={ICONS.rotateLeft} size={15} />
                  <span>-90°</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void applyQuickRotate(90)}
                  title={cs ? "Otočit o +90°" : "Rotate +90°"}
                  className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1 text-xs font-medium text-fg-body hover:border-line-strong hover:text-primary"
                >
                  <MdiIcon path={ICONS.rotate} size={15} />
                  <span>+90°</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line-subtle bg-surface-subtle px-5 py-3.5">
          <button
            type="button"
            onClick={() => onReplaceImage(symbol.id)}
            className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3.5 py-1.5 text-xs font-semibold text-fg-body hover:border-line-strong hover:bg-canvas-hover"
          >
            <MdiIcon path={ICONS.imageReplace} size={15} />
            <span>{cs ? "Nahradit obrázek" : "Replace image"}</span>
          </button>

          <div className="flex items-center gap-2">
            {symbol.kind === "image" && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenDetailedCrop(symbol.id);
                }}
                className="inline-flex items-center gap-1.5 rounded-full bg-accent-surface px-4 py-1.5 text-xs font-semibold text-primary hover:bg-accent-selected"
              >
                <MdiIcon path={ICONS.crop} size={15} />
                <span>{cs ? "Detailní ořez…" : "Detailed crop…"}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-full bg-primary px-4 py-1.5 text-xs font-semibold text-on-fill shadow-xs hover:bg-primary-hover"
            >
              {cs ? "Hotovo" : "Done"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
