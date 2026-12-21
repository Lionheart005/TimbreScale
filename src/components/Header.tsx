import type { RootNote } from '../types/music';
import { ROOT_NOTES } from '../data/presets';

interface HeaderProps {
  rootNote: RootNote;
  onRootNoteChange: (note: RootNote) => void;
  droneEnabled: boolean;
  onDroneToggle: () => void;
  /** Name von Instrument A (klingt als Bordun). */
  droneInstrumentName: string;
  /** Anzahl der Stufen (inkl. Periode), die in der `.scl`-Datei landen. */
  scaleNoteCount: number;
  onExportScala: () => void;
}

/** Kleines Wellen-Logo (Grundton-Cyan → Intervall-Bernstein). */
function LogoMark() {
  return (
    <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true" className="shrink-0">
      <defs>
        <linearGradient id="ts-logo-grad" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#38BDF8" />
          <stop offset="100%" stopColor="#F59E0B" />
        </linearGradient>
      </defs>
      <rect x="0.5" y="0.5" width="27" height="27" rx="7" fill="#161A20" stroke="#262C36" />
      <path
        d="M4 16 C 7 6, 9 6, 11 14 S 15 22, 17 13 S 21 6, 24 12"
        fill="none"
        stroke="url(#ts-logo-grad)"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <circle cx="17.2" cy="13.4" r="2" fill="#34D399" />
    </svg>
  );
}

export default function Header({
  rootNote,
  onRootNoteChange,
  droneEnabled,
  onDroneToggle,
  droneInstrumentName,
  scaleNoteCount,
  onExportScala,
}: HeaderProps) {
  return (
    <header className="flex h-14 shrink-0 items-center gap-6 border-b border-[#262C36] bg-[#0D0F12] px-4">
      {/* Links: Logo & Titel */}
      <div className="flex min-w-0 items-center gap-2.5">
        <LogoMark />
        <div className="min-w-0 leading-tight">
          <h1 className="text-[15px] font-semibold tracking-tight text-[#F1F5F9]">TimbreScale</h1>
          <p className="hidden truncate text-[11px] text-[#94A3B8] lg:block">
            Klangfarbe trifft Harmonik
          </p>
        </div>
      </div>

      {/* Mitte: Grundton & Bordun */}
      <div className="flex flex-1 items-center justify-center gap-3">
        <label className="flex items-center gap-2 text-xs text-[#94A3B8]">
          <span>Grundton</span>
          <select
            value={rootNote.name}
            onChange={(e) => {
              const note = ROOT_NOTES.find((n) => n.name === e.target.value);
              if (note) onRootNoteChange(note);
              e.currentTarget.blur();
            }}
            className="num h-8 cursor-pointer rounded-md border border-[#262C36] bg-[#161A20] px-2 text-[13px] text-[#F1F5F9] outline-none transition-colors hover:border-[#38BDF8]/50 focus-visible:border-[#38BDF8]"
          >
            {ROOT_NOTES.map((note) => (
              <option key={note.name} value={note.name}>
                {note.name} ({Math.round(note.frequency)} Hz)
              </option>
            ))}
          </select>
        </label>

        <button
          type="button"
          onClick={onDroneToggle}
          aria-pressed={droneEnabled}
          title={`Bordun: ${droneInstrumentName} (Instrument A) klingt leise auf dem Grundton weiter`}
          className={`group flex h-8 items-center gap-2 rounded-md border px-3 text-[13px] font-medium transition-all ${
            droneEnabled
              ? 'border-[#38BDF8]/60 bg-[#38BDF8]/10 text-[#F1F5F9] shadow-[0_0_14px_-4px_#38BDF8]'
              : 'border-[#262C36] bg-[#161A20] text-[#94A3B8] hover:border-[#38BDF8]/40 hover:text-[#F1F5F9]'
          }`}
        >
          <span
            aria-hidden="true"
            className={`h-2 w-2 rounded-full transition-all ${
              droneEnabled ? 'bg-[#38BDF8] shadow-[0_0_8px_2px_#38BDF8]' : 'bg-[#334155]'
            }`}
          />
          <span>{droneEnabled ? 'Bordun an' : 'Bordun aus'}</span>
          <span className="hidden text-[11px] font-normal text-[#94A3B8] xl:inline">
            · Instrument A
          </span>
        </button>
      </div>

      {/* Rechts: Export */}
      <button
        type="button"
        onClick={onExportScala}
        title="Gefundene Ruhetöne als Scala-Stimmung (.scl) herunterladen"
        className="flex h-8 items-center gap-2 rounded-md border border-[#262C36] bg-[#161A20] px-3 text-[13px] font-medium text-[#F1F5F9] transition-colors hover:border-[#34D399]/60 hover:bg-[#34D399]/10"
      >
        <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
          <path
            d="M8 2v8m0 0L4.5 6.5M8 10l3.5-3.5M3 13h10"
            fill="none"
            stroke="#34D399"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        <span>.scl exportieren</span>
        <span className="num rounded bg-[#0D0F12] px-1.5 py-0.5 text-[11px] text-[#94A3B8]">
          {scaleNoteCount}
        </span>
      </button>
    </header>
  );
}
