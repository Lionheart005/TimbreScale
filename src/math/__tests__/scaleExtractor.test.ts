import { describe, expect, it } from 'vitest';
import type { Partial, ScaleDegree } from '../../types/music';
import { computeDissonanceCurve, ratioToCents } from '../dissonance';
import { extractScale } from '../scaleExtractor';
import { DEFAULT_ROOT_NOTE, INSTRUMENT_PRESETS, getPresetById } from '../../data/presets';

const C4 = DEFAULT_ROOT_NOTE.frequency;
const voice = getPresetById('voice-string')!.partials;
const stretched = getPresetById('stretched-synth')!.partials;

function scaleFor(a: Partial[], b: Partial[], baseFreq = C4): ScaleDegree[] {
  return extractScale(computeDissonanceCurve(a, b, baseFreq), a, b, baseFreq);
}

function nearestDegree(degrees: ScaleDegree[], cents: number): ScaleDegree | undefined {
  let best: ScaleDegree | undefined;
  for (const d of degrees) {
    if (!best || Math.abs(d.cents - cents) < Math.abs(best.cents - cents)) best = d;
  }
  return best;
}

describe('extractScale – harmonisches Spektrum (Stimme/Saite × Stimme/Saite, C4)', () => {
  const degrees = scaleFor(voice, voice);

  it.each([
    ['Quarte', 4 / 3],
    ['Quinte', 3 / 2],
    ['Oktave', 2 / 1],
  ])('findet die %s mit < 3 Cents Abweichung (Cusp-Verfeinerung)', (_name, ratio) => {
    const target = ratioToCents(ratio);
    const degree = nearestDegree(degrees, target)!;
    expect(degree).toBeDefined();
    expect(Math.abs(degree.cents - target)).toBeLessThan(3);
  });

  it('trifft die exakten Teilton-Koinzidenzen 4/3, 3/2, 2/1 praktisch exakt', () => {
    for (const ratio of [4 / 3, 3 / 2, 2]) {
      const degree = nearestDegree(degrees, ratioToCents(ratio))!;
      expect(Math.abs(degree.cents - ratioToCents(ratio))).toBeLessThan(0.01);
    }
  });

  it('liefert 5–12 musikalische Stufen, aufsteigend sortiert, ohne Unisono', () => {
    expect(degrees.length).toBeGreaterThanOrEqual(5);
    expect(degrees.length).toBeLessThanOrEqual(12);
    for (let i = 1; i < degrees.length; i++) {
      expect(degrees[i].ratio).toBeGreaterThan(degrees[i - 1].ratio);
      expect(degrees[i].cents - degrees[i - 1].cents).toBeGreaterThanOrEqual(25);
    }
    expect(degrees[0].cents).toBeGreaterThanOrEqual(50);
  });

  it('füllt Prominenz und westliche Orientierung konsistent aus', () => {
    for (const d of degrees) {
      expect(d.prominence).toBeGreaterThan(0);
      expect(d.prominence).toBeLessThanOrEqual(1);
      expect(d.cents).toBeCloseTo(ratioToCents(d.ratio), 9);
      expect(Number.isFinite(d.dissonance)).toBe(true);
    }
    const fifth = nearestDegree(degrees, 701.955)!;
    expect(fifth.nearestInterval).toBe('Quinte');
    expect(Math.abs(fifth.deviationCents)).toBeLessThan(0.01);
    expect(nearestDegree(degrees, 498.045)!.nearestInterval).toBe('Quarte');
    expect(nearestDegree(degrees, 1200)!.nearestInterval).toBe('Oktave');
  });

  it('Quinte und Oktave gehören zu den prominentesten Stufen', () => {
    const byProminence = [...degrees].sort((a, b) => b.prominence - a.prominence).slice(0, 3);
    const cents = byProminence.map((d) => Math.round(d.cents));
    expect(cents).toContain(1200);
    expect(cents).toContain(702);
  });
});

describe('extractScale – gestreckter Synth (Pseudo-Oktave 2.1)', () => {
  const degrees = scaleFor(stretched, stretched);
  const pseudoOctave = ratioToCents(2.1);

  it('findet die Pseudo-Oktave nahe 2.1 (~1284 ct) statt der reinen Oktave', () => {
    const degree = nearestDegree(degrees, pseudoOctave)!;
    expect(Math.abs(degree.cents - pseudoOctave)).toBeLessThan(3);
    expect(degrees.some((d) => Math.abs(d.cents - 1200) < 15)).toBe(false);
  });
});

