import {
  mdiAnchor,
  mdiApple,
  mdiBicycle,
  mdiButterfly,
  mdiCactus,
  mdiCrown,
  mdiDiamondStone,
  mdiGuitarAcoustic,
  mdiIceCream,
  mdiOwl,
  mdiPaw,
  mdiRocketLaunch,
  mdiStarFourPoints,
  mdiWeatherSunny,
  mdiWeatherNight,
  mdiFlowerTulip,
  mdiCompass,
  mdiCamera,
  mdiPalette,
  mdiMusicNote,
  mdiLeaf,
} from "@mdi/js";
import type { SymbolItem } from "../types/dobble";
import { DEFAULT_CROP } from "./cropImage";

interface SampleSpec {
  csName: string;
  enName: string;
  bg: string;
  fg: string;
  path: string;
}

const SAMPLE_SPECS: SampleSpec[] = [
  { csName: "Slunce", enName: "Sun", bg: "#fef3c7", fg: "#d97706", path: mdiWeatherSunny },
  { csName: "Raketa", enName: "Rocket", bg: "#dbeafe", fg: "#2563eb", path: mdiRocketLaunch },
  { csName: "Jablko", enName: "Apple", bg: "#fee2e2", fg: "#dc2626", path: mdiApple },
  { csName: "Kaktus", enName: "Cactus", bg: "#dcfce7", fg: "#16a34a", path: mdiCactus },
  { csName: "Kytara", enName: "Guitar", bg: "#ede9fe", fg: "#7c3aed", path: mdiGuitarAcoustic },
  { csName: "Koruna", enName: "Crown", bg: "#fef9c3", fg: "#ca8a04", path: mdiCrown },
  { csName: "Diamant", enName: "Diamond", bg: "#cffafe", fg: "#0891b2", path: mdiDiamondStone },
  { csName: "Motýl", enName: "Butterfly", bg: "#fae8ff", fg: "#a21caf", path: mdiButterfly },
  { csName: "Kotva", enName: "Anchor", bg: "#e2e8f0", fg: "#334155", path: mdiAnchor },
  { csName: "Zmrzlina", enName: "Ice Cream", bg: "#ffe4e6", fg: "#e11d48", path: mdiIceCream },
  { csName: "Sova", enName: "Owl", bg: "#f3e8ff", fg: "#6b21a8", path: mdiOwl },
  { csName: "Kolo", enName: "Bicycle", bg: "#dcfce7", fg: "#15803d", path: mdiBicycle },
  { csName: "Hvězda", enName: "Star", bg: "#ffedd5", fg: "#ea580c", path: mdiStarFourPoints },
  { csName: "Měsíc", enName: "Moon", bg: "#e0e7ff", fg: "#4338ca", path: mdiWeatherNight },
  { csName: "Tulipán", enName: "Tulip", bg: "#fce7f3", fg: "#db2777", path: mdiFlowerTulip },
  { csName: "Kompas", enName: "Compass", bg: "#e0f2fe", fg: "#0284c7", path: mdiCompass },
  { csName: "Foťák", enName: "Camera", bg: "#f1f5f9", fg: "#475569", path: mdiCamera },
  { csName: "Paleta", enName: "Palette", bg: "#fef3c7", fg: "#b45309", path: mdiPalette },
  { csName: "Nota", enName: "Note", bg: "#ede9fe", fg: "#6d28d9", path: mdiMusicNote },
  { csName: "List", enName: "Leaf", bg: "#d1fae5", fg: "#059669", path: mdiLeaf },
  { csName: "Tlapka", enName: "Paw", bg: "#ffedd5", fg: "#c2410c", path: mdiPaw },
];

function makeVectorBadgeDataUrl(spec: SampleSpec): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
    <circle cx="256" cy="256" r="240" fill="${spec.bg}" stroke="${spec.fg}" stroke-opacity="0.24" stroke-width="14"/>
    <g transform="translate(106 106) scale(12.5)">
      <path d="${spec.path}" fill="${spec.fg}"/>
    </g>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/**
 * Creates a crisp, 100% offline sample deck using Material Design SVG vector badges.
 */
export function buildSampleSymbols(count: number, lang: "cs" | "en" = "cs"): SymbolItem[] {
  const items: SymbolItem[] = [];
  for (let i = 0; i < count; i++) {
    const spec = SAMPLE_SPECS[i % SAMPLE_SPECS.length];
    const dataUrl = makeVectorBadgeDataUrl(spec);
    const name = lang === "cs" ? spec.csName : spec.enName;
    items.push({
      id: `sample-${i}-${Date.now()}`,
      kind: "image",
      imageDataUrl: dataUrl,
      croppedDataUrl: dataUrl,
      filename: name,
      caption: name,
      crop: { ...DEFAULT_CROP, shape: "circle" },
    });
  }
  return items;
}
