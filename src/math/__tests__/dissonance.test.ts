import { describe, expect, it } from 'vitest';
import {
  centsToRatio,
  computeDissonanceCurve,
  intervalDissonance,
  pairDissonance,
  ratioToCents,
  spectrumDissonance,
  triadDissonance,
} from '../dissonance';
import { DEFAULT_ROOT_NOTE, getPresetById } from '../../data/presets';

const voice = getPresetById('voice-string')!.partials;
const C4 = DEFAULT_ROOT_NOTE.frequency;

describe('ratioToCents / centsToRatio', () => {
  it('rechnet bekannte Intervalle korrekt um', () => {
    expect(ratioToCents(1)).toBe(0);
    expect(ratioToCents(2)).toBeCloseTo(1200, 10);
    expect(ratioToCents(3 / 2)).toBeCloseTo(701.955, 3);
    expect(ratioToCents(4 / 3)).toBeCloseTo(498.045, 3);
    expect(centsToRatio(1200)).toBeCloseTo(2, 12);
    expect(centsToRatio(0)).toBe(1);
  });

  it('ist zueinander invers', () => {
    for (const r of [1, 1.1, 1.25, 1.5, 2, 2.25]) {
      expect(centsToRatio(ratioToCents(r))).toBeCloseTo(r, 12);
    }
  });
});

describe('pairDissonance', () => {
  it('ist 0 bei identischen Frequenzen', () => {
    expect(pairDissonance(440, 440, 1, 1)).toBe(0);
  });

  it('ist 0 bei Amplitude 0 oder ungültigen Frequenzen', () => {
    expect(pairDissonance(440, 450, 0, 1)).toBe(0);
    expect(pairDissonance(440, 450, 1, 0)).toBe(0);
    expect(pairDissonance(440, 450, -1, 1)).toBe(0);
    expect(pairDissonance(0, 450, 1, 1)).toBe(0);
    expect(pairDissonance(440, -5, 1, 1)).toBe(0);
  });

  it('ist positiv bei engem Abstand und symmetrisch', () => {
    const d = pairDissonance(440, 460, 1, 0.5);
    expect(d).toBeGreaterThan(0);
    expect(pairDissonance(460, 440, 0.5, 1)).toBeCloseTo(d, 15);
  });

  it('skaliert mit min(a1, a2)', () => {
    const full = pairDissonance(440, 460, 1, 1);
    expect(pairDissonance(440, 460, 1, 0.25)).toBeCloseTo(0.25 * full, 12);
    expect(pairDissonance(440, 460, 0.25, 0.8)).toBeCloseTo(0.25 * full, 12);
  });

  it('hat sein Maximum im kritischen Band (~25 % der kritischen Bandbreite)', () => {
    const f1 = 440;
    const s = 0.24 / (0.0207 * f1 + 18.96);
    // Analytisches Maximum von e^(-3.51 x) − e^(-5.75 x)
    const dfPeak = Math.log(5.75 / 3.51) / ((5.75 - 3.51) * s);

    let bestDf = 0;
    let bestD = -Infinity;
    for (let df = 0.1; df <= 300; df += 0.1) {
      const d = pairDissonance(f1, f1 + df, 1, 1);
      if (d > bestD) {
        bestD = d;
        bestDf = df;
      }
    }
    expect(bestDf).toBeCloseTo(dfPeak, 0);

    // Kritische Bandbreite nach Zwicker/Terhardt bei 440 Hz ≈ 100 Hz → Maximum bei ca. 20–30 %.
    const criticalBandwidth = 25 + 75 * Math.pow(1 + 1.4 * (f1 / 1000) ** 2, 0.69);
    const fraction = bestDf / criticalBandwidth;
    expect(fraction).toBeGreaterThan(0.15);
    expect(fraction).toBeLessThan(0.35);

    // Abnahme zu beiden Seiten.
    expect(pairDissonance(f1, f1 + bestDf / 4, 1, 1)).toBeLessThan(bestD);
    expect(pairDissonance(f1, f1 + bestDf * 4, 1, 1)).toBeLessThan(bestD);
  });
});

