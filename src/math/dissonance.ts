import type { DissonancePoint, Partial } from '../types/music';

/** Ein konkreter Sinuston (Frequenz in Hz + Amplitude). */
export interface Tone {
  freq: number;
  amp: number;
}

/** Frequenzverhältnis → Cents (1200 · log2 ratio). */
export function ratioToCents(ratio: number): number {
  return 1200 * Math.log2(ratio);
}

/** Cents → Frequenzverhältnis (2^(cents / 1200)). */
export function centsToRatio(cents: number): number {
  return Math.pow(2, cents / 1200);
}

/**
 * Plomp-Levelt-Rauigkeit zweier Sinustöne nach Sethares.
 * Maximum bei ca. 25 % der kritischen Bandbreite, 0 bei Unisono.
 */
export function pairDissonance(f1: number, f2: number, a1: number, a2: number): number {
  if (a1 <= 0 || a2 <= 0 || f1 <= 0 || f2 <= 0) return 0;
  const fMin = Math.min(f1, f2);
  const df = Math.abs(f2 - f1);
  if (df === 0) return 0;
  const s = 0.24 / (0.0207 * fMin + 18.96);
  return Math.min(a1, a2) * 5 * (Math.exp(-3.51 * s * df) - Math.exp(-5.75 * s * df));
}

/** Gesamtdissonanz eines Spektrums: Summe über alle ungeordneten Paare i < j. */
export function spectrumDissonance(tones: Tone[]): number {
  let total = 0;
  for (let i = 0; i < tones.length; i++) {
    const ti = tones[i];
    for (let j = i + 1; j < tones.length; j++) {
      const tj = tones[j];
      total += pairDissonance(ti.freq, tj.freq, ti.amp, tj.amp);
    }
  }
  return total;
}

/** Wandelt ein Teiltonspektrum bei Grundfrequenz `fundamental` in Sinustöne um (inaktive Teiltöne gefiltert). */
export function partialsToTones(partials: Partial[], fundamental: number): Tone[] {
  const tones: Tone[] = [];
  for (const p of partials) {
    if (p.amplitude > 0 && p.ratio > 0) {
      tones.push({ freq: fundamental * p.ratio, amp: p.amplitude });
    }
  }
  return tones;
}

/** Dissonanz von Instrument A (bei `baseFreq`) und Instrument B (bei `baseFreq · ratio`). */
export function intervalDissonance(
  partialsA: Partial[],
  partialsB: Partial[],
  baseFreq: number,
  ratio: number,
): number {
  return spectrumDissonance([
    ...partialsToTones(partialsA, baseFreq),
    ...partialsToTones(partialsB, baseFreq * ratio),
  ]);
}

/** Dissonanz eines Dreiklangs: A bei `baseFreq`, B bei `baseFreq · ratioB`, C bei `baseFreq · ratioC`. */
export function triadDissonance(
  partialsA: Partial[],
  partialsB: Partial[],
  partialsC: Partial[],
  baseFreq: number,
  ratioB: number,
  ratioC: number,
): number {
  return spectrumDissonance([
    ...partialsToTones(partialsA, baseFreq),
    ...partialsToTones(partialsB, baseFreq * ratioB),
    ...partialsToTones(partialsC, baseFreq * ratioC),
  ]);
}

export interface DissonanceCurveOptions {
  /** Anzahl Stützstellen (Default 600). */
  steps?: number;
  /** Kleinster Intervallfaktor (Default 1.0). */
  minRatio?: number;
  /** Größter Intervallfaktor (Default 2.25 – etwas über die Oktave für Pseudo-Oktaven). */
  maxRatio?: number;
}

/**
 * Berechnet die Dissonanzkurve D(α) zwischen Instrument A und B.
 * Die Stützstellen liegen gleichmäßig in Cents (logarithmisches Grid).
 */
export function computeDissonanceCurve(
  partialsA: Partial[],
  partialsB: Partial[],
  baseFreq: number,
  options: DissonanceCurveOptions = {},
): DissonancePoint[] {
  const steps = Math.max(1, Math.floor(options.steps ?? 600));
  const minRatio = options.minRatio ?? 1.0;
  const maxRatio = options.maxRatio ?? 2.25;
  if (!(minRatio > 0) || !(maxRatio > 0)) return [];

  const minCents = ratioToCents(minRatio);
  const maxCents = ratioToCents(maxRatio);

  // Selbst-Dissonanz von A ist für alle α konstant → nur einmal vorberechnen.
  const tonesA = partialsToTones(partialsA, baseFreq);
  const selfA = spectrumDissonance(tonesA);

  const curve: DissonancePoint[] = [];
  for (let i = 0; i < steps; i++) {
    const cents = steps === 1 ? minCents : minCents + (i / (steps - 1)) * (maxCents - minCents);
    const ratio = i === steps - 1 && steps > 1 ? maxRatio : i === 0 ? minRatio : centsToRatio(cents);
    const tonesB = partialsToTones(partialsB, baseFreq * ratio);
    let dissonance = selfA + spectrumDissonance(tonesB);
    for (const a of tonesA) {
      for (const b of tonesB) {
        dissonance += pairDissonance(a.freq, b.freq, a.amp, b.amp);
      }
    }
    curve.push({ ratio, cents, dissonance });
  }
  return curve;
}
