import type { DissonancePoint, Partial, ScaleDegree } from '../types/music';
import { findNearestWesternInterval } from '../data/presets';
import { intervalDissonance, ratioToCents } from './dissonance';

export interface ScaleExtractionOptions {
  /** Relativer Prominenz-Schwellwert in [0, 1], bezogen auf (maxD − minD). Default 0.025. */
  minProminence?: number;
  /** Mindestabstand zweier Stufen in Cents (Default 25). */
  minSpacingCents?: number;
  /** Maximale Anzahl Stufen (Default 14, nach Prominenz priorisiert). */
  maxDegrees?: number;
}

export const DEFAULT_MIN_PROMINENCE = 0.025;
export const DEFAULT_MIN_SPACING_CENTS = 25;
export const DEFAULT_MAX_DEGREES = 14;

/** Unisono-Rand: Minima darunter werden ignoriert (1/1 ist immer implizit der Grundton). */
const UNISON_GUARD_CENTS = 50;
const GOLDEN_SECTION_ITERATIONS = 16;
const INV_PHI = (Math.sqrt(5) - 1) / 2;

interface RefinedMinimum {
  index: number;
  ratio: number;
  dissonance: number;
  prominence: number;
}

/**
 * Verfeinert ein Kurven-Minimum im Intervall [lo, hi].
 * Plomp-Levelt-Minima sind spitze V-Knicke (|Δf|) – daher werden zuerst die exakten
 * Teilton-Quotienten geprüft und zusätzlich eine Goldener-Schnitt-Suche ausgeführt.
 */
function refineMinimum(
  evaluate: (ratio: number) => number,
  coincidences: number[],
  lo: number,
  hi: number,
  startRatio: number,
  startDissonance: number,
): { ratio: number; dissonance: number } {
  let bestRatio = startRatio;
  let bestDissonance = startDissonance;
  const consider = (ratio: number, dissonance: number) => {
    if (dissonance < bestDissonance) {
      bestDissonance = dissonance;
      bestRatio = ratio;
    }
  };

  // 1. Exakte Teilton-Koinzidenzen pA / pB im Klammerintervall.
  for (const q of coincidences) {
    if (q >= lo && q <= hi) consider(q, evaluate(q));
  }

  // 2. Goldener-Schnitt-Suche.
  let a = lo;
  let b = hi;
  let c = b - INV_PHI * (b - a);
  let d = a + INV_PHI * (b - a);
  let fc = evaluate(c);
  let fd = evaluate(d);
  for (let k = 0; k < GOLDEN_SECTION_ITERATIONS; k++) {
    if (fc < fd) {
      b = d;
      d = c;
      fd = fc;
      c = b - INV_PHI * (b - a);
      fc = evaluate(c);
    } else {
      a = c;
      c = d;
      fc = fd;
      d = a + INV_PHI * (b - a);
      fd = evaluate(d);
    }
  }
  consider(c, fc);
  consider(d, fd);

  return { ratio: bestRatio, dissonance: bestDissonance };
}

/** Alle exakten Quotienten pA.ratio / pB.ratio aktiver Teiltöne (sortiert, eindeutig). */
function partialCoincidences(partialsA: Partial[], partialsB: Partial[]): number[] {
  const activeA = partialsA.filter((p) => p.amplitude > 0 && p.ratio > 0);
  const activeB = partialsB.filter((p) => p.amplitude > 0 && p.ratio > 0);
  const set = new Set<number>();
  for (const pa of activeA) {
    for (const pb of activeB) set.add(pa.ratio / pb.ratio);
  }
  return [...set].sort((x, y) => x - y);
}

/**
 * Topologische 1D-Prominenz eines Minimums: höchste Barriere bis zum nächsten tieferen Punkt
 * (bzw. Kurvenrand) auf jeder Seite; die niedrigere der beiden Barrieren bestimmt die Tiefe.
 */
