import { describe, expect, it } from 'vitest';
import type { ChordSuggestion, Partial, ScaleDegree } from '../../types/music';
import { computeDissonanceCurve, ratioToCents, triadDissonance } from '../dissonance';
import { extractScale } from '../scaleExtractor';
import { findBestChords } from '../chordFinder';
import { DEFAULT_ROOT_NOTE, getPresetById } from '../../data/presets';

const C4 = DEFAULT_ROOT_NOTE.frequency;
const voice = getPresetById('voice-string')!.partials;
const metallophone = getPresetById('metallophone')!.partials;
const bell = getPresetById('bell')!.partials;

function scaleFor(a: Partial[], b: Partial[]): ScaleDegree[] {
  return extractScale(computeDissonanceCurve(a, b, C4), a, b, C4);
}

const isChord = (chord: ChordSuggestion, rB: number, rC: number) =>
  Math.abs(chord.ratios[1] - rB) < 1e-6 && Math.abs(chord.ratios[2] - rC) < 1e-6;

function expectWellFormed(chords: ChordSuggestion[]) {
  for (let i = 0; i < chords.length; i++) {
    const c = chords[i];
    expect(c.ratios[0]).toBe(1);
    expect(c.cents[0]).toBe(0);
    expect(c.cents[1]).toBeCloseTo(ratioToCents(c.ratios[1]), 9);
    expect(c.cents[2]).toBeCloseTo(ratioToCents(c.ratios[2]), 9);
    expect(c.consonanceScore).toBeGreaterThanOrEqual(0);
    expect(c.consonanceScore).toBeLessThanOrEqual(100);
    expect(Number.isFinite(c.dissonance)).toBe(true);
    expect(c.label.length).toBeGreaterThan(0);
    if (i > 0) {
      expect(c.dissonance).toBeGreaterThanOrEqual(chords[i - 1].dissonance);
      expect(c.consonanceScore).toBeLessThanOrEqual(chords[i - 1].consonanceScore);
    }
  }
  expect(new Set(chords.map((c) => c.id)).size).toBe(chords.length);
  expect(new Set(chords.map((c) => `${c.ratios[1].toFixed(6)}|${c.ratios[2].toFixed(6)}`)).size).toBe(chords.length);
}

describe('findBestChords – symmetrisch (Stimme/Saite, C4)', () => {
  const degrees = scaleFor(voice, voice);
  const chords = findBestChords(voice, voice, null, C4, degrees);

  it('liefert 5 wohlgeformte, nach Dissonanz sortierte Dreiklänge ohne Duplikate', () => {
    expect(chords).toHaveLength(5);
    expectWellFormed(chords);
    expect(chords[0].consonanceScore).toBeGreaterThan(0);
    for (const c of chords) expect(c.instruments).toEqual(['A', 'B', 'B']);
  });

  it('hält rB < rC und den Mindestabstand von 150 ct ein', () => {
    for (const c of chords) {
      expect(c.ratios[1]).toBeLessThan(c.ratios[2]);
      expect(c.cents[2] - c.cents[1]).toBeGreaterThanOrEqual(150);
    }
  });

  it('verdrängt echte Dreiklänge nicht durch Oktav-Verdopplungen (z. B. 1 / 1.5 / 2)', () => {
    expect(chords.some((c) => isChord(c, 1.5, 2))).toBe(false);
    for (const c of chords) {
      expect(Math.abs(c.cents[1] - 1200)).toBeGreaterThanOrEqual(25);
      expect(Math.abs(c.cents[2] - 1200)).toBeGreaterThanOrEqual(25);
      expect(Math.abs(c.cents[2] - c.cents[1] - 1200)).toBeGreaterThanOrEqual(25);
    }
  });

  it('enthält echte Dur-/Moll-Dreiklänge bzw. Quart-/Quint-Voicings in den Top 5', () => {
    // F-Dur-Quartsextakkord 3:4:5 (Quarte + gr. Sexte) und a-Moll-Sextakkord 12:15:20 (gr. Terz + gr. Sexte)
    expect(chords.some((c) => isChord(c, 4 / 3, 5 / 3))).toBe(true);
    expect(chords.some((c) => isChord(c, 5 / 4, 5 / 3))).toBe(true);
    // Jeder Top-Akkord enthält eine Quarte oder Quinte über dem Grundton oder ist ein terzgeschichteter Dreiklang.
    const fifthOrFourth = chords.filter((c) =>
      c.ratios.slice(1).some((r) => Math.abs(r - 1.5) < 1e-6 || Math.abs(r - 4 / 3) < 1e-6),
    );
    expect(fifthOrFourth.length).toBeGreaterThanOrEqual(3);
  });

  it('platziert Dur (4:5:6) und Moll (10:12:15) in Grundstellung unter den Top 10', () => {
    const top10 = findBestChords(voice, voice, null, C4, degrees, undefined, { limit: 10 });
    expect(top10.some((c) => isChord(c, 5 / 4, 3 / 2))).toBe(true);
    expect(top10.some((c) => isChord(c, 6 / 5, 3 / 2))).toBe(true);
    // Dur-Grundstellung ist konsonanter als ein dissonanter Cluster gleicher Kandidatenmenge.
    const major = triadDissonance(voice, voice, voice, C4, 5 / 4, 3 / 2);
    const tritoneCluster = triadDissonance(voice, voice, voice, C4, 7 / 5, 8 / 5);
    expect(major).toBeLessThan(tritoneCluster);
  });

  it('bewertet jeden Dreiklang mit triadDissonance', () => {
    for (const c of chords) {
      expect(c.dissonance).toBeCloseTo(triadDissonance(voice, voice, voice, C4, c.ratios[1], c.ratios[2]), 12);
    }
  });

  it('respektiert limit und minVoiceSeparationCents', () => {
    expect(findBestChords(voice, voice, null, C4, degrees, undefined, { limit: 2 })).toHaveLength(2);
    const wide = findBestChords(voice, voice, null, C4, degrees, undefined, { minVoiceSeparationCents: 400 });
    for (const c of wide) expect(c.cents[2] - c.cents[1]).toBeGreaterThanOrEqual(400);
  });

  it('füllt mit Oktav-Verdopplungen auf, wenn es zu wenige echte Dreiklänge gibt', () => {
    const sparse = degrees.filter((d) => [702, 1200].includes(Math.round(d.cents)));
    const result = findBestChords(voice, voice, null, C4, sparse);
    expect(result).toHaveLength(1);
    expect(isChord(result[0], 1.5, 2)).toBe(true);
    expect(result[0].consonanceScore).toBe(100);
  });

  it('gibt [] bei leeren Skalenstufen zurück', () => {
    expect(findBestChords(voice, voice, null, C4, [])).toEqual([]);
  });
});

