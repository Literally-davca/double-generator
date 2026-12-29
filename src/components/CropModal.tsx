import { useEffect, useRef, useState } from "react";
import type { CropConfig, CropShape, Language, SymbolItem } from "../types/dobble";
import { translate } from "../lib/i18n";
import { ICONS, MdiIcon } from "./icons";

export interface CropModalProps {
  lang: Language;
  symbol: SymbolItem | null;
  onClose: () => void;
  onSave: (symbolId: string, crop: CropConfig) => Promise<void>;
  onApplyShapeToAll?: (shape: CropShape) => Promise<void>;
  onReplaceImage: (symbolId: string) => void;
}

export function CropModal({
  lang,
  symbol,
  onClose,
  onSave,
  onApplyShapeToAll,
  onReplaceImage,
}: CropModalProps) {
  const t = (key: Parameters<typeof translate>[1]) => translate(lang, key);
  const [draft, setDraft] = useState<CropConfig | null>(null);
  const [saving, setSaving] = useState(false);
  const dragRef = useRef<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  useEffect(() => {
    if (symbol) {
      setDraft({ ...symbol.crop });
    } else {
      setDraft(null);
    }
  }, [symbol]);

  if (!symbol || !draft || !symbol.imageDataUrl) return null;

  const stageSize = 270;
  const maskW =
    draft.shape === "free"
      ? draft.aspectRatio >= 1
        ? 220
        : Math.round(220 * Math.max(0.55, draft.aspectRatio))
      : 210;
  const maskH =
    draft.shape === "free"
      ? draft.aspectRatio >= 1
        ? Math.round(220 / Math.min(1.8, draft.aspectRatio))
        : 220
      : 210;

  const startPan = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: draft.offsetX,
      origY: draft.offsetY,
    };

    const onMove = (ev: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      const dx = (ev.clientX - d.startX) / maskW;
      const dy = (ev.clientY - d.startY) / maskH;
      setDraft((cur) =>
        cur
          ? {
              ...cur,
              offsetX: Math.max(-0.6, Math.min(0.6, d.origX + dx)),
              offsetY: Math.max(-0.6, Math.min(0.6, d.origY + dy)),
            }
          : cur,
      );
    };

    const onUp = () => {
      dragRef.current = null;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSave(symbol.id, draft);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleApplyAll = async () => {
    if (!onApplyShapeToAll) return;
    setSaving(true);
    try {
      await onSave(symbol.id, draft);
      await onApplyShapeToAll(draft.shape);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t("cropTitle")}
        className="w-full max-w-[540px] overflow-hidden rounded-3xl border border-line bg-surface shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-line-subtle px-5 py-4">
          <div>
            <h2 className="text-base font-semibold text-fg">{t("cropTitle")}</h2>
            <p className="text-xs text-fg-muted">
              {symbol.caption || symbol.filename || ""}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-full text-fg-muted hover:bg-surface-muted hover:text-fg"
          >
            <MdiIcon path={ICONS.close} size={18} />
          </button>
        </div>

        <div className="space-y-4 px-5 py-4">
          {/* Interactive Pan/Zoom/Rotate Stage */}
          <div
            onPointerDown={startPan}
            className="crop-checkerboard relative mx-auto flex cursor-grab items-center justify-center overflow-hidden rounded-2xl border border-line active:cursor-grabbing"
            style={{ width: stageSize, height: stageSize }}
          >
            <img
              src={symbol.imageDataUrl}
              alt=""
              draggable={false}
              className="pointer-events-none max-h-none max-w-none select-none"
              style={{
                width: draft.shape === "free" ? maskW : Math.max(maskW, maskH),
                height: draft.shape === "free" ? maskH : Math.max(maskW, maskH),
                objectFit: draft.shape === "free" ? "contain" : "cover",
                transform: `translate(${draft.offsetX * maskW}px, ${draft.offsetY * maskH}px) scale(${draft.zoom}) rotate(${draft.rotation}deg)`,
              }}
            />

            {/* Crop Frame Mask */}
            <div
              className={`pointer-events-none absolute border-2 border-primary shadow-[0_0_0_999px_rgba(15,23,42,0.28)] transition-all ${
                draft.shape === "circle" ? "rounded-full" : "rounded-md"
              }`}
              style={{ width: maskW, height: maskH }}
            />
          </div>

          {/* Crop Shape Switcher */}
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-fg-body">{t("cropShape")}</span>
            <div className="inline-flex rounded-xl bg-surface-muted p-0.5">
              {(
                [
                  ["circle", t("cropCircle"), ICONS.circle],
                  ["square", t("cropSquare"), ICONS.cropSquare],
                  ["free", t("cropFree"), ICONS.cropFree],
                ] as const
              ).map(([sh, lbl, icon]) => (
                <button
                  key={sh}
                  type="button"
                  onClick={() => setDraft({ ...draft, shape: sh })}
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium ${
                    draft.shape === sh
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

          {draft.shape === "free" && (
            <label className="block space-y-1">
              <div className="flex justify-between text-xs font-medium text-fg-body">
                <span>{lang === "cs" ? "Poměr stran" : "Aspect ratio"}</span>
                <span className="font-semibold text-primary tabular-nums">
                  {draft.aspectRatio.toFixed(2)}
                </span>
              </div>
              <input
                type="range"
                min={0.6}
                max={1.75}
                step={0.05}
                value={draft.aspectRatio}
                onChange={(e) => setDraft({ ...draft, aspectRatio: Number(e.target.value) })}
                className="w-full"
              />
            </label>
          )}

          {/* Zoom Slider */}
          <label className="block space-y-1">
            <div className="flex justify-between text-xs font-medium text-fg-body">
              <span>{t("cropZoom")}</span>
              <span className="font-semibold text-primary tabular-nums">
                {Math.round(draft.zoom * 100)} %
              </span>
            </div>
            <input
              type="range"
              min={0.6}
              max={2.6}
              step={0.05}
              value={draft.zoom}
              onChange={(e) => setDraft({ ...draft, zoom: Number(e.target.value) })}
              className="w-full"
            />
          </label>

          {/* Rotation Slider */}
          <label className="block space-y-1">
            <div className="flex justify-between text-xs font-medium text-fg-body">
              <span>{t("cropRotate")}</span>
              <span className="font-semibold text-primary tabular-nums">{draft.rotation}°</span>
            </div>
            <input
              type="range"
              min={-180}
              max={180}
              step={1}
              value={draft.rotation}
              onChange={(e) => setDraft({ ...draft, rotation: Number(e.target.value) })}
              className="w-full"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line-subtle bg-surface-subtle px-5 py-3.5">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onReplaceImage(symbol.id)}
              className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1.5 text-xs font-medium text-fg hover:border-line-strong hover:bg-canvas-hover"
            >
              <MdiIcon path={ICONS.imageReplace} size={15} />
              <span>{t("replaceImage")}</span>
            </button>
            <button
              type="button"
              onClick={() =>
                setDraft({
                  ...draft,
                  zoom: 1,
                  offsetX: 0,
                  offsetY: 0,
                  rotation: 0,
                })
              }
              className="inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-xs font-medium text-fg-muted hover:bg-surface-muted hover:text-fg"
            >
              <MdiIcon path={ICONS.restore} size={14} />
              <span>Reset</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            {onApplyShapeToAll && (
              <button
                type="button"
                disabled={saving}
                onClick={handleApplyAll}
                className="rounded-full border border-line bg-surface px-3.5 py-1.5 text-xs font-semibold text-fg-body hover:border-line-strong hover:bg-surface-muted disabled:opacity-50"
              >
                {t("cropApplyAll")}
              </button>
            )}
            <button
              type="button"
              disabled={saving}
              onClick={handleSave}
              className="rounded-full bg-primary px-4 py-1.5 text-xs font-semibold text-on-fill shadow-xs hover:bg-primary-hover disabled:opacity-50"
            >
              {t("cropSave")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
