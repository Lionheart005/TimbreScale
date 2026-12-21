import { useCallback, useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import type { InstrumentProfile, ScaleDegree } from '../types/music';
import { ratioToCents } from '../math/dissonance';
import { synthEngine } from '../audio/synthEngine';

interface ScaleKeyboardProps {
  degrees: ScaleDegree[];
  instrumentA: InstrumentProfile;
  instrumentB: InstrumentProfile;
  baseFreq: number;
  rootName: string;
  activeRatio: number | null;
  onActiveRatioChange: (ratio: number | null) => void;
}

/** Layoutunabhängige Tasten (physische Position) → Pad-Index (0 = Grundton). */
const KEY_CODES = [
  'KeyA',
  'KeyS',
  'KeyD',
  'KeyF',
  'KeyG',
  'KeyH',
  'KeyJ',
  'KeyK',
  'KeyL',
  'Semicolon',
  'Quote',
] as const;
/** Fallback-Beschriftung (deutsches Layout), falls die Keyboard-Layout-API fehlt. */
const DEFAULT_KEY_LABELS: Record<string, string> = {
  KeyA: 'A',
  KeyS: 'S',
  KeyD: 'D',
  KeyF: 'F',
  KeyG: 'G',
  KeyH: 'H',
  KeyJ: 'J',
  KeyK: 'K',
  KeyL: 'L',
  Semicolon: 'Ö',
  Quote: 'Ä',
};
const ACTIVE_TOLERANCE_CENTS = 10;

interface Pad {
  index: number;
  ratio: number;
  cents: number;
  isRoot: boolean;
  intervalName: string;
  deviationCents: number;
}

interface HeldNote {
  padIndex: number;
  ratio: number;
}

/** True, wenn der Fokus in einem Eingabefeld liegt (dann keine Tastatur-Noten). */
function isTypingTarget(el: Element | null): boolean {
  if (!el) return false;
  const tag = el.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'SELECT' ||
    tag === 'TEXTAREA' ||
    (el instanceof HTMLElement && el.isContentEditable)
  );
}

/** Liest – wo verfügbar (Chromium) – die echten Tastenbeschriftungen des aktiven Layouts. */
function useKeyLabels(): Record<string, string> {
  const [labels, setLabels] = useState(DEFAULT_KEY_LABELS);
  useEffect(() => {
    const nav = navigator as Navigator & {
      keyboard?: { getLayoutMap?: () => Promise<Map<string, string>> };
    };
    let cancelled = false;
    nav.keyboard
      ?.getLayoutMap?.()
      .then((map) => {
        if (cancelled) return;
        const next = { ...DEFAULT_KEY_LABELS };
        for (const code of KEY_CODES) {
          const label = map.get(code);
          if (label) next[code] = label.toUpperCase();
        }
        setLabels(next);
      })
      .catch(() => {
        /* Fallback-Beschriftung bleibt. */
      });
    return () => {
      cancelled = true;
    };
  }, []);
  return labels;
}

const fmtCents = (c: number) => `${c >= 0 ? '+' : '−'}${Math.abs(Math.round(c))} ct`;