describe('findBestChords – asymmetrisch (Stimme + Metallophon + Glocke)', () => {
  const degreesAB = scaleFor(voice, metallophone);
  const degreesAC = scaleFor(voice, bell);

  it('berechnet A–C-Stufen intern, wenn degreesAC fehlt (identisch zur expliziten Übergabe)', () => {
    const implicit = findBestChords(voice, metallophone, bell, C4, degreesAB);
    const explicit = findBestChords(voice, metallophone, bell, C4, degreesAB, degreesAC);
    expect(implicit).toEqual(explicit);
    expect(implicit.length).toBeGreaterThan(0);
  });

  it('liefert gültige Dreiklänge mit eigenen A–C-Stufen für Stimme C', () => {
    const chords = findBestChords(voice, metallophone, bell, C4, degreesAB, degreesAC);
    expect(chords).toHaveLength(5);
    expectWellFormed(chords);
    for (const c of chords) {
      expect(c.instruments).toEqual(['A', 'B', 'C']);
      expect(degreesAB.some((d) => d.ratio === c.ratios[1])).toBe(true);
      expect(degreesAC.some((d) => d.ratio === c.ratios[2])).toBe(true);
      expect(Math.abs(c.cents[2] - c.cents[1])).toBeGreaterThanOrEqual(150);
      expect(c.dissonance).toBeCloseTo(triadDissonance(voice, metallophone, bell, C4, c.ratios[1], c.ratios[2]), 12);
    }
  });

  it('erlaubt explizit beide Stimmordnungen (rC < rB)', () => {
    const all = findBestChords(voice, metallophone, bell, C4, degreesAB, degreesAC, { limit: 1000 });
    expect(all.some((c) => c.ratios[2] < c.ratios[1])).toBe(true);
    expect(all.some((c) => c.ratios[2] > c.ratios[1])).toBe(true);
    // Für die Top 5 dieser Kombination liegt C (Glocke) mindestens einmal unter B (Metallophon).
    const top5 = all.slice(0, 5);
    expect(top5.some((c) => c.ratios[2] < c.ratios[1])).toBe(true);
  });

  it('nutzt C-Stufen, die nicht in den A–B-Stufen vorkommen', () => {
    const all = findBestChords(voice, metallophone, bell, C4, degreesAB, degreesAC, { limit: 1000 });
    const ownACRatios = degreesAC.filter((d) => !degreesAB.some((b) => Math.abs(b.cents - d.cents) < 1));
    expect(ownACRatios.length).toBeGreaterThan(0);
    expect(all.some((c) => ownACRatios.some((d) => d.ratio === c.ratios[2]))).toBe(true);
  });

  it('gibt [] zurück, wenn C keine Stufen besitzt', () => {
    expect(findBestChords(voice, metallophone, bell, C4, degreesAB, [])).toEqual([]);
  });
});
