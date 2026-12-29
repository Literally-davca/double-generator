import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { generateDeckIndices, VARIANTS, verifyDeck } from "../math.ts";
import { computeCardLayout, inspectLayoutCollisions } from "../packing.ts";
import { computeSheetGeometry, mirrorSlotForDuplex } from "../sheetLayout.ts";
import type { DobbleSettings, SymbolItem } from "../../types/dobble.ts";

function makeTestSettings(overrides?: Partial<DobbleSettings>): DobbleSettings {
  return {
    symbolsPerCard: 4,
    seed: 123,
    cardShape: "circle",
    cardBgColor: "#ffffff",
    layoutMode: "organic",
    rotationMode: "full",
    rotationMaxDeg: 45,
    sizeVariation: 65,
    symbolGap: 12,
    edgePadding: 28,
    borderEnabled: true,
    borderWidthMm: 1.5,
    borderColors: ["#2563eb"],
    favoriteBorderColors: [],
    textSymbolColorMode: "single",
    textSymbolColor: "#171717",
    textSymbolFont: "Inter",
    caption: {
      enabled: true,
      fontFamily: "Inter",
      fontSize: 28,
      gap: 12,
      color: "#1e293b",
      pillBackground: true,
      pillColor: "#ffffff",
      bold: true,
    },
    backside: {
      enabled: true,
      mode: "text",
      imageDataUrl: null,
      croppedImageDataUrl: null,
      imageCrop: { shape: "circle", zoom: 1, offsetX: 0, offsetY: 0, rotation: 0, aspectRatio: 1 },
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
      fontFamily: "Inter",
      bgColor: "#eaf1fb",
      pattern: "dots",
      patternColor: "#2563eb",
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
    ...overrides,
  };
}

function makeMockSymbols(count: number, withCaptions: boolean): SymbolItem[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `s-${i}`,
    kind: "image",
    caption: withCaptions ? `Symbol ${i + 1}` : "",
    crop: { shape: "circle", zoom: 1, offsetX: 0, offsetY: 0, rotation: 0, aspectRatio: 1 },
  }));
}

describe("Finite Projective Plane Dobble Math", () => {
  for (const variant of VARIANTS) {
    it(`generates valid deck for k=${variant.symbolsPerCard} (${variant.totalCards} cards, ${variant.fieldLabel})`, () => {
      const deck = generateDeckIndices(variant.symbolsPerCard);
      assert.equal(deck.length, variant.totalCards);
      for (const card of deck) {
        assert.equal(card.length, variant.symbolsPerCard);
        assert.equal(new Set(card).size, variant.symbolsPerCard);
      }
      const check = verifyDeck(deck);
      assert.equal(check.valid, true, `Failed pairs: ${check.failedPairs}`);
      assert.equal(check.failedPairs, 0);
    });
  }
});

describe("Collision-free OBB/SAT Packing (images + rotated captions)", () => {
  for (const k of [3, 4, 6, 8, 10] as const) {
    it(`packs k=${k} symbols WITH rotated captions without overlaps or card overflow`, () => {
      const deck = generateDeckIndices(k);
      const settings = makeTestSettings({ symbolsPerCard: k, rotationMode: "full" });
      const symbols = makeMockSymbols(deck.length, true);
      const safeRadius = 472 - settings.borderWidthMm * 6.5 - settings.edgePadding;

      // Test first 5 cards of each deck
      for (let c = 0; c < Math.min(5, deck.length); c++) {
        const placed = computeCardLayout(c, deck[c], symbols, settings, {});
        assert.equal(placed.length, k);
        const { overlaps, overflows } = inspectLayoutCollisions(
          placed,
          settings.cardShape,
          safeRadius,
          0,
        );
        assert.equal(overlaps, 0, `Card ${c} (k=${k}) had ${overlaps} OBB overlaps`);
        assert.equal(overflows, 0, `Card ${c} (k=${k}) had ${overflows} boundary overflows`);
      }
    });
  }

  it("supports non-90-degree continuous random rotations in full mode", () => {
    const deck = generateDeckIndices(8);
    const settings = makeTestSettings({ symbolsPerCard: 8, rotationMode: "full" });
    const symbols = makeMockSymbols(deck.length, false);
    const placed = computeCardLayout(0, deck[0], symbols, settings, {});
    const nonCardinal = placed.filter((p) => p.rotation % 90 !== 0);
    assert.ok(nonCardinal.length > 0, "Expected continuous non-90° random angles");
  });
});

describe("Sheet Geometry & Duplex Mirroring", () => {
  it("computes exact-mm grid layout for 85 mm cards on A4", () => {
    const s = makeTestSettings();
    const geom = computeSheetGeometry({ ...s.print, sizingMode: "exact-mm", exactCardMm: 85 });
    assert.equal(geom.cols, 2);
    assert.equal(geom.rows, 3);
    assert.equal(geom.perPage, 6);
    assert.equal(geom.cardSizeMm, 85);
  });

  it("mirrors long-edge duplex slot horizontally and applies calibration offset", () => {
    const s = makeTestSettings();
    const geom = computeSheetGeometry(s.print);
    const slot0 = geom.slots[0]; // top-left
    const slot1 = geom.slots[1]; // top-right
    const mirrored0 = mirrorSlotForDuplex(slot0, geom.paper, "long", 1.5, -0.5);
    assert.ok(Math.abs(mirrored0.xMm - (slot1.xMm + 1.5)) < 0.01);
    assert.ok(Math.abs(mirrored0.yMm - (slot0.yMm - 0.5)) < 0.01);
  });
});
