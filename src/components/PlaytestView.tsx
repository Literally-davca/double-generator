import { useEffect, useState } from "react";
import type { DobbleSettings, Language, SlotOverride, SymbolItem } from "../types/dobble";
import { translate } from "../lib/i18n";
import { CardSvg } from "./CardSvg";
import { ICONS, MdiIcon } from "./icons";

export interface PlaytestViewProps {
  lang: Language;
  deck: number[][];
  symbols: SymbolItem[];
  settings: DobbleSettings;
  overrides: Record<string, SlotOverride>;
  zoom: number;
}

function randomPair(total: number): [number, number] {
  const a = Math.floor(Math.random() * total);
  let b = Math.floor(Math.random() * total);
  while (b === a && total > 1) {
    b = Math.floor(Math.random() * total);
  }
  return [a, b];
}

export function PlaytestView({
  lang,
  deck,
  symbols,
  settings,
  overrides,
  zoom,
}: PlaytestViewProps) {
  const t = (key: Parameters<typeof translate>[1], vars?: Record<string, string | number>) =>
    translate(lang, key, vars);

  const [pair, setPair] = useState<[number, number]>(() => randomPair(deck.length));
  const [score, setScore] = useState(0);
  const [attempts, setAttempts] = useState(0);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [revealCommon, setRevealCommon] = useState<number | null>(null);

  useEffect(() => {
    setPair(randomPair(deck.length));
    setFeedback(null);
    setRevealCommon(null);
  }, [deck.length]);

  const [cardA, cardB] = pair;
  const safeA = Math.min(cardA, deck.length - 1);
  const safeB = Math.min(cardB, deck.length - 1);
  const commonSymbol = deck[safeA]?.find((s) => deck[safeB]?.includes(s)) ?? -1;

  const nextPair = () => {
    setPair(randomPair(deck.length));
    setFeedback(null);
    setRevealCommon(null);
  };

  const handlePick = (symIdx: number) => {
    setAttempts((a) => a + 1);
    if (symIdx === commonSymbol) {
      const sym = symbols[symIdx];
      const name = sym?.caption || sym?.filename || `#${symIdx + 1}`;
      setScore((s) => s + 1);
      setRevealCommon(symIdx);
      setFeedback({ ok: true, text: t("playCorrect", { name }) });
      window.setTimeout(nextPair, 950);
    } else {
      setFeedback({ ok: false, text: t("playWrong") });
    }
  };

  const cardPx = Math.round(296 * (zoom / 100));

  return (
    <div className="my-auto flex w-full flex-col items-center gap-5 py-3">
      {/* HUD */}
      <div className="flex flex-wrap items-center justify-center gap-3 rounded-2xl border border-line bg-surface px-5 py-2.5 shadow-2xs">
        <span className="text-sm font-semibold text-fg">
          {t("playPrompt", { a: safeA + 1, b: safeB + 1 })}
        </span>
        <span className="rounded-full border border-line bg-surface-subtle px-3 py-0.5 text-xs font-semibold text-fg-secondary tabular-nums">
          {t("playScore")}: {score} / {attempts}
        </span>
        {feedback && (
          <span
            className={`inline-flex items-center gap-1 rounded-full px-3 py-0.5 text-xs font-semibold ${
              feedback.ok
                ? "bg-success-tint text-success"
                : "bg-danger-tint text-danger"
            }`}
          >
            <MdiIcon path={feedback.ok ? ICONS.checkCircle : ICONS.alert} size={14} />
            {feedback.text}
          </span>
        )}
        <button
          type="button"
          onClick={nextPair}
          className="inline-flex items-center gap-1 rounded-full bg-accent-surface px-3 py-1 text-xs font-semibold text-primary hover:bg-accent-selected"
        >
          <MdiIcon path={ICONS.shuffle} size={14} />
          <span>{t("playNext")}</span>
        </button>
      </div>

      {/* Two interactive cards */}
      <div className="flex flex-wrap items-center justify-center gap-10">
        {[safeA, safeB].map((idx) => (
          <div key={idx} className="flex flex-col items-center gap-2">
            <span className="text-xs font-semibold text-fg-muted">
              {t("cardLabel")} #{idx + 1}
            </span>
            <div className="drop-shadow-[0_12px_28px_rgba(15,23,42,0.10)]">
              <CardSvg
                cardIndex={idx}
                symbolIndices={deck[idx]}
                symbols={symbols}
                settings={settings}
                overrides={overrides}
                sizePx={cardPx}
                highlightSymbolIndex={revealCommon}
                onClickSymbol={handlePick}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
