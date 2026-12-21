import { useId, useRef, useState } from 'react';
import type {
  CSSProperties,
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
} from 'react';
import type { EnvelopeType, InstrumentProfile, Partial } from '../types/music';
import { INSTRUMENT_PRESETS, getPresetById } from '../data/presets';
import { synthEngine } from '../audio/synthEngine';

/** Tiefe Kopie eines Presets, damit spätere Oberton-Edits nie das Original verändern. */
export function cloneInstrument(profile: InstrumentProfile): InstrumentProfile {
  return { ...profile, partials: profile.partials.map((p) => ({ ...p })) };
}

/** Grenzen des Oberton-Editors. */
export const MAX_PARTIALS = 8;
export const MIN_PARTIALS = 1;
export const MIN_PARTIAL_RATIO = 0.5;
export const MAX_PARTIAL_RATIO = 32;

/** Akzentfarben der drei Instrumenten-Rollen. */
export const INSTRUMENT_ACCENTS = { A: '#38BDF8', B: '#F59E0B', C: '#A78BFA' } as const;

const EPS = 1e-9;

/** True, wenn `profile` (Teiltöne + Hüllkurve) gegenüber seinem Preset verändert wurde. */
export function isModifiedFromPreset(profile: InstrumentProfile): boolean {
  const preset = getPresetById(profile.id);
  if (!preset) return false;
  if (preset.envelopeType !== profile.envelopeType) return true;
  if (preset.partials.length !== profile.partials.length) return true;
  return preset.partials.some(
    (p, i) =>
      Math.abs(p.ratio - profile.partials[i].ratio) > EPS ||
      Math.abs(p.amplitude - profile.partials[i].amplitude) > EPS,
  );
}

/** Rollen-Konfiguration einer Instrumenten-Karte. */
interface InstrumentSlot {
  key: 'A' | 'B' | 'C';
  title: string;
  role: string;
  accent: string;
  instrument: InstrumentProfile;
  onChange: (profile: InstrumentProfile) => void;
  /** Nur für das optionale Instrument C. */
  onRemove?: () => void;
}

interface InstrumentPanelProps {
  instrumentA: InstrumentProfile;
  instrumentB: InstrumentProfile;
  /** Optionales drittes Instrument (Akkord-Stimme); `null` = nicht aktiv. */
  instrumentC: InstrumentProfile | null;
  onInstrumentAChange: (profile: InstrumentProfile) => void;
  onInstrumentBChange: (profile: InstrumentProfile) => void;
  onInstrumentCChange: (profile: InstrumentProfile | null) => void;
  baseFreq: number;
}

const formatRatio = (ratio: number): string => ratio.toFixed(ratio >= 10 ? 1 : 2).replace('.', ',');
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const round2 = (x: number) => Math.round(x * 100) / 100;
const round3 = (x: number) => Math.round(x * 1000) / 1000;

/** Setzt die Tailwind-Ring-Farbe (Fokus-Ring) auf den Instrument-Akzent. */
const ringColor = (accent: string) => ({ '--tw-ring-color': accent }) as CSSProperties;

/** Escape in einem Eingabefeld → Fokus abgeben, damit die Pad-Tastatur sofort wieder spielt. */
function blurOnEscape(e: ReactKeyboardEvent<HTMLElement>) {
  if (e.key === 'Escape') {
    e.preventDefault();
    e.currentTarget.blur();
  }
}