describe('spectrumDissonance / intervalDissonance / triadDissonance', () => {
  it('summiert über alle ungeordneten Paare', () => {
    const tones = [
      { freq: 200, amp: 1 },
      { freq: 215, amp: 0.5 },
      { freq: 230, amp: 0.8 },
    ];
    const expected =
      pairDissonance(200, 215, 1, 0.5) + pairDissonance(200, 230, 1, 0.8) + pairDissonance(215, 230, 0.5, 0.8);
    expect(spectrumDissonance(tones)).toBeCloseTo(expected, 14);
    expect(spectrumDissonance([])).toBe(0);
    expect(spectrumDissonance([{ freq: 100, amp: 1 }])).toBe(0);
  });

  it('filtert inaktive Teiltöne (amplitude ≤ 0 oder ratio ≤ 0)', () => {
    const withMuted = [...voice, { ratio: 1.03, amplitude: 0 }, { ratio: -1, amplitude: 1 }];
    expect(intervalDissonance(withMuted, voice, C4, 1.5)).toBeCloseTo(intervalDissonance(voice, voice, C4, 1.5), 14);
  });

  it('Quinte ist konsonanter als ein Tritonus-nahes Intervall', () => {
    expect(intervalDissonance(voice, voice, C4, 1.5)).toBeLessThan(intervalDissonance(voice, voice, C4, 1.06));
  });

  it('triadDissonance entspricht der Vereinigung aller drei Spektren', () => {
    const triad = triadDissonance(voice, voice, voice, C4, 1.25, 1.5);
    const tones = [
      ...voice.map((p) => ({ freq: C4 * p.ratio, amp: p.amplitude })),
      ...voice.map((p) => ({ freq: C4 * 1.25 * p.ratio, amp: p.amplitude })),
      ...voice.map((p) => ({ freq: C4 * 1.5 * p.ratio, amp: p.amplitude })),
    ];
    expect(triad).toBeCloseTo(spectrumDissonance(tones), 12);
    expect(triad).toBeGreaterThan(intervalDissonance(voice, voice, C4, 1.5));
  });
});

describe('computeDissonanceCurve', () => {
  const curve = computeDissonanceCurve(voice, voice, C4);

  it('liefert per Default genau 600 Punkte von 1.0 bis 2.25', () => {
    expect(curve).toHaveLength(600);
    expect(curve[0].ratio).toBe(1);
    expect(curve[0].cents).toBe(0);
    expect(curve[curve.length - 1].ratio).toBeCloseTo(2.25, 12);
    expect(curve[curve.length - 1].cents).toBeCloseTo(ratioToCents(2.25), 9);
  });

  it('ist gleichmäßig in Cents (logarithmisches Grid) mit streng monoton steigenden Ratios', () => {
    const step = ratioToCents(2.25) / 599;
    for (let i = 1; i < curve.length; i++) {
      expect(curve[i].cents - curve[i - 1].cents).toBeCloseTo(step, 9);
      expect(curve[i].ratio).toBeGreaterThan(curve[i - 1].ratio);
      expect(ratioToCents(curve[i].ratio)).toBeCloseTo(curve[i].cents, 9);
    }
  });

  it('respektiert steps / minRatio / maxRatio', () => {
    const custom = computeDissonanceCurve(voice, voice, C4, { steps: 101, minRatio: 1.2, maxRatio: 1.8 });
    expect(custom).toHaveLength(101);
    expect(custom[0].ratio).toBeCloseTo(1.2, 12);
    expect(custom[100].ratio).toBeCloseTo(1.8, 12);
    expect(custom[50].ratio).toBeCloseTo(Math.sqrt(1.2 * 1.8), 12); // geometrisches Mittel
  });

  it('stimmt punktweise mit intervalDissonance überein und enthält nur endliche Werte', () => {
    for (const i of [0, 137, 299, 599]) {
      expect(curve[i].dissonance).toBeCloseTo(intervalDissonance(voice, voice, C4, curve[i].ratio), 10);
    }
    expect(curve.every((p) => Number.isFinite(p.dissonance) && p.dissonance >= 0)).toBe(true);
  });

  it('liefert eine flache Null-Kurve für leere Spektren', () => {
    const empty = computeDissonanceCurve([], [], C4, { steps: 50 });
    expect(empty).toHaveLength(50);
    expect(empty.every((p) => p.dissonance === 0)).toBe(true);
  });
});