export default function ScaleKeyboard({
  degrees,
  instrumentA,
  instrumentB,
  baseFreq,
  rootName,
  activeRatio,
  onActiveRatioChange,
}: ScaleKeyboardProps) {
  const keyLabels = useKeyLabels();
  const pads: Pad[] = [
    { index: 0, ratio: 1, cents: 0, isRoot: true, intervalName: 'Grundton', deviationCents: 0 },
    ...degrees.map((d, i) => ({
      index: i + 1,
      ratio: d.ratio,
      cents: d.cents,
      isRoot: false,
      intervalName: d.nearestInterval,
      deviationCents: d.deviationCents,
    })),
  ];

  /** Gehaltene Noten nach Synth-`keyId` (Tastatur: `kbd-<code>`, Pointer: `ptr-<id>`). */
  const heldRef = useRef(new Map<string, HeldNote>());
  const [heldPads, setHeldPads] = useState<ReadonlySet<number>>(new Set());
  const [typingFocus, setTypingFocus] = useState(false);

  // Aktuelle Props für die globalen Listener (ohne ständiges Neu-Registrieren).
  const live = useRef({ pads, instrumentA, instrumentB, baseFreq, onActiveRatioChange });
  live.current = { pads, instrumentA, instrumentB, baseFreq, onActiveRatioChange };

  const syncHeld = useCallback(() => {
    const held = [...heldRef.current.values()];
    setHeldPads(new Set(held.map((h) => h.padIndex)));
    live.current.onActiveRatioChange(held.length > 0 ? held[held.length - 1].ratio : null);
  }, []);

  const press = useCallback(
    (keyId: string, padIndex: number) => {
      const { pads: currentPads, instrumentA: a, instrumentB: b, baseFreq: f0 } = live.current;
      const pad = currentPads[padIndex];
      if (!pad) return;
      if (pad.isRoot) synthEngine.noteOn(keyId, a, f0);
      else synthEngine.noteOn(keyId, b, f0 * pad.ratio);
      heldRef.current.delete(keyId); // ans Ende sortieren (zuletzt gedrückt = aktiv)
      heldRef.current.set(keyId, { padIndex, ratio: pad.ratio });
      syncHeld();
    },
    [syncHeld],
  );

  const release = useCallback(
    (keyId: string) => {
      if (!heldRef.current.has(keyId)) return;
      synthEngine.noteOff(keyId);
      heldRef.current.delete(keyId);
      syncHeld();
    },
    [syncHeld],
  );

  const releaseAll = useCallback(() => {
    if (heldRef.current.size === 0) return;
    for (const keyId of heldRef.current.keys()) synthEngine.noteOff(keyId);
    heldRef.current.clear();
    syncHeld();
  }, [syncHeld]);

  // ── Computertastatur ──
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (isTypingTarget(document.activeElement)) return;
      const padIndex = (KEY_CODES as readonly string[]).indexOf(e.code);
      if (padIndex < 0 || padIndex >= live.current.pads.length) return;
      e.preventDefault();
      press(`kbd-${e.code}`, padIndex);
    };
    // Loslassen immer zulassen (auch bei Modifiern/Fokuswechsel) → keine hängenden Töne.
    const onKeyUp = (e: KeyboardEvent) => release(`kbd-${e.code}`);
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') releaseAll();
    };
    const onFocusChange = () => setTypingFocus(isTypingTarget(document.activeElement));

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', releaseAll);
    document.addEventListener('visibilitychange', onVisibility);
    document.addEventListener('focusin', onFocusChange);
    document.addEventListener('focusout', onFocusChange);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', releaseAll);
      document.removeEventListener('visibilitychange', onVisibility);
      document.removeEventListener('focusin', onFocusChange);
      document.removeEventListener('focusout', onFocusChange);
      releaseAll();
    };
  }, [press, release, releaseAll]);

  // ── Maus / Touch ──
  const onPadPointerDown = (e: ReactPointerEvent<HTMLButtonElement>, padIndex: number) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    // Touch hat implizites Capture – freigeben, damit pointerleave beim Wegwischen greift.
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    press(`ptr-${e.pointerId}`, padIndex);
  };
  const onPadPointerEnd = (e: ReactPointerEvent<HTMLButtonElement>) => release(`ptr-${e.pointerId}`);

  const activeCents = activeRatio !== null ? ratioToCents(activeRatio) : null;
  const hintKeys = KEY_CODES.slice(0, Math.min(pads.length, KEY_CODES.length))
    .map((code) => keyLabels[code])
    .join(' ');

  return (
    <section className="flex min-h-0 flex-[3] flex-col rounded-xl border border-[#262C36] bg-[#161A20]">
      <header className="flex items-center gap-3 border-b border-[#262C36] px-4 py-2">
        <h2 className="text-sm font-semibold text-[#F1F5F9]">Skalen-Pads</h2>
        <span className="text-xs text-[#94A3B8]">
          <span className="num text-[#F1F5F9]">{pads.length}</span> Skalenstufen inkl. Grundton
        </span>
        <span className="ml-auto text-[11px] text-[#475569]">
          {typingFocus ? (
            <span className="text-[#F59E0B]/80">Tastatur pausiert – Fokus liegt in einem Eingabefeld</span>
          ) : (
            <>
              Klick / Touch oder Tasten <span className="num text-[#94A3B8]">{hintKeys}</span>
            </>
          )}
        </span>
      </header>

      <div className="ts-scroll flex min-h-0 flex-1 gap-2 overflow-x-auto p-3">
        {pads.map((pad) => {
          const code = KEY_CODES[pad.index];
          const keyLabel = code ? keyLabels[code] : null;
          const accent = pad.isRoot ? '#38BDF8' : '#34D399';
          const isHeld = heldPads.has(pad.index);
          const isLinked =
            activeCents !== null && Math.abs(activeCents - pad.cents) <= ACTIVE_TOLERANCE_CENTS;
          const active = isHeld || isLinked;
          const dev = Math.round(pad.deviationCents);
          return (
            <button
              key={`${pad.index}-${pad.cents.toFixed(2)}`}
              type="button"
              onPointerDown={(e) => onPadPointerDown(e, pad.index)}
              onPointerUp={onPadPointerEnd}
              onPointerLeave={onPadPointerEnd}
              onPointerCancel={onPadPointerEnd}
              onContextMenu={(e) => e.preventDefault()}
              onClick={(e) => {
                // Nur Tastatur-Aktivierung (Tab-Fokus + Enter/Leertaste) → One-Shot;
                // Maus/Touch spielen bereits über die Pointer-Events.
                if (e.detail !== 0) return;
                if (pad.isRoot) synthEngine.playNote(instrumentA, baseFreq);
                else synthEngine.playNote(instrumentB, baseFreq * pad.ratio);
              }}
              aria-pressed={isHeld}
              aria-label={
                pad.isRoot
                  ? `Grundton ${rootName} spielen${keyLabel ? `, Taste ${keyLabel}` : ''}`
                  : `Skalenstufe ${fmtCents(pad.cents)}, ungefähr ${pad.intervalName}${keyLabel ? `, Taste ${keyLabel}` : ''}`
              }
              className="group relative flex min-w-[88px] flex-1 touch-none flex-col justify-between rounded-lg border p-2.5 text-left transition-[background-color,border-color,box-shadow,transform] duration-75 select-none active:scale-[0.98]"
              style={{
                borderColor: active ? accent : '#262C36',
                backgroundColor: active ? `${accent}22` : '#0D0F12',
                boxShadow: active ? `0 0 18px -4px ${accent}, inset 0 0 0 1px ${accent}55` : 'none',
              }}
            >
              <div className="flex items-start justify-between gap-1">
                {keyLabel ? (
                  <span
                    className="num flex h-5 min-w-5 items-center justify-center rounded border px-1 text-[10px] font-semibold"
                    style={{
                      borderColor: `${accent}66`,
                      color: active ? '#0D0F12' : accent,
                      backgroundColor: active ? accent : 'transparent',
                    }}
                  >
                    {keyLabel}
                  </span>
                ) : (
                  <span className="h-5" />
                )}
                <span
                  className="mt-1 h-1.5 w-1.5 rounded-full transition-opacity"
                  style={{ backgroundColor: accent, opacity: active ? 1 : 0.35, boxShadow: active ? `0 0 6px ${accent}` : 'none' }}
                  aria-hidden="true"
                />
              </div>

              <div className="mt-2 flex flex-col gap-0.5">
                <span className="num text-[15px] leading-tight font-semibold text-[#F1F5F9]">
                  {pad.isRoot ? '0 ct' : fmtCents(pad.cents)}
                </span>
                <span className="num text-[11px] text-[#94A3B8]">{pad.ratio.toFixed(3)}×</span>
                <span className="truncate text-[11px]" style={{ color: pad.isRoot ? '#38BDF8' : '#94A3B8' }}>
                  {pad.isRoot ? (
                    <>
                      Grundton <span className="num">{rootName}</span>
                    </>
                  ) : (
                    <>
                      ~ {pad.intervalName}
                      {Math.abs(dev) > 10 && (
                        <span className="num text-[#475569]"> {dev > 0 ? '+' : '−'}{Math.abs(dev)} ct</span>
                      )}
                    </>
                  )}
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