/** Kompakte Spektrum-Vorschau: Balkenposition = Frequenzverhältnis, Höhe = Lautstärke. */
function MiniSpectrum({ instrument, accent }: { instrument: InstrumentProfile; accent: string }) {
  const W = 260;
  const H = 54;
  const padX = 6;
  const baseY = H - 12;
  const maxRatio = Math.max(2, ...instrument.partials.map((p) => p.ratio));
  const axisMax = Math.ceil(maxRatio * 1.05);
  const x = (ratio: number) => padX + (ratio / axisMax) * (W - 2 * padX);
  const harmonicTicks = Array.from({ length: axisMax }, (_, i) => i + 1).filter(
    (k) => axisMax <= 10 || k % Math.ceil(axisMax / 10) === 0 || k === 1,
  );

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="h-14 w-full"
      role="img"
      aria-label={`Obertöne von ${instrument.name}: ${instrument.partials
        .map((p) => `${formatRatio(p.ratio)}×`)
        .join(', ')}`}
    >
      {/* Raster der harmonischen Positionen (1×, 2×, 3× …) als Orientierung */}
      {harmonicTicks.map((k) => (
        <g key={k}>
          <line x1={x(k)} x2={x(k)} y1={4} y2={baseY} stroke="#262C36" strokeDasharray="2 3" />
          <text
            x={x(k)}
            y={H - 2}
            textAnchor="middle"
            className="num"
            fontSize="8"
            fill="#475569"
          >
            {k}
          </text>
        </g>
      ))}
      <line x1={padX} x2={W - padX} y1={baseY} y2={baseY} stroke="#262C36" />
      {instrument.partials.map((p, i) => {
        const h = Math.max(1.5, p.amplitude * (baseY - 6));
        return (
          <g key={i}>
            <title>{`${formatRatio(p.ratio)}× · Lautstärke ${Math.round(p.amplitude * 100)} %`}</title>
            <rect
              x={x(p.ratio) - 1.75}
              y={baseY - h}
              width={3.5}
              height={h}
              rx={1.5}
              fill={accent}
              opacity={0.35 + 0.65 * p.amplitude}
            />
          </g>
        );
      })}
    </svg>
  );
}

// ───────────── Oberton-Editor ─────────────

/** Vertikaler, klick-/ziehbarer Lautstärke-Balken (0.00 … 1.00), per Pfeiltasten bedienbar. */
function AmplitudeBar({
  value,
  accent,
  label,
  onChange,
}: {
  value: number;
  accent: string;
  label: string;
  onChange: (amplitude: number) => void;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef<number | null>(null);

  const valueAt = (clientY: number): number => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.height <= 0) return value;
    return round2(clamp(1 - (clientY - rect.top) / rect.height, 0, 1));
  };

  const commit = (next: number) => {
    if (Math.abs(next - value) > EPS) onChange(next);
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.focus();
    e.currentTarget.setPointerCapture(e.pointerId);
    draggingRef.current = e.pointerId;
    commit(valueAt(e.clientY));
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (draggingRef.current !== e.pointerId) return;
    commit(valueAt(e.clientY));
  };
  const onPointerEnd = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (draggingRef.current !== e.pointerId) return;
    draggingRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };

  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 0.01 : 0.05;
    let next: number | null = null;
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') next = value + step;
    else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') next = value - step;
    else if (e.key === 'PageUp') next = value + 0.2;
    else if (e.key === 'PageDown') next = value - 0.2;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = 1;
    else if (e.key === 'Escape') {
      e.currentTarget.blur();
      return;
    }
    if (next === null) return;
    e.preventDefault();
    commit(round2(clamp(next, 0, 1)));
  };

  const pct = clamp(value, 0, 1) * 100;
  return (
    <div
      ref={trackRef}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-orientation="vertical"
      aria-valuemin={0}
      aria-valuemax={1}
      aria-valuenow={value}
      aria-valuetext={value.toFixed(2)}
      title={`${label}: ${value.toFixed(2)} (ziehen oder Pfeiltasten)`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onLostPointerCapture={() => {
        draggingRef.current = null;
      }}
      onKeyDown={onKeyDown}
      className="relative h-20 w-full cursor-ns-resize touch-none overflow-hidden rounded-[4px] border border-[#262C36] bg-[#0D0F12] outline-none select-none focus-visible:border-transparent focus-visible:ring-1"
      style={ringColor(accent)}
    >
      {/* Viertel-Raster */}
      {[25, 50, 75].map((t) => (
        <div key={t} className="absolute inset-x-0 h-px bg-[#1E232B]" style={{ bottom: `${t}%` }} />
      ))}
      <div
        className="absolute inset-x-[3px] bottom-0 rounded-t-[2px]"
        style={{
          height: `${pct}%`,
          background: `linear-gradient(to top, ${accent}55, ${accent})`,
          opacity: 0.45 + 0.55 * clamp(value, 0, 1),
        }}
      />
      <div
        className="absolute inset-x-[2px] h-[2px] rounded-full"
        style={{ bottom: `calc(${pct}% - 1px)`, backgroundColor: accent, boxShadow: `0 0 6px ${accent}` }}
      />
    </div>
  );
}