function barrierHeights(curve: DissonancePoint[], index: number, value: number): { left: number; right: number } {
  let left = curve[index].dissonance;
  for (let j = index - 1; j >= 0; j--) {
    const d = curve[j].dissonance;
    if (d < value) break;
    if (d > left) left = d;
  }
  let right = curve[index].dissonance;
  for (let j = index + 1; j < curve.length; j++) {
    const d = curve[j].dissonance;
    if (d < value) break;
    if (d > right) right = d;
  }
  return { left, right };
}

/**
 * Extrahiert Skalenstufen („Ruhetöne“) als prominente lokale Minima der Dissonanzkurve.
 * Unisono (1/1) wird nicht zurückgegeben – es ist immer implizit der Grundton.
 */
export function extractScale(
  curve: DissonancePoint[],
  partialsA: Partial[],
  partialsB: Partial[],
  baseFreq: number,
  options: ScaleExtractionOptions = {},
): ScaleDegree[] {
  const minProminence = options.minProminence ?? DEFAULT_MIN_PROMINENCE;
  const minSpacingCents = options.minSpacingCents ?? DEFAULT_MIN_SPACING_CENTS;
  const maxDegrees = options.maxDegrees ?? DEFAULT_MAX_DEGREES;

  if (curve.length < 3) return [];

  let minD = Number.POSITIVE_INFINITY;
  let maxD = Number.NEGATIVE_INFINITY;
  for (const point of curve) {
    if (!Number.isFinite(point.dissonance)) return [];
    if (point.dissonance < minD) minD = point.dissonance;
    if (point.dissonance > maxD) maxD = point.dissonance;
  }
  const range = maxD - minD;
  if (!(range > 1e-9)) return [];

  const evaluate = (ratio: number) => intervalDissonance(partialsA, partialsB, baseFreq, ratio);
  const coincidences = partialCoincidences(partialsA, partialsB);

  // 1. Lokale Minima finden + Cusp-Verfeinerung + Prominenz.
  const minima: RefinedMinimum[] = [];
  for (let i = 1; i < curve.length - 1; i++) {
    const prev = curve[i - 1];
    const cur = curve[i];
    const next = curve[i + 1];
    if (!(cur.dissonance < prev.dissonance && cur.dissonance <= next.dissonance)) continue;
    if (cur.cents < UNISON_GUARD_CENTS) continue;

    const refined = refineMinimum(evaluate, coincidences, prev.ratio, next.ratio, cur.ratio, cur.dissonance);
    const { left, right } = barrierHeights(curve, i, refined.dissonance);
    const prominence = Math.min(1, Math.max(0, (Math.min(left, right) - refined.dissonance) / range));
    minima.push({ index: i, ratio: refined.ratio, dissonance: refined.dissonance, prominence });
  }

  // 2. Prominenz-Filter.
  const prominent = minima.filter((m) => m.prominence >= minProminence);

  // 3. Duplikate (zu eng) entfernen + auf maxDegrees begrenzen – Priorität: Prominenz, dann Tiefe.
  prominent.sort((x, y) => y.prominence - x.prominence || x.dissonance - y.dissonance);
  const accepted: RefinedMinimum[] = [];
  for (const candidate of prominent) {
    if (accepted.length >= maxDegrees) break;
    const candidateCents = ratioToCents(candidate.ratio);
    const tooClose = accepted.some((a) => Math.abs(ratioToCents(a.ratio) - candidateCents) < minSpacingCents);
    if (!tooClose) accepted.push(candidate);
  }

  // 4. Aufsteigend sortieren + westliche Orientierung ergänzen.
  return accepted
    .sort((x, y) => x.ratio - y.ratio)
    .map((m) => {
      const cents = ratioToCents(m.ratio);
      const nearest = findNearestWesternInterval(cents);
      return {
        ratio: m.ratio,
        cents,
        dissonance: m.dissonance,
        prominence: m.prominence,
        nearestInterval: nearest.name,
        deviationCents: nearest.deviationCents,
      };
    });
}
