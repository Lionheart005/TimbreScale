import type { InstrumentProfile, Partial, RootNote, WesternReference } from '../types/music';
import { ratioToCents } from '../math/dissonance';

/** Rundet auf 4 Nachkommastellen (für lesbare, stabile Preset-Amplituden). */
const round4 = (x: number): number => Math.round(x * 10_000) / 10_000;

/** Baut Teiltöne aus Verhältnissen und einem Potenzgesetz-Roll-off 1 / k^exponent. */
function rollOff(ratios: number[], exponent: number): Partial[] {
  return ratios.map((ratio, index) => ({
    ratio,
    amplitude: round4(1 / Math.pow(index + 1, exponent)),
  }));
}

/** Vordefinierte Klangfarben (je 6–8 Teiltöne, Amplituden in [0, 1]). */
export const INSTRUMENT_PRESETS: InstrumentProfile[] = [
  {
    id: 'voice-string',
    name: 'Stimme / Saite',
    description: 'Harmonische Obertonreihe 1–8 mit natürlichem Roll-off – Grundlage westlicher Harmonik.',
    envelopeType: 'sustained',
    partials: rollOff([1, 2, 3, 4, 5, 6, 7, 8], 0.85),
  },
  {
    id: 'metallophone',
    name: 'Metallophon / Stab',
    description: 'Idealer frei schwingender Stab – stark inharmonische Teiltöne (1 : 2,756 : 5,404 …).',
    envelopeType: 'percussive',
    partials: [
      { ratio: 1.0, amplitude: 1.0 },
      { ratio: 2.756, amplitude: 0.62 },
      { ratio: 5.404, amplitude: 0.4 },
      { ratio: 8.933, amplitude: 0.25 },
      { ratio: 13.344, amplitude: 0.15 },
      { ratio: 18.64, amplitude: 0.09 },
    ],
  },
  {
    id: 'bell',
    name: 'Glocke',
    description: 'Inharmonisches Glockenspektrum mit charakteristischer kleiner Terz (2,4) über der Oktave.',
    envelopeType: 'percussive',
    partials: [
      { ratio: 1.0, amplitude: 1.0 },
      { ratio: 2.0, amplitude: 0.8 },
      { ratio: 2.4, amplitude: 0.65 },
      { ratio: 3.0, amplitude: 0.5 },
      { ratio: 4.0, amplitude: 0.38 },
      { ratio: 5.4, amplitude: 0.26 },
      { ratio: 6.8, amplitude: 0.16 },
    ],
  },
  {
    id: 'marimba',
    name: 'Holz-Marimba',
    description: 'Gestimmter Holzstab – kräftiger Grundton, Obertöne nahe 4:1 und 9,2:1, schnell abklingend.',
    envelopeType: 'percussive',
    partials: [
      { ratio: 1.0, amplitude: 1.0 },
      { ratio: 3.98, amplitude: 0.5 },
      { ratio: 9.2, amplitude: 0.26 },
      { ratio: 14.5, amplitude: 0.13 },
      { ratio: 20.1, amplitude: 0.07 },
      { ratio: 26.8, amplitude: 0.04 },
    ],
  },
  {
    id: 'stretched-synth',
    name: 'Gestreckter Synth',
    description: 'Gestrecktes Spektrum k^1,08 mit Pseudo-Oktave ≈ 2,1 – verschiebt alle Ruhetöne nach oben.',
    envelopeType: 'sustained',
    partials: rollOff([1.0, 2.1, 3.24, 4.41, 5.61, 6.83, 8.08], 0.85),
  },
  {
    id: 'clarinet',
    name: 'Klarinette / Rohrblatt',
    description: 'Zylindrische Röhre – überwiegend ungerade Harmonische (1, 3, 5, 7 …), hohler Klang.',
    envelopeType: 'sustained',
    partials: rollOff([1, 3, 5, 7, 9, 11], 0.8),
  },
];

/** Liefert ein Preset per ID (oder `undefined`). */
export function getPresetById(id: string): InstrumentProfile | undefined {
  return INSTRUMENT_PRESETS.find((preset) => preset.id === id);
}

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;

/** Gleichstufige Frequenz einer MIDI-Note (A4 = 440 Hz). */
export function midiToFrequency(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/** Chromatische Grundtöne von C3 (MIDI 48) bis C5 (MIDI 72). */
export const ROOT_NOTES: RootNote[] = Array.from({ length: 72 - 48 + 1 }, (_, i) => {
  const midi = 48 + i;
  const name = `${NOTE_NAMES[midi % 12]}${Math.floor(midi / 12) - 1}`;
  return { name, frequency: midiToFrequency(midi), midi };
});

/** Standard-Grundton C4 ≈ 261.6256 Hz. */
export const DEFAULT_ROOT_NOTE: RootNote = ROOT_NOTES.find((note) => note.name === 'C4') as RootNote;

const ref = (name: string, shortName: string, ratio: number): WesternReference => ({
  name,
  shortName,
  ratio,
  cents: ratioToCents(ratio),
});

/** Referenzlinien für die Konsonanzkurve (reine Stimmung). */
export const WESTERN_REFERENCES: WesternReference[] = [
  ref('kl. Terz', 'm3', 6 / 5),
  ref('gr. Terz', 'M3', 5 / 4),
  ref('Quarte', 'P4', 4 / 3),
  ref('Tritonus', 'TT', 45 / 32),
  ref('Quinte', 'P5', 3 / 2),
  ref('kl. Sexte', 'm6', 8 / 5),
  ref('gr. Sexte', 'M6', 5 / 3),
  ref('Oktave', 'P8', 2 / 1),
];

/** Vollständige Intervall-Tabelle (reine Stimmung) von Unisono bis über die Oktave. */
export const ALL_WESTERN_INTERVALS: WesternReference[] = [
  ref('Unisono', 'P1', 1),
  ref('kl. Sekunde', 'm2', 16 / 15),
  ref('gr. Sekunde', 'M2', 9 / 8),
  ref('kl. Terz', 'm3', 6 / 5),
  ref('gr. Terz', 'M3', 5 / 4),
  ref('Quarte', 'P4', 4 / 3),
  ref('Tritonus', 'TT', 45 / 32),
  ref('Quinte', 'P5', 3 / 2),
  ref('kl. Sexte', 'm6', 8 / 5),
  ref('gr. Sexte', 'M6', 5 / 3),
  ref('kl. Septime', 'm7', 16 / 9),
  ref('gr. Septime', 'M7', 15 / 8),
  ref('Oktave', 'P8', 2 / 1),
  ref('kl. None', 'm9', 32 / 15),
  ref('gr. None', 'M9', 9 / 4),
  ref('kl. Dezime', 'm10', 12 / 5),
];

/**
 * Findet das nächstgelegene westliche Intervall zu einem Cent-Wert.
 * `deviationCents` ist vorzeichenbehaftet: positiv = höher als die Referenz.
 */
export function findNearestWesternInterval(cents: number): {
  name: string;
  shortName: string;
  deviationCents: number;
} {
  let best = ALL_WESTERN_INTERVALS[0];
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const interval of ALL_WESTERN_INTERVALS) {
    const distance = Math.abs(cents - interval.cents);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = interval;
    }
  }
  return { name: best.name, shortName: best.shortName, deviationCents: cents - best.cents };
}