/** Präzise Verhältnis-Eingabe mit Entwurfszustand (ungültige Zwischenstände werden nicht übernommen). */
function RatioInput({
  value,
  label,
  accent,
  onChange,
}: {
  value: number;
  label: string;
  accent: string;
  onChange: (ratio: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const display = draft ?? (value >= 10 ? value.toFixed(1) : value.toFixed(2));

  return (
    <input
      type="number"
      inputMode="decimal"
      step={0.01}
      min={MIN_PARTIAL_RATIO}
      max={MAX_PARTIAL_RATIO}
      value={display}
      aria-label={label}
      title={`${label}: ${round3(value)}× (${MIN_PARTIAL_RATIO} – ${MAX_PARTIAL_RATIO})`}
      onFocus={(e) => {
        setDraft(String(round3(value)));
        e.currentTarget.select();
      }}
      onChange={(e) => {
        const text = e.target.value;
        setDraft(text);
        const parsed = Number(text.replace(',', '.'));
        if (text.trim() !== '' && Number.isFinite(parsed) && parsed >= MIN_PARTIAL_RATIO && parsed <= MAX_PARTIAL_RATIO) {
          onChange(parsed);
        }
      }}
      onBlur={() => setDraft(null)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        else blurOnEscape(e);
      }}
      className="ts-number num h-6 w-full min-w-0 rounded-[4px] border border-[#262C36] bg-[#0D0F12] px-0 text-center text-[10px] tracking-tight text-[#F1F5F9] tabular-nums outline-none transition-colors hover:border-[#475569] focus:border-transparent focus:ring-1"
      style={ringColor(accent)}
    />
  );
}

const ENVELOPE_OPTIONS: { value: EnvelopeType; label: string; hint: string }[] = [
  { value: 'sustained', label: 'Gehalten', hint: 'Klingt solange gehalten (Saite, Stimme, Synth)' },
  { value: 'percussive', label: 'Perkussiv', hint: 'Angeschlagen und abklingend (Glocke, Stab, Marimba)' },
];

/** Aufklappbarer Oberton-Editor: Lautstärke-Balken, Verhältnisse, Hüllkurve, Zurücksetzen. */
function PartialEditor({
  instrument,
  accent,
  slotKey,
  modified,
  onChange,
}: {
  instrument: InstrumentProfile;
  accent: string;
  slotKey: InstrumentSlot['key'];
  modified: boolean;
  onChange: (profile: InstrumentProfile) => void;
}) {
  const { partials } = instrument;
  const preset = getPresetById(instrument.id);
  const canAdd = partials.length < MAX_PARTIALS;
  const canRemove = partials.length > MIN_PARTIALS;

  const setPartials = (next: Partial[]) => onChange({ ...instrument, partials: next });
  const updatePartial = (index: number, patch: { ratio?: number; amplitude?: number }) =>
    setPartials(partials.map((p, i) => (i === index ? { ...p, ...patch } : p)));
  const removePartial = (index: number) => {
    if (canRemove) setPartials(partials.filter((_, i) => i !== index));
  };
  const addPartial = () => {
    if (!canAdd) return;
    const highest = Math.max(...partials.map((p) => p.ratio));
    const ratio = clamp(Math.floor(highest) + 1, MIN_PARTIAL_RATIO, MAX_PARTIAL_RATIO);
    const quietest = Math.min(...partials.map((p) => p.amplitude));
    setPartials([...partials, { ratio, amplitude: round2(clamp(quietest * 0.7, 0.05, 1)) }]);
  };
  const setEnvelope = (envelopeType: EnvelopeType) => {
    if (envelopeType !== instrument.envelopeType) onChange({ ...instrument, envelopeType });
  };
  const reset = () => {
    if (preset) onChange(cloneInstrument(preset));
  };

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-[#262C36] bg-[#0D0F12]/60 p-2.5">
      {/* Hüllkurve */}
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] uppercase tracking-wider text-[#94A3B8]">Hüllkurve</span>
        <div className="flex rounded-md border border-[#262C36] bg-[#0D0F12] p-0.5" role="radiogroup" aria-label="Hüllkurve">
          {ENVELOPE_OPTIONS.map((opt) => {
            const active = instrument.envelopeType === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                role="radio"
                aria-checked={active}
                title={opt.hint}
                onClick={() => setEnvelope(opt.value)}
                className="h-6 rounded-[4px] px-2 text-[11px] font-medium transition-colors"
                style={{
                  backgroundColor: active ? `${accent}26` : 'transparent',
                  color: active ? accent : '#94A3B8',
                }}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Teiltöne */}
      <div className="flex flex-col gap-1">
        <div className="flex items-baseline justify-between text-[10px] text-[#94A3B8]">
          <span className="uppercase tracking-wider">Teiltöne</span>
          <span className="text-[#475569]">
            Balken = Lautstärke · Feld = Verhältnis ×
          </span>
        </div>
        <div
          className="grid gap-1"
          style={{ gridTemplateColumns: `repeat(${Math.max(partials.length, 4)}, minmax(0, 1fr))` }}
        >
          {partials.map((p, i) => (
            <div key={i} className="flex min-w-0 flex-col items-stretch gap-1">
              <span className="num text-center text-[10px] leading-none text-[#94A3B8] tabular-nums">
                {p.amplitude.toFixed(2)}
              </span>
              <AmplitudeBar
                value={p.amplitude}
                accent={accent}
                label={`Instrument ${slotKey}, Teilton ${i + 1} Lautstärke`}
                onChange={(amplitude) => updatePartial(i, { amplitude })}
              />
              <RatioInput
                value={p.ratio}
                accent={accent}
                label={`Instrument ${slotKey}, Teilton ${i + 1} Verhältnis`}
                onChange={(ratio) => updatePartial(i, { ratio })}
              />
              <button
                type="button"
                onClick={() => removePartial(i)}
                disabled={!canRemove}
                aria-label={`Teilton ${i + 1} entfernen`}
                title={canRemove ? `Teilton ${i + 1} entfernen` : 'Mindestens ein Teilton bleibt erhalten'}
                className="h-5 rounded-[4px] text-[12px] leading-none text-[#475569] transition-colors hover:bg-white/5 hover:text-[#F87171] disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-[#475569]"
              >
                ×
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Aktionen */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={addPartial}
          disabled={!canAdd}
          title={canAdd ? 'Weiteren Teilton oberhalb des höchsten hinzufügen' : `Maximal ${MAX_PARTIALS} Teiltöne`}
          className="h-7 rounded-md border px-2.5 text-[11px] font-medium transition-colors hover:bg-white/5 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
          style={{ borderColor: `${accent}55`, color: accent }}
        >
          + Teilton <span className="num text-[#94A3B8]">({partials.length}/{MAX_PARTIALS})</span>
        </button>
        <button
          type="button"
          onClick={reset}
          disabled={!preset || !modified}
          title={
            preset
              ? modified
                ? `Auf Preset „${preset.name}“ zurücksetzen`
                : 'Entspricht bereits dem Preset'
              : 'Kein Preset als Ausgangspunkt'
          }
          className="h-7 rounded-md border border-[#262C36] px-2.5 text-[11px] font-medium text-[#94A3B8] transition-colors hover:border-[#475569] hover:text-[#F1F5F9] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-[#262C36] disabled:hover:text-[#94A3B8]"
        >
          ↺ Zurücksetzen
        </button>
      </div>
    </div>
  );
}

// ───────────── Karten ─────────────

function InstrumentCard({ slot, baseFreq }: { slot: InstrumentSlot; baseFreq: number }) {
  const { key, title, role, accent, instrument, onChange, onRemove } = slot;
  const [editorOpen, setEditorOpen] = useState(false);
  const editorId = useId();
  const isPreset = getPresetById(instrument.id) !== undefined;
  const modified = isModifiedFromPreset(instrument);
  const ratios = instrument.partials.map((p) => p.ratio);
  const minR = Math.min(...ratios);
  const maxR = Math.max(...ratios);

  return (
    <section
      className="relative shrink-0 overflow-hidden rounded-xl border border-[#262C36] bg-[#161A20]"
      aria-label={`Instrument ${key}`}
    >
      <div className="absolute inset-y-0 left-0 w-[3px]" style={{ backgroundColor: accent }} />
      <div className="flex flex-col gap-3 p-4 pl-5">
        <header className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span
              className="num flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-xs font-semibold text-[#0D0F12]"
              style={{ backgroundColor: accent }}
            >
              {key}
            </span>
            <div className="min-w-0 leading-tight">
              <h2 className="flex items-center gap-1.5 text-[13px] font-semibold text-[#F1F5F9]">
                {title}
                {modified && (
                  <span
                    className="rounded px-1 py-px text-[9px] font-semibold uppercase tracking-wider"
                    style={{ backgroundColor: `${accent}22`, color: accent }}
                    title="Obertöne oder Hüllkurve weichen vom Preset ab"
                  >
                    Angepasst
                  </span>
                )}
              </h2>
              <p className="text-[11px] text-[#94A3B8]">{role}</p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => synthEngine.playNote(instrument, baseFreq)}
              className="h-7 rounded-md border px-2.5 text-xs font-medium transition-colors hover:bg-white/5"
              style={{ borderColor: `${accent}66`, color: accent }}
              title={`${instrument.name} auf dem Grundton anhören`}
            >
              ▶ Anhören
            </button>
            {onRemove && (
              <button
                type="button"
                onClick={onRemove}
                className="h-7 rounded-md border border-[#262C36] px-2 text-xs text-[#94A3B8] transition-colors hover:border-[#F87171]/60 hover:text-[#F87171]"
                title="3. Instrument entfernen (Akkorde wieder mit A + B + B)"
              >
                × Entfernen
              </button>
            )}
          </div>
        </header>

        <label className="flex flex-col gap-1">
          <span className="text-[11px] uppercase tracking-wider text-[#94A3B8]">Klangfarbe</span>
          <select
            value={isPreset ? instrument.id : '__custom__'}
            onChange={(e) => {
              const preset = getPresetById(e.target.value);
              if (preset) onChange(cloneInstrument(preset));
              e.currentTarget.blur();
            }}
            onKeyDown={blurOnEscape}
            className="h-8 cursor-pointer rounded-md border border-[#262C36] bg-[#0D0F12] px-2 text-[13px] text-[#F1F5F9] outline-none transition-colors hover:border-[#475569]"
            style={{ outlineColor: accent }}
          >
            {!isPreset && <option value="__custom__">{instrument.name} (eigene)</option>}
            {INSTRUMENT_PRESETS.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.name}
                {preset.id === instrument.id && modified ? ' (angepasst)' : ''}
              </option>
            ))}
          </select>
        </label>

        <p className="text-xs leading-relaxed text-[#94A3B8]">{instrument.description}</p>

        <div className="rounded-lg border border-[#262C36] bg-[#0D0F12] px-2 pt-1.5 pb-1">
          <div className="flex items-baseline justify-between px-1 text-[10px] text-[#94A3B8]">
            <span>
              Obertöne · {instrument.envelopeType === 'percussive' ? 'perkussiv' : 'gehalten'}
            </span>
            <span className="num">
              {instrument.partials.length} · {formatRatio(minR)}× – {formatRatio(maxR)}×
            </span>
          </div>
          <MiniSpectrum instrument={instrument} accent={accent} />
        </div>

        <button
          type="button"
          onClick={() => setEditorOpen((open) => !open)}
          aria-expanded={editorOpen}
          aria-controls={editorId}
          className="-my-1 flex items-center gap-1.5 self-start rounded-md px-1 py-1 text-[11px] font-medium text-[#94A3B8] transition-colors hover:text-[#F1F5F9]"
        >
          <span
            className="inline-block text-[9px] transition-transform duration-150"
            style={{ transform: editorOpen ? 'rotate(0deg)' : 'rotate(-90deg)', color: accent }}
            aria-hidden="true"
          >
            ▼
          </span>
          Obertöne bearbeiten
        </button>

        {editorOpen && (
          <div id={editorId}>
            <PartialEditor
              instrument={instrument}
              accent={accent}
              slotKey={key}
              modified={modified}
              onChange={onChange}
            />
          </div>
        )}
      </div>
    </section>
  );
}

export default function InstrumentPanel({
  instrumentA,
  instrumentB,
  instrumentC,
  onInstrumentAChange,
  onInstrumentBChange,
  onInstrumentCChange,
  baseFreq,
}: InstrumentPanelProps) {
  const slots: InstrumentSlot[] = [
    {
      key: 'A',
      title: 'Instrument A',
      role: 'Grundton / Bordun',
      accent: INSTRUMENT_ACCENTS.A,
      instrument: instrumentA,
      onChange: onInstrumentAChange,
    },
    {
      key: 'B',
      title: 'Instrument B',
      role: 'Melodie / Intervall',
      accent: INSTRUMENT_ACCENTS.B,
      instrument: instrumentB,
      onChange: onInstrumentBChange,
    },
  ];
  if (instrumentC) {
    slots.push({
      key: 'C',
      title: 'Instrument C',
      role: 'Akkord-Stimme',
      accent: INSTRUMENT_ACCENTS.C,
      instrument: instrumentC,
      onChange: onInstrumentCChange,
      onRemove: () => onInstrumentCChange(null),
    });
  }

  return (
    <div className="flex flex-col gap-3 p-4">
      <div className="flex items-baseline justify-between">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
          Instrumente
        </h2>
        <span className="text-[11px] text-[#475569]">Klangfarbe bestimmt die Skala</span>
      </div>
      {slots.map((slot) => (
        <InstrumentCard key={slot.key} slot={slot} baseFreq={baseFreq} />
      ))}
      {!instrumentC && (
        <button
          type="button"
          onClick={() => onInstrumentCChange(cloneInstrument(INSTRUMENT_PRESETS[2]))}
          className="flex shrink-0 flex-col items-start gap-0.5 rounded-xl border border-dashed px-4 py-3 text-left transition-colors hover:bg-[#A78BFA]/10"
          style={{ borderColor: `${INSTRUMENT_ACCENTS.C}66` }}
        >
          <span className="text-[13px] font-semibold" style={{ color: INSTRUMENT_ACCENTS.C }}>
            + 3. Instrument (Akkord-Stimme)
          </span>
          <span className="text-[11px] text-[#94A3B8]">
            Eigene Klangfarbe für die dritte Akkordstimme – Dreiklänge werden zu A + B + C.
          </span>
        </button>
      )}
    </div>
  );
}
