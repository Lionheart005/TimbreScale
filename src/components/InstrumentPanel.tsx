import type { ReactNode } from 'react';
import type { InstrumentProfile } from '../types/music';
import { INSTRUMENT_PRESETS, getPresetById } from '../data/presets';
import { synthEngine } from '../audio/synthEngine';

/** Tiefe Kopie eines Presets, damit spätere Oberton-Edits (M4) nie das Original verändern. */
export function cloneInstrument(profile: InstrumentProfile): InstrumentProfile {
  return { ...profile, partials: profile.partials.map((p) => ({ ...p })) };
}

/** Rollen-Konfiguration einer Instrumenten-Karte (erweiterbar um Instrument C in M4). */
interface InstrumentSlot {
  key: 'A' | 'B';
  title: string;
  role: string;
  accent: string;
  instrument: InstrumentProfile;
  onChange: (profile: InstrumentProfile) => void;
}

interface InstrumentPanelProps {
  instrumentA: InstrumentProfile;
  instrumentB: InstrumentProfile;
  onInstrumentAChange: (profile: InstrumentProfile) => void;
  onInstrumentBChange: (profile: InstrumentProfile) => void;
  baseFreq: number;
}

const formatRatio = (ratio: number): string => ratio.toFixed(ratio >= 10 ? 1 : 2).replace('.', ',');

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

function InstrumentCard({
  slot,
  baseFreq,
  children,
}: {
  slot: InstrumentSlot;
  baseFreq: number;
  /** Platz für den aufklappbaren Oberton-Editor (M4). */
  children?: ReactNode;
}) {
  const { key, title, role, accent, instrument, onChange } = slot;
  const isPreset = getPresetById(instrument.id) !== undefined;
  const ratios = instrument.partials.map((p) => p.ratio);
  const minR = Math.min(...ratios);
  const maxR = Math.max(...ratios);

  return (
    <section
      className="relative overflow-hidden rounded-xl border border-[#262C36] bg-[#161A20]"
      aria-label={`Instrument ${key}`}
    >
      <div className="absolute inset-y-0 left-0 w-[3px]" style={{ backgroundColor: accent }} />
      <div className="flex flex-col gap-3 p-4 pl-5">
        <header className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2">
            <span
              className="num flex h-6 w-6 items-center justify-center rounded-md text-xs font-semibold text-[#0D0F12]"
              style={{ backgroundColor: accent }}
            >
              {key}
            </span>
            <div className="leading-tight">
              <h2 className="text-[13px] font-semibold text-[#F1F5F9]">{title}</h2>
              <p className="text-[11px] text-[#94A3B8]">{role}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => synthEngine.playNote(instrument, baseFreq)}
            className="h-7 shrink-0 rounded-md border px-2.5 text-xs font-medium transition-colors hover:bg-white/5"
            style={{ borderColor: `${accent}66`, color: accent }}
            title={`${instrument.name} auf dem Grundton anhören`}
          >
            ▶ Anhören
          </button>
        </header>

        <label className="flex flex-col gap-1">
          <span className="text-[11px] uppercase tracking-wider text-[#94A3B8]">Klangfarbe</span>
          <select
            value={isPreset ? instrument.id : '__custom__'}
            onChange={(e) => {
              const preset = getPresetById(e.target.value);
              if (preset) onChange(cloneInstrument(preset));
            }}
            className="h-8 cursor-pointer rounded-md border border-[#262C36] bg-[#0D0F12] px-2 text-[13px] text-[#F1F5F9] outline-none transition-colors hover:border-[#475569]"
            style={{ outlineColor: accent }}
          >
            {!isPreset && <option value="__custom__">{instrument.name} (eigene)</option>}
            {INSTRUMENT_PRESETS.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.name}
              </option>
            ))}
          </select>
        </label>

        <p className="text-xs leading-relaxed text-[#94A3B8]">{instrument.description}</p>

        <div className="rounded-lg border border-[#262C36] bg-[#0D0F12] px-2 pt-1.5 pb-1">
          <div className="flex items-baseline justify-between px-1 text-[10px] text-[#94A3B8]">
            <span>Obertöne</span>
            <span className="num">
              {instrument.partials.length} · {formatRatio(minR)}× – {formatRatio(maxR)}×
            </span>
          </div>
          <MiniSpectrum instrument={instrument} accent={accent} />
        </div>

        {children}
      </div>
    </section>
  );
}

export default function InstrumentPanel({
  instrumentA,
  instrumentB,
  onInstrumentAChange,
  onInstrumentBChange,
  baseFreq,
}: InstrumentPanelProps) {
  const slots: InstrumentSlot[] = [
    {
      key: 'A',
      title: 'Instrument A',
      role: 'Grundton / Bordun',
      accent: '#38BDF8',
      instrument: instrumentA,
      onChange: onInstrumentAChange,
    },
    {
      key: 'B',
      title: 'Instrument B',
      role: 'Melodie / Intervall',
      accent: '#F59E0B',
      instrument: instrumentB,
      onChange: onInstrumentBChange,
    },
  ];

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
      {/* M4: Oberton-Editor (als children der Karten) und „+ 3. Instrument“-Button folgen hier. */}
    </div>
  );
}
