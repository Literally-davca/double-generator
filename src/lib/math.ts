import type { SymbolsPerCard } from "../types/dobble";

export interface VariantInfo {
  symbolsPerCard: SymbolsPerCard;
  order: number;
  totalCards: number;
  totalSymbols: number;
  fieldLabel: string;
}

export const VARIANTS: VariantInfo[] = [
  { symbolsPerCard: 3, order: 2, totalCards: 7, totalSymbols: 7, fieldLabel: "F₂" },
  { symbolsPerCard: 4, order: 3, totalCards: 13, totalSymbols: 13, fieldLabel: "F₃" },
  { symbolsPerCard: 5, order: 4, totalCards: 21, totalSymbols: 21, fieldLabel: "F₄" },
  { symbolsPerCard: 6, order: 5, totalCards: 31, totalSymbols: 31, fieldLabel: "F₅" },
  { symbolsPerCard: 8, order: 7, totalCards: 57, totalSymbols: 57, fieldLabel: "F₇" },
  { symbolsPerCard: 9, order: 8, totalCards: 73, totalSymbols: 73, fieldLabel: "F₈" },
  { symbolsPerCard: 10, order: 9, totalCards: 91, totalSymbols: 91, fieldLabel: "F₉" },
];

export function getVariantInfo(k: SymbolsPerCard): VariantInfo {
  const found = VARIANTS.find((v) => v.symbolsPerCard === k);
  if (!found) {
    throw new Error(`Unsupported symbolsPerCard: ${k}`);
  }
  return found;
}

interface FiniteField {
  q: number;
  add: (a: number, b: number) => number;
  mul: (a: number, b: number) => number;
}

/**
 * Constructs finite field GF(q) for prime powers q ∈ {2, 3, 4, 5, 7, 8, 9}.
 */
function buildFiniteField(q: number): FiniteField {
  if (q === 2 || q === 3 || q === 5 || q === 7) {
    return {
      q,
      add: (a, b) => (a + b) % q,
      mul: (a, b) => (a * b) % q,
    };
  }

  // GF(2^2) = F_4 modulo x^2 + x + 1 (0b111)
  if (q === 4) {
    return {
      q: 4,
      add: (a, b) => a ^ b,
      mul: (a, b) => {
        let p = 0;
        let aa = a;
        let bb = b;
        while (bb > 0) {
          if (bb & 1) p ^= aa;
          aa <<= 1;
          if (aa & 4) aa ^= 0b111;
          bb >>= 1;
        }
        return p;
      },
    };
  }

  // GF(2^3) = F_8 modulo x^3 + x + 1 (0b1011)
  if (q === 8) {
    return {
      q: 8,
      add: (a, b) => a ^ b,
      mul: (a, b) => {
        let p = 0;
        let aa = a;
        let bb = b;
        while (bb > 0) {
          if (bb & 1) p ^= aa;
          aa <<= 1;
          if (aa & 8) aa ^= 0b1011;
          bb >>= 1;
        }
        return p;
      },
    };
  }

  // GF(3^2) = F_9 represented as a0 + a1*i with i^2 = -1 ≡ 2 (mod 3),
  // encoded as index = a0 + 3 * a1 where a0, a1 ∈ {0, 1, 2}.
  // x^2 + 1 is irreducible over F_3 because 0^2+1=1, 1^2+1=2, 2^2+1=2 (mod 3).
  if (q === 9) {
    return {
      q: 9,
      add: (a, b) => {
        const a0 = a % 3;
        const a1 = Math.floor(a / 3);
        const b0 = b % 3;
        const b1 = Math.floor(b / 3);
        return ((a0 + b0) % 3) + 3 * ((a1 + b1) % 3);
      },
      mul: (a, b) => {
        const a0 = a % 3;
        const a1 = Math.floor(a / 3);
        const b0 = b % 3;
        const b1 = Math.floor(b / 3);
        // (a0 + a1*i)(b0 + b1*i) = (a0*b0 - a1*b1) + (a0*b1 + a1*b0)*i (mod 3)
        const c0 = (((a0 * b0 - a1 * b1) % 3) + 3) % 3;
        const c1 = (a0 * b1 + a1 * b0) % 3;
        return c0 + 3 * c1;
      },
    };
  }

  throw new Error(`No finite field implementation for order q=${q}`);
}

/**
 * Generates the exact Dobble deck (array of cards, each holding k symbol indices 0..N-1)
 * using the finite projective plane PG(2, q) where q = k - 1.
 */
export function generateDeckIndices(k: SymbolsPerCard): number[][] {
  const q = k - 1;
  const gf = buildFiniteField(q);
  const cards: number[][] = [];

  // 1. Line at infinity (horizon): symbols 0..q
  const horizon: number[] = [];
  for (let i = 0; i <= q; i++) {
    horizon.push(i);
  }
  cards.push(horizon);

  // 2. Vertical lines x = c (c in 0..q-1), passing through point-at-infinity 0
  for (let c = 0; c < q; c++) {
    const card: number[] = [0];
    for (let y = 0; y < q; y++) {
      card.push(q + 1 + c * q + y);
    }
    cards.push(card);
  }

  // 3. Non-vertical lines y = m*x + b (m, b in GF(q)), passing through slope point m+1
  for (let m = 0; m < q; m++) {
    for (let b = 0; b < q; b++) {
      const card: number[] = [m + 1];
      for (let x = 0; x < q; x++) {
        const y = gf.add(gf.mul(m, x), b);
        card.push(q + 1 + x * q + y);
      }
      cards.push(card);
    }
  }

  return cards;
}

export interface DeckVerification {
  valid: boolean;
  totalCards: number;
  totalPairsChecked: number;
  failedPairs: number;
}

/**
 * Mathematically verifies that every single pair of cards shares EXACTLY 1 symbol.
 */
export function verifyDeck(cards: number[][]): DeckVerification {
  let totalPairsChecked = 0;
  let failedPairs = 0;
  const sets = cards.map((c) => new Set(c));

  for (let i = 0; i < cards.length; i++) {
    for (let j = i + 1; j < cards.length; j++) {
      totalPairsChecked++;
      let common = 0;
      for (const sym of cards[i]) {
        if (sets[j].has(sym)) common++;
      }
      if (common !== 1) failedPairs++;
    }
  }

  return {
    valid: failedPairs === 0 && cards.length > 0,
    totalCards: cards.length,
    totalPairsChecked,
    failedPairs,
  };
}

/**
 * Deterministic seeded PRNG (Mulberry32).
 */
export function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
