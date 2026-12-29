export type SymbolsPerCard = 3 | 4 | 5 | 6 | 8 | 9 | 10;

export type CropShape = "circle" | "square" | "free";

export type CardShape = "circle" | "rounded" | "square";

export type LayoutMode = "organic" | "ring";

export type RotationMode = "full" | "limited" | "step45" | "step90" | "none";

export type BackMode = "image" | "text" | "both";

export type BackPattern = "none" | "dots" | "grid" | "rings";

export type PaperSize = "A4" | "A3" | "Letter";

export type DuplexEdge = "long" | "short";

export type DuplexExportMode = "interleaved" | "front-then-back" | "front-only";

export type SizingMode = "per-page" | "exact-mm";

export type ViewMode = "detail" | "sheets" | "grid" | "play";

export type DetailSide = "both" | "front" | "back";

export type RibbonMode = "ribbon" | "compact" | "tabs-only" | "hidden";

export type Language = "cs" | "en";

export interface CropConfig {
  shape: CropShape;
  zoom: number;       // 1..3
  offsetX: number;    // -0.5..0.5 (normalized pan)
  offsetY: number;    // -0.5..0.5
  rotation: number;   // -180..180 deg
  aspectRatio: number; // for "free", e.g., 1.33 or natural image aspect
}

export interface SymbolItem {
  id: string;
  kind: "image" | "text";
  /** Data URL of original uploaded image (for non-destructive re-cropping) */
  imageDataUrl?: string;
  /** Baked cropped Data URL (cached for fast canvas/PDF rendering) */
  croppedDataUrl?: string;
  /** Original filename without extension */
  filename?: string;
  /** Text value for kind === "text", or caption text for kind === "image" */
  caption: string;
  /** Optional custom text color for pure text symbols */
  textColor?: string;
  crop: CropConfig;
}

export interface SlotOverride {
  /** Offset in normalized 1000x1000 card coordinates */
  dx: number;
  dy: number;
  /** Multiplier on top of automatic scale */
  scaleMult: number;
  /** Additional rotation offset in degrees */
  rotOffset: number;
}

export type BackTextPosition = "below" | "above" | "center";

export interface BacksideSettings {
  enabled: boolean;
  mode: BackMode;
  imageDataUrl: string | null;
  croppedImageDataUrl: string | null;
  imageCrop: CropConfig;
  imageFit: "contain" | "cover";
  /** Fine X/Y shift of backside image inside the card (-60..60 % of front radius) */
  imageOffsetX: number;
  imageOffsetY: number;
  /** Image rotation in degrees (-180..180) */
  imageRotation: number;
  /** Corner rounding of the backside image (0 = sharp 1:1 square, 100 = circle) */
  imageRadius: number;
  /** Image opacity (10..100 %) */
  imageOpacity: number;
  imageFlipH: boolean;
  imageFlipV: boolean;
  imageFrameEnabled: boolean;
  imageFrameColor: string;
  imageFrameWidth: number;
  text: string;
  textColor: string;
  textPosition: BackTextPosition;
  textPill: boolean;
  fontFamily: string;
  bgColor: string;
  pattern: BackPattern;
  patternColor: string;
  /** Size of the motif inside the card (10..150 %) */
  motifScale: number;
  /** Physical size delta / bleed of the entire back card in mm (-5..+10 mm) */
  bleedMm: number;
  showBorder: boolean;
  borderColor: string;
  borderWidthMm: number;
  showCutline: boolean;
  duplexEdge: DuplexEdge;
  /** Printer calibration shift in mm */
  offsetXMm: number;
  offsetYMm: number;
}

export interface CaptionSettings {
  enabled: boolean;
  fontFamily: string;
  /** Relative font size in normalized 1000x1000 card units (18..48) */
  fontSize: number;
  /** Gap between image bottom and caption top in normalized card units (0..40) */
  gap: number;
  color: string;
  pillBackground: boolean;
  pillColor: string;
  bold: boolean;
}

export interface PrintSettings {
  paperSize: PaperSize;
  sizingMode: SizingMode;
  cardsPerPage: 1 | 2 | 3 | 4 | 6 | 8 | 9 | 12;
  exactCardMm: number; // e.g., 85 mm (classic Dobble)
  pageMarginMm: number;
  cardGapMm: number;
  showCropMarks: boolean;
  duplexExportMode: DuplexExportMode;
  dpi: 150 | 300;
}

export interface DobbleSettings {
  symbolsPerCard: SymbolsPerCard;
  seed: number;
  cardShape: CardShape;
  cardBgColor: string;
  layoutMode: LayoutMode;
  rotationMode: RotationMode;
  rotationMaxDeg: number; // used for "limited" mode, e.g., 45
  sizeVariation: number;  // 0..100
  symbolGap: number;      // 0..35 normalized units
  edgePadding: number;    // 10..60 normalized units
  borderEnabled: boolean;
  borderWidthMm: number;  // 0.5..4
  borderColors: string[]; // cycles across cards
  favoriteBorderColors: string[];
  textSymbolColorMode: "single" | "colorful";
  textSymbolColor: string;
  textSymbolFont: string;
  caption: CaptionSettings;
  backside: BacksideSettings;
  print: PrintSettings;
}

export interface DobbleProject {
  version: 1;
  title: string;
  updatedAt: number;
  symbols: SymbolItem[];
  settings: DobbleSettings;
  /** Keys are `${cardIndex}-${slotIndex}` */
  overrides: Record<string, SlotOverride>;
}

export interface PresetExportFile {
  type: "double-generator-preset";
  version: 1;
  exportedAt: string;
  settings: DobbleSettings;
}

export interface PlacedSymbol {
  slotIndex: number;
  symbolIndex: number;
  /** Center X in 0..1000 card coordinates */
  x: number;
  /** Center Y in 0..1000 card coordinates */
  y: number;
  /** Image box width in 0..1000 coordinates */
  imgW: number;
  /** Image box height in 0..1000 coordinates */
  imgH: number;
  /** Overall scale factor */
  scale: number;
  /** Rotation in degrees */
  rotation: number;
  /** Caption metrics (local coordinates below image center) */
  hasCaption: boolean;
  captionText: string;
  captionFontSize: number;
  captionGap: number;
  captionW: number;
  captionH: number;
  /** Whether manual override is applied */
  isOverridden: boolean;
}
