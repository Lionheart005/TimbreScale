import type { ChordSuggestion, Partial, ScaleDegree } from '../types/music';
import { findNearestWesternInterval } from '../data/presets';
import { computeDissonanceCurve, ratioToCents, triadDissonance } from './dissonance';
import { extractScale } from './scaleExtractor';

export interface ChordFinderOptions {
  /** Anzahl zurückgegebener Dreiklänge (Default 5). */
  limit?: number;
  /** Mindestabstand der Stimmen B und C in Cents (Default 150). */
  minVoiceSeparationCents?: number;
}

/** Toleranz für die Erkennung trivialer Oktav-/Pseudo-Oktav-Verdopplungen. */
const OCTAVE_TOLERANCE_CENTS = 25;
/** Bereich, in dem ein Teilton als (Pseudo-)Oktave des Grundtons gilt. */
const PSEUDO_OCTAVE_MIN_CENTS = 1050;
const PSEUDO_OCTAVE_MAX_CENTS = 1404;

interface Candidate {
  rB: number;
  rC: number;
  degreeB: ScaleDegree;
  degreeC: ScaleDegree;
  dissonance: number;
  octaveDoubling: boolean;
}

/** Oktave (1200 ct) plus die eigenen (Pseudo-)Oktav-Teiltöne der beteiligten Spektren, z. B. 2,1 beim gestreckten Synth. */
function octaveTargets(...spectra: Partial[][]): number[] {
  const targets = [1200];
  for (const partials of spectra) {
    for (const p of partials) {
      if (p.amplitude <= 0 || p.ratio <= 0) continue;
      const cents = ratioToCents(p.ratio);
      if (cents >= PSEUDO_OCTAVE_MIN_CENTS && cents <= PSEUDO_OCTAVE_MAX_CENTS) targets.push(cents);
    }
  }
  return targets;
}

function isOctaveDoubling(centsB: number, centsC: number, targets: number[]): boolean {
  const near = (value: number) => targets.some((t) => Math.abs(value - t) < OCTAVE_TOLERANCE_CENTS);
  return near(centsB) || near(centsC) || near(Math.abs(centsC - centsB));
}

function shortLabel(degree: ScaleDegree): string {
  const nearest = findNearestWesternInterval(degree.cents);
  const rounded = Math.round(degree.deviationCents);
  if (Math.abs(rounded) < 1) return nearest.shortName;
  return `${nearest.shortName}${rounded > 0 ? '+' : ''}${rounded}`;
}

function chordLabel(degreeB: ScaleDegree, degreeC: ScaleDegree): string {
  const [low, high] = degreeB.cents <= degreeC.cents ? [degreeB, degreeC] : [degreeC, degreeB];
  return `≈ ${low.nearestInterval} + ${high.nearestInterval} (${shortLabel(low)} / ${shortLabel(high)})`;
}

/**
 * Sucht die konsonantesten Dreiklänge: A auf dem Grundton (1/1), B und C auf Skalenstufen.
 *
 * - Symmetrisch (`partialsC === null`): Stimme C = Instrument B, Paare rB < rC aus `degreesAB`.
 * - Asymmetrisch: Stimme C nutzt eigene A–C-Stufen (`degreesAC` oder intern berechnet),
 *   beide Ordnungen (rC < rB und rC > rB) sind erlaubt.
 * - Triviale Oktav-Verdopplungen werden depriorisiert, solange genug echte Dreiklänge existieren.
 */
export function findBestChords(
  partialsA: Partial[],
  partialsB: Partial[],
  partialsC: Partial[] | null,
  baseFreq: number,
  degreesAB: ScaleDegree[],
  degreesAC?: ScaleDegree[],
  options: ChordFinderOptions = {},
): ChordSuggestion[] {
  const limit = Math.max(0, Math.floor(options.limit ?? 5));
  const minSeparation = options.minVoiceSeparationCents ?? 150;
  if (limit === 0 || degreesAB.length === 0) return [];

  const symmetric = partialsC === null;
  const voiceC = partialsC ?? partialsB;
  const sameSpectrumBC =
    symmetric ||
    (partialsB.length === voiceC.length &&
      partialsB.every(
        (p, idx) =>
          Math.abs(p.ratio - voiceC[idx].ratio) < 1e-9 &&
          Math.abs(p.amplitude - voiceC[idx].amplitude) < 1e-9,
      ));

  let candidatesC: ScaleDegree[];
  if (sameSpectrumBC) {
    candidatesC = degreesAB;
  } else if (degreesAC) {
    candidatesC = degreesAC;
  } else {
    const curveAC = computeDissonanceCurve(partialsA, voiceC, baseFreq);
    candidatesC = extractScale(curveAC, partialsA, voiceC, baseFreq);
  }
  if (candidatesC.length === 0) return [];

  const targets = octaveTargets(partialsA, partialsB, voiceC);
  const candidates: Candidate[] = [];
  const seen = new Set<string>();

  for (const degreeB of degreesAB) {
    for (const degreeC of candidatesC) {
      const rB = degreeB.ratio;
      const rC = degreeC.ratio;
      const centsB = ratioToCents(rB);
      const centsC = ratioToCents(rC);
      if (sameSpectrumBC) {
        if (!(rB < rC) || centsC - centsB < minSeparation) continue;
      } else if (Math.abs(centsC - centsB) < minSeparation) {
        continue;
      }
      const key = `${rB.toFixed(6)}|${rC.toFixed(6)}`;
      if (seen.has(key)) continue;
      seen.add(key);

      const dissonance = triadDissonance(partialsA, partialsB, voiceC, baseFreq, rB, rC);
      if (!Number.isFinite(dissonance)) continue;
      candidates.push({
        rB,
        rC,
        degreeB,
        degreeC,
        dissonance,
        octaveDoubling: isOctaveDoubling(centsB, centsC, targets),
      });
    }
  }
  if (candidates.length === 0) return [];

  let best = Number.POSITIVE_INFINITY;
  let worst = Number.NEGATIVE_INFINITY;
  for (const c of candidates) {
    if (c.dissonance < best) best = c.dissonance;
    if (c.dissonance > worst) worst = c.dissonance;
  }
  const span = worst - best;

  const byDissonance = (x: Candidate, y: Candidate) => x.dissonance - y.dissonance || x.rB - y.rB || x.rC - y.rC;
  const genuine = candidates.filter((c) => !c.octaveDoubling).sort(byDissonance);
  const doublings = candidates.filter((c) => c.octaveDoubling).sort(byDissonance);
  // Echte Dreiklänge zuerst; Oktav-Verdopplungen füllen nur auf, falls zu wenige existieren.
  const selected = [...genuine, ...doublings].slice(0, limit).sort(byDissonance);

  const instruments: ChordSuggestion['instruments'] = ['A', 'B', symmetric ? 'B' : 'C'];
  return selected.map((c) => {
    const consonanceScore = span > 1e-12 ? Math.round(((worst - c.dissonance) / span) * 1000) / 10 : 100;
    return {
      id: `${instruments[2]}-${c.rB.toFixed(5)}-${c.rC.toFixed(5)}`,
      ratios: [1, c.rB, c.rC],
      cents: [0, ratioToCents(c.rB), ratioToCents(c.rC)],
      dissonance: c.dissonance,
      consonanceScore,
      label: chordLabel(c.degreeB, c.degreeC),
      instruments: [...instruments],
    };
  });
}