describe('extractScale – relative Prominenz', () => {
  it('liefert identische Stufen, wenn alle Amplituden eines Instruments mit 0.25 skaliert werden', () => {
    const scaled = voice.map((p) => ({ ratio: p.ratio, amplitude: p.amplitude * 0.25 }));
    const original = scaleFor(voice, voice);
    const quiet = scaleFor(scaled, scaled);

    expect(quiet.map((d) => d.ratio)).toEqual(original.map((d) => d.ratio));
    quiet.forEach((d, i) => {
      expect(d.cents).toBeCloseTo(original[i].cents, 9);
      expect(d.prominence).toBeCloseTo(original[i].prominence, 9);
      expect(d.dissonance).toBeCloseTo(original[i].dissonance * 0.25, 9);
    });
  });

  it('liefert für leisere Presets (z. B. Glocke × Glocke) dieselben Stufen bei beliebiger Lautstärke', () => {
    const bell = getPresetById('bell')!.partials;
    const scaled = bell.map((p) => ({ ratio: p.ratio, amplitude: p.amplitude * 0.25 }));
    expect(scaleFor(scaled, scaled).map((d) => d.ratio)).toEqual(scaleFor(bell, bell).map((d) => d.ratio));
  });

  it('respektiert minProminence, minSpacingCents und maxDegrees', () => {
    const curve = computeDissonanceCurve(voice, voice, C4);
    const all = extractScale(curve, voice, voice, C4, { minProminence: 0, maxDegrees: 100 });
    const strict = extractScale(curve, voice, voice, C4, { minProminence: 0.2 });
    const capped = extractScale(curve, voice, voice, C4, { maxDegrees: 3 });
    const wide = extractScale(curve, voice, voice, C4, { minSpacingCents: 300 });

    expect(all.length).toBeGreaterThanOrEqual(scaleFor(voice, voice).length);
    expect(strict.every((d) => d.prominence >= 0.2)).toBe(true);
    expect(strict.map((d) => Math.round(d.cents))).toEqual([702, 1200]);
    expect(capped).toHaveLength(3);
    // Die 3 prominentesten Stufen: Quarte, Quinte, Oktave.
    expect(capped.map((d) => Math.round(d.cents))).toEqual([498, 702, 1200]);
    for (let i = 1; i < wide.length; i++) {
      expect(wide[i].cents - wide[i - 1].cents).toBeGreaterThanOrEqual(300);
    }
  });
});

describe('extractScale – Edge-Cases', () => {
  it('gibt [] für leere Spektren zurück (flache Kurve, kein NaN)', () => {
    const curve = computeDissonanceCurve([], [], C4);
    expect(extractScale(curve, [], [], C4)).toEqual([]);
  });

  it('gibt [] für stummgeschaltete Teiltöne zurück', () => {
    const muted = voice.map((p) => ({ ratio: p.ratio, amplitude: 0 }));
    const curve = computeDissonanceCurve(muted, muted, C4);
    expect(extractScale(curve, muted, muted, C4)).toEqual([]);
  });

  it('gibt [] für einzelne Sinustöne ohne Täler zurück und crasht nicht', () => {
    const sine: Partial[] = [{ ratio: 1, amplitude: 1 }];
    const curve = computeDissonanceCurve(sine, sine, C4);
    const degrees = extractScale(curve, sine, sine, C4);
    expect(degrees.every((d) => Number.isFinite(d.cents) && Number.isFinite(d.prominence))).toBe(true);
    expect(degrees).toEqual([]);
  });

  it('gibt [] für zu kurze Kurven zurück', () => {
    expect(extractScale([], voice, voice, C4)).toEqual([]);
    expect(extractScale(computeDissonanceCurve(voice, voice, C4, { steps: 2 }), voice, voice, C4)).toEqual([]);
  });

  it('liefert für alle Preset-Kombinationen endliche, sortierte Stufen', () => {
    for (const a of INSTRUMENT_PRESETS) {
      for (const b of INSTRUMENT_PRESETS) {
        const degrees = scaleFor(a.partials, b.partials);
        expect(degrees.length).toBeLessThanOrEqual(14);
        for (let i = 0; i < degrees.length; i++) {
          const d = degrees[i];
          expect(Number.isFinite(d.ratio) && Number.isFinite(d.dissonance) && Number.isFinite(d.prominence)).toBe(true);
          expect(d.ratio).toBeGreaterThanOrEqual(1);
          expect(d.ratio).toBeLessThanOrEqual(2.25);
          if (i > 0) expect(d.ratio).toBeGreaterThan(degrees[i - 1].ratio);
        }
      }
    }
  });
});
