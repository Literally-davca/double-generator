import type {
  DobbleSettings,
  Language,
  SlotOverride,
  SymbolItem,
} from "../types/dobble";
import { DEFAULT_BORDER_PALETTE } from "../store/useDobbleStore";
import { translate } from "../lib/i18n";
import { ICONS, MdiIcon } from "./icons";

export interface RightInspectorProps {
  lang: Language;
  selectedSymbol: SymbolItem | null;
  selectedSymbolIndex: number;
  selectedCardIndex: number;
  selectedSlot: number | null;
  settings: DobbleSettings;
  overrides: Record<string, SlotOverride>;
  onUpdateSymbolCaption: (symbolId: string, caption: string) => void;
  onCropSymbol: (symbolId: string) => void;
  onReplaceImage: (symbolId: string) => void;
  onUpdateSlotOverride: (
    cardIndex: number,
    slotIndex: number,
    override: SlotOverride,
    recordHistory?: boolean,
  ) => void;
  onResetCardOverrides: () => void;
  onUpdateSettings: (patch: Partial<DobbleSettings>, recordHistory?: boolean) => void;
  onUpdateCaption: (patch: Partial<DobbleSettings["caption"]>, recordHistory?: boolean) => void;
  onUpdateBackside: (patch: Partial<DobbleSettings["backside"]>, recordHistory?: boolean) => void;
  onUploadBacksideImage: () => void;
  onRemoveBacksideImage: () => void;
}

function Section({
  title,
  right,
  children,
}: {
  title: string;
  right?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="border-b border-line-subtle px-4 py-3.5">
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <h3 className="text-[11px] font-bold uppercase tracking-wider text-fg-muted">
          {title}
        </h3>
        {right}
      </div>
      <div className="space-y-2.5">{children}</div>
    </div>
  );
}

function SliderRow({
  label,
  valueLabel,
  min,
  max,
  step = 1,
  value,
  onChange,
}: {
  label: string;
  valueLabel: string;
  min: number;
  max: number;
  step?: number;
  value: number;
  onChange: (val: number) => void;
}) {
  return (
    <label className="block space-y-1">
      <div className="flex items-center justify-between text-xs font-medium text-fg-body">
        <span>{label}</span>
        <span className="font-semibold text-primary tabular-nums">{valueLabel}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-1.5 w-full cursor-pointer"
      />
    </label>
  );
}

