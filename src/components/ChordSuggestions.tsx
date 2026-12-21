import { useEffect, useRef, useState } from 'react';
import type { ChordSuggestion, InstrumentProfile } from '../types/music';
import { DEFAULT_CHORD_DURATION, synthEngine } from '../audio/synthEngine';
import { INSTRUMENT_ACCENTS } from './InstrumentPanel';

interface ChordSuggestionsProps {
  chords: ChordSuggestion[];
  instrumentA: InstrumentProfile;
  instrumentB: InstrumentProfile;
  /** Optionale dritte Stimme; ohne C spielt Instrument B beide oberen Stimmen. */
  instrumentC: InstrumentProfile | null;
  baseFreq: number;
  /** Anzahl der A–B-Skalenstufen (für einen hilfreichen Leer-Hinweis). */
  degreeCount: number;
  /** Meldet die Intervalle (B, C) des gerade klingenden Akkords – oder `null`, wenn er verklungen ist. */
  onHighlightChange?: (ratios: number[] | null) => void;
}

const fmtCents = (c: number) => (Math.round(c) === 0 ? '0' : `${c > 0 ? '+' : '−'}${Math.abs(Math.round(c))}`);

/** Akzentfarbe einer Akkordstimme (Stimme 0 = A, 1 = B, 2 = B oder C). */
function voiceAccent(chord: ChordSuggestion, voice: 0 | 1 | 2): string {
  return INSTRUMENT_ACCENTS[chord.instruments[voice]];
}

function Casting({ hasC }: { hasC: boolean }) {
  const roles = ['A', 'B', hasC ? 'C' : 'B'] as const;
  return (
    <span className="num flex items-center gap-1 text-[11px] font-semibold" aria-label={`Besetzung ${roles.join(' + ')}`}>
      {roles.map((role, i) => (
        <span key={i} className="flex items-center gap-1">
          {i > 0 && <span className="font-normal text-[#475569]">+</span>}
          <span style={{ color: INSTRUMENT_ACCENTS[role] }}>{role}</span>
        </span>
      ))}
    </span>
  );
}

export default function ChordSuggestions({
  chords,
  instrumentA,
  instrumentB,
  instrumentC,
  baseFreq,
  degreeCount,
  onHighlightChange,
}: ChordSuggestionsProps) {
  const [playingId, setPlayingId] = useState<string | null>(null);
  const timerRef = useRef<number | undefined>(undefined);
  const highlightRef = useRef(onHighlightChange);
  highlightRef.current = onHighlightChange;

  // Aufräumen: kein hängender Highlight-Timer nach Unmount.
  useEffect(
    () => () => {
      window.clearTimeout(timerRef.current);
      highlightRef.current?.(null);
    },
    [],
  );

  const playChord = (chord: ChordSuggestion) => {
    const [, rB, rC] = chord.ratios;
    synthEngine.playChord([
      { profile: instrumentA, freq: baseFreq },
      { profile: instrumentB, freq: baseFreq * rB },
      { profile: instrumentC ?? instrumentB, freq: baseFreq * rC },
    ]);
    setPlayingId(chord.id);
    onHighlightChange?.([rB, rC]);
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      setPlayingId(null);
      highlightRef.current?.(null);
    }, DEFAULT_CHORD_DURATION * 1000);
  };

  return (
    <section
      aria-label="Akkord-Vorschläge"
      className="flex min-h-0 flex-[2] flex-col rounded-xl border border-[#262C36] bg-[#161A20]"
    >
      <header className="flex items-center gap-3 border-b border-[#262C36] px-4 py-2">
        <h2 className="text-sm font-semibold text-[#F1F5F9]">Beste Dreiklänge</h2>
        <span className="flex items-center gap-1.5 text-xs text-[#94A3B8]">
          Besetzung <Casting hasC={instrumentC !== null} />
        </span>
        <span className="ml-auto hidden text-[11px] text-[#475569] lg:inline">
          Klick = Akkord anhören · Intervalle leuchten in der Landschaft auf
        </span>
      </header>

      {chords.length === 0 ? (
        <div className="flex min-h-0 flex-1 items-center justify-center px-4 py-3">
          <p className="max-w-xl text-center text-xs leading-relaxed text-[#94A3B8]">
            <span className="font-medium text-[#F1F5F9]">Noch keine Dreiklänge.</span>{' '}
            {degreeCount < 2
              ? `Mit ${degreeCount === 0 ? 'keinem Ruheton' : 'nur einem Ruheton'} über dem Grundton lässt sich kein Dreiklang bilden – `
              : 'Die gefundenen Ruhetöne liegen zu dicht beieinander – '}
            erhöhe den <span className="text-[#34D399]">Detailgrad</span> in der Konsonanz-Landschaft,
            um Dreiklänge zu finden.
          </p>
        </div>
      ) : (
        <div className="ts-scroll flex min-h-0 flex-1 gap-2 overflow-x-auto overflow-y-auto p-3">
          {chords.map((chord, index) => {
            const playing = chord.id === playingId;
            const score = Math.max(0, Math.min(100, chord.consonanceScore));
            const factors = chord.ratios.map((r) => r.toFixed(2)).join(' · ');
            return (
              <button
                key={chord.id}
                type="button"
                onClick={() => playChord(chord)}
                aria-pressed={playing}
                aria-label={`Dreiklang ${index + 1}: ${chord.label}, Konsonanz ${Math.round(score)} Prozent – anhören`}
                title={`${chord.label}\nFaktoren ${factors}× · Dissonanz ${chord.dissonance.toFixed(3)}`}
                className="flex min-w-[184px] flex-1 flex-col justify-between gap-1.5 rounded-lg border px-3 py-2 text-left transition-[background-color,border-color,box-shadow,transform] duration-100 active:scale-[0.98]"
                style={{
                  borderColor: playing ? '#34D399' : '#262C36',
                  backgroundColor: playing ? '#34D39914' : '#0D0F12',
                  boxShadow: playing ? '0 0 18px -6px #34D399, inset 0 0 0 1px #34D39955' : 'none',
                }}
              >
                <div className="flex items-center gap-2">
                  <span className="num text-[11px] font-semibold text-[#94A3B8]">#{index + 1}</span>
                  <span className="h-1 flex-1 overflow-hidden rounded-full bg-[#262C36]" aria-hidden="true">
                    <span
                      className="block h-full rounded-full bg-[#34D399]"
                      style={{ width: `${score}%`, opacity: 0.45 + 0.55 * (score / 100) }}
                    />
                  </span>
                  <span className="num text-[10px] whitespace-nowrap text-[#34D399]">
                    {Math.round(score)} % rein
                  </span>
                  {playing && (
                    <span className="text-[10px] text-[#34D399]" aria-hidden="true">
                      ♪
                    </span>
                  )}
                </div>

                <div className="num flex items-baseline gap-1 text-[13px] leading-none font-semibold whitespace-nowrap tabular-nums">
                  {chord.cents.map((c, v) => (
                    <span key={v} className="flex items-baseline gap-1">
                      {v > 0 && <span className="font-normal text-[#475569]">·</span>}
                      <span style={{ color: voiceAccent(chord, v as 0 | 1 | 2) }}>{fmtCents(c)}</span>
                    </span>
                  ))}
                  <span className="text-[10px] font-normal text-[#94A3B8]">ct</span>
                </div>

                <span className="truncate text-[11px] text-[#94A3B8]">{chord.label}</span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