export function RightInspector({
  lang,
  selectedSymbol,
  selectedSymbolIndex,
  selectedCardIndex,
  selectedSlot,
  settings,
  overrides,
  onUpdateSymbolCaption,
  onCropSymbol,
  onReplaceImage,
  onUpdateSlotOverride,
  onResetCardOverrides,
  onUpdateSettings,
  onUpdateCaption,
  onUpdateBackside,
  onUploadBacksideImage,
  onRemoveBacksideImage,
}: RightInspectorProps) {
  const t = (key: Parameters<typeof translate>[1]) => translate(lang, key);
  const ovKey = selectedSlot !== null ? `${selectedCardIndex}-${selectedSlot}` : null;
  const ov = ovKey ? overrides[ovKey] || { dx: 0, dy: 0, scaleMult: 1, rotOffset: 0 } : null;

  const toggleBorderColor = (hex: string) => {
    const exists = settings.borderColors.includes(hex);
    if (exists && settings.borderColors.length > 1) {
      onUpdateSettings({ borderColors: settings.borderColors.filter((c) => c !== hex) });
    } else if (!exists) {
      onUpdateSettings({ borderColors: [...settings.borderColors, hex] });
    }
  };

  return (
    <aside className="ep-no-print flex w-[304px] shrink-0 flex-col overflow-y-auto border-l border-line bg-surface">
      {/* 1. Selected Symbol & Per-Card Manual Override */}
      <Section
        title={
          selectedSymbol
            ? `${lang === "cs" ? "Vybraný symbol" : "Selected symbol"} (#${selectedSymbolIndex + 1})`
            : lang === "cs"
              ? "Vybraný symbol"
              : "Selected symbol"
        }
        right={
          selectedSymbol?.kind === "image" ? (
            <button
              type="button"
              onClick={() => onCropSymbol(selectedSymbol.id)}
              className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface-subtle px-2 py-0.5 text-[11px] font-medium text-fg-body hover:border-line-strong hover:text-primary"
            >
              <MdiIcon path={ICONS.crop} size={13} />
              <span>{t("cropImage")}</span>
            </button>
          ) : null
        }
      >
        {selectedSymbol ? (
          <div className="space-y-2.5">
            <div className="flex items-center gap-2.5">
              <div
                className={`flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden border border-line bg-surface-subtle ${
                  selectedSymbol.kind === "image" && selectedSymbol.crop.shape === "circle"
                    ? "rounded-full"
                    : "rounded-xl"
                }`}
              >
                {selectedSymbol.kind === "image" &&
                (selectedSymbol.croppedDataUrl || selectedSymbol.imageDataUrl) ? (
                  <img
                    src={selectedSymbol.croppedDataUrl || selectedSymbol.imageDataUrl}
                    alt=""
                    className="h-full w-full object-contain"
                  />
                ) : (
                  <span className="text-xs font-bold text-fg">{selectedSymbol.caption || "Aa"}</span>
                )}
              </div>
              <div className="min-w-0 flex-1 space-y-1.5">
                <input
                  value={selectedSymbol.caption}
                  placeholder={t("captionPlaceholder")}
                  onChange={(e) => onUpdateSymbolCaption(selectedSymbol.id, e.target.value)}
                  className="w-full rounded-lg border border-line bg-surface px-2.5 py-1 text-xs font-medium text-fg outline-none focus:border-primary"
                />
                <button
                  type="button"
                  onClick={() => onReplaceImage(selectedSymbol.id)}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-line bg-surface-subtle py-1 text-[11.5px] font-medium text-fg-body transition-colors hover:border-primary hover:bg-accent-tint hover:text-primary"
                >
                  <MdiIcon path={ICONS.imageReplace} size={14} />
                  <span>{t("replaceImage")}</span>
                </button>
              </div>
            </div>

            {selectedSlot !== null && ov ? (
              <div className="space-y-2.5 rounded-xl border border-accent-selected bg-accent-tint p-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-primary">
                    {lang === "cs"
                      ? `Ruční úprava na kartě #${selectedCardIndex + 1}`
                      : `Manual tweak on card #${selectedCardIndex + 1}`}
                  </span>
                  <button
                    type="button"
                    onClick={onResetCardOverrides}
                    className="text-[11px] font-semibold text-fg-muted hover:text-primary"
                  >
                    {t("resetCard")}
                  </button>
                </div>
                <SliderRow
                  label={lang === "cs" ? "Měřítko symbolu" : "Symbol scale"}
                  valueLabel={`${Math.round(ov.scaleMult * 100)} %`}
                  min={55}
                  max={165}
                  value={Math.round(ov.scaleMult * 100)}
                  onChange={(v) =>
                    onUpdateSlotOverride(selectedCardIndex, selectedSlot, {
                      ...ov,
                      scaleMult: v / 100,
                    })
                  }
                />
                <SliderRow
                  label={lang === "cs" ? "Jemné otočení" : "Fine rotation"}
                  valueLabel={`${ov.rotOffset}°`}
                  min={-180}
                  max={180}
                  value={ov.rotOffset}
                  onChange={(v) =>
                    onUpdateSlotOverride(selectedCardIndex, selectedSlot, {
                      ...ov,
                      rotOffset: v,
                    })
                  }
                />
              </div>
            ) : (
              <p className="text-[11px] text-fg-muted">
                {lang === "cs"
                  ? "Klikni na symbol na kartě pro přetažení, změnu velikosti a otočení."
                  : "Click a symbol on the card to drag, resize, or rotate it."}
              </p>
            )}
          </div>
        ) : (
          <p className="text-xs text-fg-muted">
            {lang === "cs" ? "Vyber symbol v levém panelu." : "Select a symbol on the left."}
          </p>
        )}
      </Section>

      {/* 2. Captions & Caption Offset */}
      <Section
        title={t("captionsGroup")}
        right={
          <input
            type="checkbox"
            checked={settings.caption.enabled}
            onChange={(e) => onUpdateCaption({ enabled: e.target.checked })}
            className="h-4 w-4 accent-primary"
            aria-label={t("captionsToggle")}
          />
        }
      >
        <SliderRow
          label={t("captionGap")}
          valueLabel={`${settings.caption.gap} u`}
          min={0}
          max={40}
          value={settings.caption.gap}
          onChange={(v) => onUpdateCaption({ gap: v }, false)}
        />
        <SliderRow
          label={t("captionFontSize")}
          valueLabel={`${settings.caption.fontSize} px`}
          min={18}
          max={46}
          value={settings.caption.fontSize}
          onChange={(v) => onUpdateCaption({ fontSize: v }, false)}
        />
        <div className="flex items-center justify-between gap-2">
          <label className="flex items-center gap-1.5 text-xs font-medium text-fg-body">
            <span>{lang === "cs" ? "Barva" : "Color"}</span>
            <input
              type="color"
              value={settings.caption.color}
              onChange={(e) => onUpdateCaption({ color: e.target.value }, false)}
              className="h-6 w-7 cursor-pointer rounded border border-line bg-surface"
            />
          </label>
          <label className="flex items-center gap-1.5 text-xs font-medium text-fg-body">
            <input
              type="checkbox"
              checked={settings.caption.pillBackground}
              onChange={(e) => onUpdateCaption({ pillBackground: e.target.checked })}
              className="accent-primary"
            />
            <span>{lang === "cs" ? "Bílý štítek" : "White pill"}</span>
          </label>
        </div>
      </Section>

      {/* 3. Packing, Rotation & Borders */}
      <Section title={lang === "cs" ? "Rozmístění & Vzhled" : "Packing & Style"}>
        {settings.rotationMode === "limited" && (
          <SliderRow
            label={lang === "cs" ? "Rozsah otočení (±)" : "Max angle (±)"}
            valueLabel={`±${settings.rotationMaxDeg}°`}
            min={5}
            max={180}
            value={settings.rotationMaxDeg}
            onChange={(v) => onUpdateSettings({ rotationMaxDeg: v }, false)}
          />
        )}
        <SliderRow
          label={t("sizeVariation")}
          valueLabel={`${settings.sizeVariation} %`}
          min={0}
          max={100}
          value={settings.sizeVariation}
          onChange={(v) => onUpdateSettings({ sizeVariation: v }, false)}
        />
        <SliderRow
          label={t("symbolGap")}
          valueLabel={`${settings.symbolGap}`}
          min={4}
          max={36}
          value={settings.symbolGap}
          onChange={(v) => onUpdateSettings({ symbolGap: v }, false)}
        />
        <SliderRow
          label={t("edgePadding")}
          valueLabel={`${settings.edgePadding}`}
          min={12}
          max={60}
          value={settings.edgePadding}
          onChange={(v) => onUpdateSettings({ edgePadding: v }, false)}
        />

        <div className="space-y-1.5 pt-1">
          <div className="flex items-center justify-between text-xs font-medium text-fg-body">
            <span>{t("borderColor")}</span>
            <label className="flex items-center gap-1 text-[11px] text-fg-muted">
              <span>{t("cardBackground")}</span>
              <input
                type="color"
                value={settings.cardBgColor}
                onChange={(e) => onUpdateSettings({ cardBgColor: e.target.value }, false)}
                className="h-5 w-6 cursor-pointer rounded border border-line"
              />
            </label>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {DEFAULT_BORDER_PALETTE.map((hex) => {
              const active = settings.borderColors.includes(hex);
              return (
                <button
                  key={hex}
                  type="button"
                  onClick={() => toggleBorderColor(hex)}
                  style={{ backgroundColor: hex }}
                  title={hex}
                  className={`h-5 w-5 rounded-full border-2 transition-transform hover:scale-110 ${
                    active ? "scale-110 border-fg ring-2 ring-primary/30" : "border-white shadow-xs"
                  }`}
                />
              );
            })}
          </div>
        </div>
      </Section>

      {/* 4. Backside Sizing (Motif Scale + Bleed mm) & Duplex Calibration */}
      <Section
        title={t("backSide")}
        right={
          <input
            type="checkbox"
            checked={settings.backside.enabled}
            onChange={(e) => onUpdateBackside({ enabled: e.target.checked })}
            className="h-4 w-4 accent-primary"
            aria-label={t("backSide")}
          />
        }
      >
        <SliderRow
          label={t("motifScale")}
          valueLabel={`${settings.backside.motifScale} %`}
          min={15}
          max={120}
          value={settings.backside.motifScale}
          onChange={(v) => onUpdateBackside({ motifScale: v }, false)}
        />
        <SliderRow
          label={t("bleedMm")}
          valueLabel={`${settings.backside.bleedMm >= 0 ? "+" : ""}${settings.backside.bleedMm} mm`}
          min={-5}
          max={10}
          step={0.5}
          value={settings.backside.bleedMm}
          onChange={(v) => onUpdateBackside({ bleedMm: v }, false)}
        />

        <div className="inline-flex w-full rounded-lg bg-surface-muted p-0.5">
          {(
            [
              ["text", "Text"],
              ["image", lang === "cs" ? "Obrázek" : "Image"],
              ["both", lang === "cs" ? "Obojí" : "Both"],
            ] as const
          ).map(([m, lbl]) => (
            <button
              key={m}
              type="button"
              onClick={() => onUpdateBackside({ mode: m })}
              className={`flex-1 rounded-md py-1 text-[11px] font-semibold ${
                settings.backside.mode === m
                  ? "bg-surface text-primary shadow-2xs"
                  : "text-fg-secondary"
              }`}
            >
              {lbl}
            </button>
          ))}
        </div>

        {(settings.backside.mode === "text" || settings.backside.mode === "both") && (
          <div className="flex items-center gap-2">
            <input
              value={settings.backside.text}
              onChange={(e) => onUpdateBackside({ text: e.target.value }, false)}
              placeholder={t("backText")}
              className="flex-1 rounded-lg border border-line bg-surface px-2.5 py-1 text-xs font-medium text-fg outline-none focus:border-primary"
            />
            <input
              type="color"
              value={settings.backside.textColor}
              onChange={(e) => onUpdateBackside({ textColor: e.target.value }, false)}
              className="h-7 w-7 cursor-pointer rounded border border-line"
              title="Text color"
            />
          </div>
        )}

        {(settings.backside.mode === "image" || settings.backside.mode === "both") && (
          <div className="space-y-1.5">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onUploadBacksideImage}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-line bg-surface-subtle py-1.5 text-xs font-medium text-fg-body hover:border-primary hover:bg-accent-tint hover:text-primary"
              >
                <MdiIcon path={ICONS.imageAdd} size={15} />
                <span>
                  {settings.backside.imageDataUrl
                    ? t("replaceImage")
                    : lang === "cs"
                      ? "Nahrát obrázek"
                      : "Upload image"}
                </span>
              </button>
              {settings.backside.imageDataUrl && (
                <button
                  type="button"
                  onClick={onRemoveBacksideImage}
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-line text-fg-muted hover:bg-danger-tint hover:text-danger"
                  title="Remove backside image"
                >
                  <MdiIcon path={ICONS.delete} size={15} />
                </button>
              )}
            </div>
            {settings.backside.mode === "image" && (
              <div className="inline-flex w-full rounded-lg bg-surface-muted p-0.5">
                <button
                  type="button"
                  onClick={() => onUpdateBackside({ imageFit: "contain" })}
                  className={`flex-1 rounded-md py-1 text-[11px] font-medium ${
                    settings.backside.imageFit === "contain"
                      ? "bg-surface text-primary shadow-2xs"
                      : "text-fg-secondary"
                  }`}
                >
                  Contain
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateBackside({ imageFit: "cover" })}
                  className={`flex-1 rounded-md py-1 text-[11px] font-medium ${
                    settings.backside.imageFit === "cover"
                      ? "bg-surface text-primary shadow-2xs"
                      : "text-fg-secondary"
                  }`}
                >
                  Cover (celá karta)
                </button>
              </div>
            )}
          </div>
        )}

        {/* Back background color swatches */}
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-fg-body">{t("backBackground")}</span>
          <div className="flex items-center gap-1">
            {["#eaf1fb", "#f0fdf4", "#fef3c7", "#fce7f3", "#f3e8ff", "#ffffff"].map((bg) => (
              <button
                key={bg}
                type="button"
                onClick={() => onUpdateBackside({ bgColor: bg })}
                style={{ backgroundColor: bg }}
                className={`h-5 w-5 rounded-full border ${
                  settings.backside.bgColor === bg
                    ? "border-primary ring-2 ring-primary/25"
                    : "border-line-strong"
                }`}
              />
            ))}
            <input
              type="color"
              value={settings.backside.bgColor}
              onChange={(e) => onUpdateBackside({ bgColor: e.target.value }, false)}
              className="h-5 w-5 cursor-pointer rounded border border-line"
            />
          </div>
        </div>

        {/* Printer Duplex Calibration X / Y mm */}
        <div className="grid grid-cols-2 gap-2 pt-1">
          <label className="space-y-1">
            <span className="text-[11px] font-medium text-fg-muted">
              {lang === "cs" ? "Posun X (mm)" : "Offset X (mm)"}
            </span>
            <input
              type="number"
              step={0.5}
              min={-15}
              max={15}
              value={settings.backside.offsetXMm}
              onChange={(e) => onUpdateBackside({ offsetXMm: Number(e.target.value) || 0 }, false)}
              className="w-full rounded-lg border border-line bg-surface px-2 py-1 text-xs font-semibold tabular-nums"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[11px] font-medium text-fg-muted">
              {lang === "cs" ? "Posun Y (mm)" : "Offset Y (mm)"}
            </span>
            <input
              type="number"
              step={0.5}
              min={-15}
              max={15}
              value={settings.backside.offsetYMm}
              onChange={(e) => onUpdateBackside({ offsetYMm: Number(e.target.value) || 0 }, false)}
              className="w-full rounded-lg border border-line bg-surface px-2 py-1 text-xs font-semibold tabular-nums"
            />
          </label>
        </div>
      </Section>
    </aside>
  );
}
