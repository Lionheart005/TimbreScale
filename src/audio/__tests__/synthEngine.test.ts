import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { InstrumentProfile } from '../../types/music';
import { getPresetById } from '../../data/presets';
import {
  AUDITION_GLIDE_TIME_CONSTANT,
  DEFAULT_MASTER_VOLUME,
  DRONE_VELOCITY,
  SynthEngine,
} from '../synthEngine';
import {
  ATTACK_PERCUSSIVE,
  ATTACK_SUSTAINED,
  AdditiveVoice,
  MIN_GAIN,
  MIN_PARTIAL_DECAY,
  NORMALIZATION_HEADROOM,
  computePartialDecay,
  getAudiblePartials,
} from '../voice';

// ───────────────────────────── Web-Audio-Mock ─────────────────────────────

interface ParamCall {
  method: string;
  args: number[];
}

class MockAudioParam {
  value: number;
  readonly calls: ParamCall[] = [];
  constructor(value = 0) {
    this.value = value;
  }
  private record(method: string, args: number[]): this {
    this.calls.push({ method, args });
    return this;
  }
  setValueAtTime(v: number, t: number) {
    return this.record('setValueAtTime', [v, t]);
  }
  linearRampToValueAtTime(v: number, t: number) {
    return this.record('linearRampToValueAtTime', [v, t]);
  }
  exponentialRampToValueAtTime(v: number, t: number) {
    if (v <= 0) throw new RangeError('exponentialRamp target must be > 0');
    return this.record('exponentialRampToValueAtTime', [v, t]);
  }
  setTargetAtTime(v: number, t: number, tc: number) {
    return this.record('setTargetAtTime', [v, t, tc]);
  }
  cancelScheduledValues(t: number) {
    return this.record('cancelScheduledValues', [t]);
  }
  /** Alle Aufrufe einer Methode. */
  of(method: string): number[][] {
    return this.calls.filter((c) => c.method === method).map((c) => c.args);
  }
}

class MockNode {
  /** Alle jemals verbundenen Ziele (bleibt nach disconnect erhalten, für Topologie-Checks). */
  readonly targets: MockNode[] = [];
  disconnected = false;
  connect(dest: MockNode): MockNode {
    this.targets.push(dest);
    return dest;
  }
  disconnect(): void {
    this.disconnected = true;
  }
}

class MockGainNode extends MockNode {
  readonly gain = new MockAudioParam(1);
}

class MockOscillatorNode extends MockNode {
  type: OscillatorType = 'sine';
  readonly frequency = new MockAudioParam(440);
  startTime: number | null = null;
  stopTime: number | null = null;
  ended = false;
  onended: (() => void) | null = null;
  start(t = 0): void {
    if (this.startTime !== null) throw new Error('InvalidStateError: start() twice');
    this.startTime = t;
  }
  stop(t = 0): void {
    if (this.startTime === null) throw new Error('InvalidStateError: stop() before start()');
    this.stopTime = t;
  }
  /** Partial-Gain dieses Oszillators. */
  get partialGain(): MockGainNode {
    return this.targets[0] as MockGainNode;
  }
  /** Gemeinsamer voiceGain der Stimme. */
  get voiceGain(): MockGainNode {
    return this.partialGain.targets[0] as MockGainNode;
  }
}

class MockDynamicsCompressorNode extends MockNode {
  readonly threshold = new MockAudioParam(-24);
  readonly knee = new MockAudioParam(30);
  readonly ratio = new MockAudioParam(12);
  readonly attack = new MockAudioParam(0.003);
  readonly release = new MockAudioParam(0.25);
}

class MockAudioContext {
  currentTime = 0;
  readonly sampleRate: number;
  state: AudioContextState;
  readonly destination = new MockNode();
  readonly oscillators: MockOscillatorNode[] = [];
  readonly gains: MockGainNode[] = [];
  readonly compressors: MockDynamicsCompressorNode[] = [];
  readonly resume = vi.fn(async () => {
    this.state = 'running';
  });
  readonly close = vi.fn(async () => {
    this.state = 'closed';
  });

  constructor({ sampleRate = 48_000, state = 'suspended' as AudioContextState } = {}) {
    this.sampleRate = sampleRate;
    this.state = state;
  }

  createOscillator(): MockOscillatorNode {
    const node = new MockOscillatorNode();
    this.oscillators.push(node);
    return node;
  }
  createGain(): MockGainNode {
    const node = new MockGainNode();
    this.gains.push(node);
    return node;
  }
  createDynamicsCompressor(): MockDynamicsCompressorNode {
    const node = new MockDynamicsCompressorNode();
    this.compressors.push(node);
    return node;
  }

  /** Spult die Zeit vor und feuert `onended` für alle bis dahin gestoppten Oszillatoren. */
  advance(seconds: number): void {
    this.currentTime += seconds;
    for (const osc of this.oscillators) {
      if (!osc.ended && osc.stopTime !== null && osc.stopTime <= this.currentTime) {
        osc.ended = true;
        osc.onended?.();
      }
    }
  }

  /** Noch nicht beendete, gestartete Oszillatoren. */
  get liveOscillators(): MockOscillatorNode[] {
    return this.oscillators.filter((o) => o.startTime !== null && !o.ended && !o.disconnected);
  }

  /** Master-Gain (erster erzeugter Gain-Node). */
  get masterGain(): MockGainNode {
    return this.gains[0]!;
  }
}

function setup(options?: ConstructorParameters<typeof MockAudioContext>[0]) {
  const contexts: MockAudioContext[] = [];
  const factory = vi.fn(() => {
    const ctx = new MockAudioContext(options);
    contexts.push(ctx);
    return ctx as unknown as AudioContext;
  });
  const engine = new SynthEngine(factory);
  return {
    engine,
    factory,
    contexts,
    /** Aktueller (zuletzt erzeugter) Mock-Context. */
    get ctx(): MockAudioContext {
      return contexts[contexts.length - 1]!;
    },
  };
}

/** Distinkte voiceGains der übergebenen Oszillatoren. */
const voiceGainsOf = (oscs: MockOscillatorNode[]): MockGainNode[] => [
  ...new Set(oscs.map((o) => o.voiceGain)),
];

/** Spitzenpegel des Attacks einer Stimme. */
const peakOf = (voiceGain: MockGainNode): number => voiceGain.gain.of('linearRampToValueAtTime')[0]![0]!;

// ───────────────────────────── Test-Profile ─────────────────────────────

const harmonic = (ratios: number[], envelopeType: InstrumentProfile['envelopeType'] = 'sustained'): InstrumentProfile => ({
  id: `test-${envelopeType}-${ratios.join('-')}`,
  name: 'Test',
  description: 'Testprofil',
  envelopeType,
  partials: ratios.map((ratio, i) => ({ ratio, amplitude: 1 / (i + 1) })),
});

const voiceString = getPresetById('voice-string')!;
const metallophone = getPresetById('metallophone')!;
const bell = getPresetById('bell')!;

// ───────────────────────────── Tests ─────────────────────────────

describe('SynthEngine – Lazy AudioContext & Autoplay-Unlock', () => {
  it('erzeugt den AudioContext erst beim ersten Trigger und nur einmal', () => {
    const t = setup();
    expect(t.factory).not.toHaveBeenCalled();
    expect(t.engine.isInitialized).toBe(false);

    t.engine.playNote(voiceString, 220);
    expect(t.factory).toHaveBeenCalledTimes(1);
    expect(t.engine.isInitialized).toBe(true);

    t.engine.playNote(voiceString, 330);
    t.engine.ensureContext();
    expect(t.factory).toHaveBeenCalledTimes(1);
  });

  it('ruft resume() auf, wenn der Context suspended ist', async () => {
    const t = setup({ state: 'suspended' });
    t.engine.playNote(voiceString, 220);
    expect(t.ctx.resume).toHaveBeenCalledTimes(1);
    await Promise.resolve();
    expect(t.ctx.state).toBe('running');
    t.engine.playNote(voiceString, 220);
    expect(t.ctx.resume).toHaveBeenCalledTimes(1);
  });

  it('ruft resume() nicht auf, wenn der Context bereits läuft', () => {
    const t = setup({ state: 'running' });
    t.engine.ensureContext();
    expect(t.ctx.resume).not.toHaveBeenCalled();
  });

  it('Update-/Stop-Aufrufe ohne Context erzeugen keinen Context', () => {
    const t = setup();
    t.engine.updateAudition(1.5, 220);
    t.engine.updateDrone(voiceString, 220);
    t.engine.stopAudition();
    t.engine.noteOff('a');
    t.engine.stopAll();
    t.engine.setMasterVolume(0.5);
    t.engine.playChord([]);
    expect(t.factory).not.toHaveBeenCalled();
  });
});

describe('SynthEngine – Master-Bus & Limiter', () => {
  it('konfiguriert den DynamicsCompressor als Limiter', () => {
    const t = setup();
    t.engine.ensureContext();
    expect(t.ctx.compressors).toHaveLength(1);
    const limiter = t.ctx.compressors[0]!;
    expect(limiter.threshold.value).toBe(-6);
    expect(limiter.knee.value).toBe(6);
    expect(limiter.ratio.value).toBe(12);
    expect(limiter.attack.value).toBe(0.003);
    expect(limiter.release.value).toBe(0.15);
  });

  it('verkabelt Stimmen → masterGain (0.85) → Limiter → destination', () => {
    const t = setup();
    t.engine.playNote(voiceString, 220);
    const master = t.ctx.masterGain;
    const limiter = t.ctx.compressors[0]!;
    expect(master.gain.value).toBe(DEFAULT_MASTER_VOLUME);
    expect(master.targets).toEqual([limiter]);
    expect(limiter.targets).toEqual([t.ctx.destination]);
    for (const osc of t.ctx.oscillators) {
      expect(osc.type).toBe('sine');
      expect(osc.voiceGain.targets).toEqual([master]);
    }
  });

  it('setMasterVolume clamped auf 0..1 und wirkt auch vor der Initialisierung', () => {
    const t = setup();
    t.engine.setMasterVolume(1.7);
    expect(t.engine.getMasterVolume()).toBe(1);
    t.engine.setMasterVolume(0.4);
    t.engine.ensureContext();
    expect(t.ctx.masterGain.gain.value).toBe(0.4);

    t.engine.setMasterVolume(-3);
    expect(t.engine.getMasterVolume()).toBe(0);
    expect(t.ctx.masterGain.gain.of('setTargetAtTime').at(-1)![0]).toBe(0);
    t.engine.setMasterVolume(Number.NaN);
    expect(t.engine.getMasterVolume()).toBe(0);
  });
});

describe('Voice – Teilton-Filterung, Nyquist & Normierung', () => {
  it('verwirft inaktive Teiltöne und Teiltöne oberhalb sampleRate · 0.48', () => {
    const profile: InstrumentProfile = {
      ...harmonic([]),
      partials: [
        { ratio: 1, amplitude: 1 },
        { ratio: 2, amplitude: 0.5 },
        { ratio: 3, amplitude: 0 }, // stumm
        { ratio: 0, amplitude: 0.5 }, // ungültig
        { ratio: 3.84, amplitude: 0.4 }, // = 3840 Hz = Grenze → verworfen
        { ratio: 8, amplitude: 0.3 }, // 8000 Hz → verworfen
      ],
    };
    const t = setup({ sampleRate: 8000 });
    t.engine.playNote(profile, 1000);
    expect(t.ctx.oscillators.map((o) => o.frequency.value).sort((a, b) => a - b)).toEqual([1000, 2000]);
  });

  it('normiert die Teilton-Pegel auf den Headroom (Summe = 0.35)', () => {
    for (const preset of [voiceString, metallophone, bell]) {
      const audible = getAudiblePartials(preset.partials, 220, 48_000);
      const sum = audible.reduce((s, p) => s + p.level, 0);
      expect(sum).toBeCloseTo(NORMALIZATION_HEADROOM, 12);
      // Relative Amplituden bleiben erhalten.
      expect(audible[1]!.level / audible[0]!.level).toBeCloseTo(
        audible[1]!.amplitude / audible[0]!.amplitude,
        12,
      );
    }
  });

  it('erzeugt keine Stimme, wenn alle Teiltöne oberhalb Nyquist liegen', () => {
    const t = setup({ sampleRate: 8000 });
    t.engine.playNote(harmonic([1, 2]), 5000);
    expect(t.ctx.oscillators).toHaveLength(0);
    expect(t.engine.activeVoiceCount).toBe(0);
    // Der angelegte voiceGain wurde wieder getrennt.
    expect(t.ctx.gains.slice(1).every((g) => g.disconnected)).toBe(true);
  });

  it('schaltet Teiltöne beim Gleiten über die Nyquist-Grenze stumm und wieder ein', () => {
    const ctx = new MockAudioContext({ sampleRate: 8000 });
    const dest = ctx.createGain();
    const voice = new AdditiveVoice(ctx as unknown as AudioContext, dest as unknown as AudioNode, harmonic([1, 2]), 1000);
    voice.start(0);
    const upper = ctx.oscillators.find((o) => o.frequency.value === 2000)!;

    voice.setFrequency(2000); // 2. Teilton → 4000 Hz ≥ 3840 Hz
    expect(upper.partialGain.gain.of('setTargetAtTime').at(-1)![0]).toBe(0);
    expect(upper.frequency.of('setTargetAtTime').at(-1)![0]).toBeLessThan(3840 + 1e-9);

    voice.setFrequency(1000);
    expect(upper.partialGain.gain.of('setTargetAtTime').at(-1)![0]).toBeGreaterThan(0);
    expect(upper.frequency.of('setTargetAtTime').at(-1)![0]).toBe(2000);
  });
});

describe('Voice – ADSR & perkussives Oberton-Decay', () => {
  it('computePartialDecay: höhere Teiltöne klingen schneller ab (min. 0.12 s)', () => {
    const fundamental = computePartialDecay(1);
    expect(fundamental).toBeGreaterThanOrEqual(1.2);
    expect(fundamental).toBeLessThanOrEqual(1.6);
    expect(computePartialDecay(0.5)).toBe(fundamental);
    let previous = fundamental;
    for (const ratio of [2, 2.756, 5.404, 8.933]) {
      const d = computePartialDecay(ratio);
      expect(d).toBeLessThan(previous);
      previous = d;
    }
    expect(computePartialDecay(1000)).toBe(MIN_PARTIAL_DECAY);
  });

  it('plant pro Teilton ein exponentielles Decay – kürzer für höhere Teiltöne', () => {
    const t = setup();
    t.engine.playNote(metallophone, 220);
    const decays = t.ctx.oscillators
      .map((osc) => {
        const ratio = osc.frequency.value / 220;
        const ramps = osc.partialGain.gain.of('exponentialRampToValueAtTime');
        expect(ramps).toHaveLength(1);
        expect(ramps[0]![0]).toBeGreaterThan(0);
        expect(ramps[0]![0]).toBeLessThanOrEqual(MIN_GAIN);
        return { ratio, end: ramps[0]![1]! };
      })
      .sort((a, b) => a.ratio - b.ratio);

    expect(decays[0]!.ratio).toBeCloseTo(1, 12);
    expect(decays[0]!.end).toBeCloseTo(ATTACK_PERCUSSIVE + computePartialDecay(1), 12);
    for (let i = 1; i < decays.length; i++) {
      expect(decays[i]!.end).toBeLessThan(decays[i - 1]!.end);
    }
  });

  it('perkussiv: 8 ms Attack; sustained: 15 ms Attack ohne Teilton-Decay', () => {
    const t = setup();
    t.engine.playNote(metallophone, 220);
    const perc = voiceGainsOf(t.ctx.oscillators)[0]!;
    expect(perc.gain.of('setValueAtTime')[0]).toEqual([MIN_GAIN, 0]);
    expect(perc.gain.of('linearRampToValueAtTime')[0]).toEqual([1, ATTACK_PERCUSSIVE]);

    const t2 = setup();
    t2.engine.playNote(voiceString, 220);
    const sus = voiceGainsOf(t2.ctx.oscillators)[0]!;
    expect(sus.gain.of('linearRampToValueAtTime')[0]).toEqual([1, ATTACK_SUSTAINED]);
    for (const osc of t2.ctx.oscillators) {
      expect(osc.partialGain.gain.of('exponentialRampToValueAtTime')).toHaveLength(0);
    }
  });
});

describe('SynthEngine – Noten & Akkorde', () => {
  let t: ReturnType<typeof setup>;
  beforeEach(() => {
    t = setup();
  });

  it('playNote: One-Shot startet alle Teiltöne, plant Release + Stop und räumt danach auf', () => {
    t.engine.playNote(voiceString, 220, { durationSec: 0.5, velocity: 0.7 });
    expect(t.ctx.oscillators).toHaveLength(8);
    expect(t.engine.activeVoiceCount).toBe(1);
    const vg = voiceGainsOf(t.ctx.oscillators)[0]!;
    expect(peakOf(vg)).toBeCloseTo(0.7, 12);
    // Release als stetiger setTargetAtTime-Verlauf zum Ende der Haltedauer.
    expect(vg.gain.of('setTargetAtTime').some(([v, time]) => v === 0 && time === 0.5)).toBe(true);
    for (const osc of t.ctx.oscillators) {
      expect(osc.startTime).toBe(0);
      expect(osc.stopTime).toBeGreaterThan(0.5 + 0.45);
      expect(osc.stopTime).toBeLessThan(0.5 + 0.7);
    }

    t.ctx.advance(2);
    expect(t.engine.activeVoiceCount).toBe(0);
    expect(t.ctx.oscillators.every((o) => o.disconnected && o.partialGain.disconnected)).toBe(true);
    expect(vg.disconnected).toBe(true);
  });

  it('noteOn hält sustained-Instrumente bis noteOff (sanfter Fade-out)', () => {
    t.engine.noteOn('a', voiceString, 220);
    expect(t.engine.isNoteActive('a')).toBe(true);
    expect(t.ctx.oscillators.every((o) => o.stopTime === null)).toBe(true);

    t.ctx.advance(3);
    expect(t.engine.isNoteActive('a')).toBe(true);
    t.engine.noteOff('a');
    expect(t.engine.isNoteActive('a')).toBe(false);

    const vg = voiceGainsOf(t.ctx.oscillators)[0]!;
    const tail = vg.gain.calls.slice(-4).map((c) => c.method);
    expect(tail).toEqual([
      'cancelScheduledValues',
      'setValueAtTime',
      'exponentialRampToValueAtTime',
      'linearRampToValueAtTime',
    ]);
    expect(vg.gain.of('exponentialRampToValueAtTime').at(-1)![0]).toBe(MIN_GAIN);
    expect(vg.gain.of('linearRampToValueAtTime').at(-1)![0]).toBe(0);
    for (const osc of t.ctx.oscillators) expect(osc.stopTime).toBeGreaterThan(3.4);

    t.ctx.advance(1);
    expect(t.engine.activeVoiceCount).toBe(0);
    expect(t.ctx.oscillators.every((o) => o.disconnected)).toBe(true);
  });

  it('Re-Trigger derselben keyId ersetzt die Note ohne Leak', () => {
    t.engine.noteOn('s', voiceString, 220);
    const first = [...t.ctx.oscillators];
    t.engine.noteOn('s', voiceString, 247.5);
    const second = t.ctx.oscillators.slice(first.length);

    expect(first.every((o) => o.stopTime !== null && o.stopTime < 0.1)).toBe(true);
    expect(second.every((o) => o.stopTime === null)).toBe(true);
    expect(t.engine.activeVoiceCount).toBe(2);

    t.ctx.advance(0.2);
    expect(t.engine.activeVoiceCount).toBe(1);
    expect(first.every((o) => o.disconnected)).toBe(true);
    expect(t.engine.isNoteActive('s')).toBe(true);

    t.engine.noteOff('s');
    t.ctx.advance(1);
    expect(t.engine.activeVoiceCount).toBe(0);
    expect(t.ctx.gains.slice(1).every((g) => g.disconnected)).toBe(true);
  });

  it('percussive noteOn klingt natürlich aus; noteOff dämpft sanft', () => {
    t.engine.noteOn('d', bell, 220);
    const natural = t.ctx.oscillators[0]!.stopTime!;
    expect(natural).toBeGreaterThan(1.2);
    expect(natural).toBeLessThan(2);

    t.ctx.advance(natural + 0.01);
    expect(t.engine.isNoteActive('d')).toBe(false);
    expect(t.engine.activeVoiceCount).toBe(0);

    t.engine.noteOn('f', bell, 220);
    t.ctx.advance(0.1);
    t.engine.noteOff('f');
    const damped = t.ctx.liveOscillators;
    expect(damped.length).toBeGreaterThan(0);
    for (const osc of damped) {
      expect(osc.stopTime).toBeLessThan(t.ctx.currentTime + 0.35);
      expect(osc.stopTime).toBeGreaterThan(t.ctx.currentTime + 0.1);
    }
    t.ctx.advance(1);
    expect(t.engine.activeVoiceCount).toBe(0);
  });

  it('playNote mit keyId ohne durationSec wird gehalten und per releaseNote losgelassen', () => {
    t.engine.playNote(voiceString, 220, { keyId: 'pad-3' });
    expect(t.engine.isNoteActive('pad-3')).toBe(true);
    t.engine.releaseNote('pad-3');
    t.ctx.advance(1);
    expect(t.engine.activeVoiceCount).toBe(0);
  });

  it('playChord spielt 3 Stimmen gleichzeitig mit Velocity 1/√3', () => {
    t.engine.playChord(
      [
        { profile: voiceString, freq: 220 },
        { profile: metallophone, freq: 275 },
        { profile: bell, freq: 330 },
      ],
      1.5,
    );
    expect(t.engine.activeVoiceCount).toBe(3);
    const gains = voiceGainsOf(t.ctx.oscillators);
    expect(gains).toHaveLength(3);
    for (const vg of gains) {
      expect(peakOf(vg)).toBeCloseTo(1 / Math.sqrt(3), 12);
      expect(vg.targets).toEqual([t.ctx.masterGain]);
    }
    expect(t.ctx.oscillators.every((o) => o.startTime === 0)).toBe(true);

    t.ctx.advance(5);
    expect(t.engine.activeVoiceCount).toBe(0);
    expect(t.ctx.oscillators.every((o) => o.disconnected)).toBe(true);
  });
});

describe('SynthEngine – Grundton-Bordun (Drone)', () => {
  it('setDrone(true) startet einen leisen, gehaltenen Drone (auch bei perkussivem Preset)', () => {
    const t = setup();
    t.engine.setDrone(true, bell, 220);
    expect(t.engine.isDroneActive()).toBe(true);
    expect(t.engine.activeVoiceCount).toBe(1);
    const vg = voiceGainsOf(t.ctx.oscillators)[0]!;
    expect(peakOf(vg)).toBeCloseTo(DRONE_VELOCITY, 12);
    for (const osc of t.ctx.oscillators) {
      expect(osc.stopTime).toBeNull();
      expect(osc.partialGain.gain.of('exponentialRampToValueAtTime')).toHaveLength(0);
    }
    t.ctx.advance(10);
    expect(t.engine.activeVoiceCount).toBe(1);
  });

  it('updateDrone gleitet bei Grundton-Wechsel stufenlos (setTargetAtTime)', () => {
    const t = setup();
    t.engine.setDrone(true, voiceString, 220);
    const count = t.ctx.oscillators.length;
    t.engine.updateDrone(voiceString, 330);
    expect(t.ctx.oscillators).toHaveLength(count); // kein Rebuild
    for (const osc of t.ctx.oscillators) {
      const ratio = osc.frequency.value / 220;
      const target = osc.frequency.of('setTargetAtTime').at(-1)!;
      expect(target[0]).toBeCloseTo(330 * ratio, 9);
    }
  });

  it('updateDrone aktualisiert Amplituden in-place bei gleicher Teiltonanzahl', () => {
    const t = setup();
    t.engine.setDrone(true, voiceString, 220);
    const count = t.ctx.oscillators.length;
    const edited: InstrumentProfile = {
      ...voiceString,
      partials: voiceString.partials.map((p, i) => ({ ...p, amplitude: i === 0 ? 1 : 0.1 })),
    };
    t.engine.updateDrone(edited, 220);
    expect(t.ctx.oscillators).toHaveLength(count);
    const levels = t.ctx.oscillators.map((o) => o.partialGain.gain.of('setTargetAtTime').at(-1)![0]!);
    const expected = getAudiblePartials(edited.partials, 220, 48_000).map((p) => p.level);
    levels.forEach((l, i) => expect(l).toBeCloseTo(expected[i]!, 12));
    expect(t.ctx.oscillators.every((o) => o.stopTime === null)).toBe(true);
  });

  it('updateDrone baut bei anderer Teiltonanzahl per Crossfade neu auf', () => {
    const t = setup();
    t.engine.setDrone(true, voiceString, 220);
    const old = [...t.ctx.oscillators];
    t.engine.updateDrone(metallophone, 220);

    const fresh = t.ctx.oscillators.slice(old.length);
    expect(fresh).toHaveLength(metallophone.partials.length);
    expect(old.every((o) => o.stopTime !== null && o.stopTime < 0.2)).toBe(true);
    expect(fresh.every((o) => o.stopTime === null)).toBe(true);

    t.ctx.advance(0.5);
    expect(t.engine.activeVoiceCount).toBe(1);
    expect(old.every((o) => o.disconnected)).toBe(true);
    expect(t.engine.isDroneActive()).toBe(true);
  });

  it('setDrone(false) blendet den Drone aus und räumt auf', () => {
    const t = setup();
    t.engine.setDrone(true, voiceString, 220);
    t.engine.setDrone(false, voiceString, 220);
    expect(t.engine.isDroneActive()).toBe(false);
    t.ctx.advance(1);
    expect(t.engine.activeVoiceCount).toBe(0);
    expect(t.ctx.oscillators.every((o) => o.disconnected)).toBe(true);
  });
});

describe('SynthEngine – Drag-Auditioning', () => {
  it('startAudition startet B bei baseFreq·ratio und leise Referenz A bei baseFreq', () => {
    const t = setup();
    t.engine.startAudition(voiceString, metallophone, 200, 1.5);
    expect(t.engine.isAuditionActive()).toBe(true);
    expect(t.engine.activeVoiceCount).toBe(2);
    const freqs = t.ctx.oscillators.map((o) => o.frequency.value);
    expect(freqs).toContain(300); // B-Grundton
    expect(freqs).toContain(200); // A-Grundton
    // Auch perkussives B klingt beim Ziehen dauerhaft.
    expect(t.ctx.oscillators.every((o) => o.stopTime === null)).toBe(true);
  });

  it('updateAudition verschiebt B stufenlos via setTargetAtTime', () => {
    const t = setup();
    t.engine.startAudition(voiceString, metallophone, 200, 1.5);
    const bOscs = t.ctx.oscillators.slice(0, metallophone.partials.length);
    const aOscs = t.ctx.oscillators.slice(metallophone.partials.length);

    t.ctx.advance(0.1);
    t.engine.updateAudition(1.25, 200);
    for (const osc of bOscs) {
      const ratio = osc.frequency.value / 300;
      const [target, time, tc] = osc.frequency.of('setTargetAtTime').at(-1)!;
      expect(target).toBeCloseTo(250 * ratio, 9);
      expect(time).toBe(t.ctx.currentTime);
      expect(tc).toBe(AUDITION_GLIDE_TIME_CONSTANT);
    }
    for (const osc of aOscs) expect(osc.frequency.of('setTargetAtTime')).toHaveLength(0);
  });

  it('stopAudition faded die Audition aus und lässt einen aktiven Drone weiterlaufen', () => {
    const t = setup();
    t.engine.setDrone(true, voiceString, 200);
    const droneOscs = [...t.ctx.oscillators];

    t.engine.startAudition(voiceString, metallophone, 200, 1.5);
    const auditionOscs = t.ctx.oscillators.slice(droneOscs.length);
    // Drone übernimmt die Referenz → nur Instrument B wird erzeugt.
    expect(auditionOscs).toHaveLength(metallophone.partials.length);

    t.engine.updateAudition(1.2, 200);
    t.engine.stopAudition();
    expect(t.engine.isAuditionActive()).toBe(false);
    expect(auditionOscs.every((o) => o.stopTime !== null)).toBe(true);

    t.ctx.advance(1);
    expect(auditionOscs.every((o) => o.disconnected)).toBe(true);
    expect(droneOscs.every((o) => o.stopTime === null && !o.disconnected)).toBe(true);
    expect(t.engine.isDroneActive()).toBe(true);
    expect(t.engine.activeVoiceCount).toBe(1);
  });

  it('ein neu gestarteter Drone ersetzt die Audition-Referenz A', () => {
    const t = setup();
    t.engine.startAudition(voiceString, metallophone, 200, 1.5);
    const aOscs = t.ctx.oscillators.slice(metallophone.partials.length);
    t.engine.setDrone(true, voiceString, 200);
    expect(aOscs.every((o) => o.stopTime !== null)).toBe(true);
    t.ctx.advance(1);
    expect(t.engine.activeVoiceCount).toBe(2); // B + Drone
  });
});

describe('SynthEngine – stopAll & dispose', () => {
  const fill = (engine: SynthEngine) => {
    engine.playNote(voiceString, 220);
    engine.noteOn('a', voiceString, 247.5);
    engine.noteOn('g', metallophone, 330);
    engine.playChord([
      { profile: voiceString, freq: 220 },
      { profile: bell, freq: 330 },
    ]);
    engine.setDrone(true, bell, 110);
    engine.startAudition(voiceString, metallophone, 220, 1.4);
  };

  it('stopAll stoppt alle Stimmen, Audition und Drone und räumt alle Nodes auf', () => {
    const t = setup();
    fill(t.engine);
    expect(t.engine.activeVoiceCount).toBe(7);

    t.engine.stopAll();
    expect(t.engine.isDroneActive()).toBe(false);
    expect(t.engine.isAuditionActive()).toBe(false);
    expect(t.engine.isNoteActive('a')).toBe(false);
    for (const osc of t.ctx.oscillators) expect(osc.stopTime).toBeLessThan(0.2);

    t.ctx.advance(0.5);
    expect(t.engine.activeVoiceCount).toBe(0);
    expect(t.ctx.oscillators.every((o) => o.disconnected)).toBe(true);
    expect(t.ctx.gains.slice(1).every((g) => g.disconnected)).toBe(true);
    // Master-Bus bleibt bestehen.
    expect(t.ctx.masterGain.disconnected).toBe(false);
  });

  it('dispose trennt alles sofort und schließt den AudioContext', async () => {
    const t = setup();
    fill(t.engine);
    const ctx = t.ctx;

    await t.engine.dispose();
    expect(ctx.close).toHaveBeenCalledTimes(1);
    expect(ctx.state).toBe('closed');
    expect(t.engine.isInitialized).toBe(false);
    expect(t.engine.activeVoiceCount).toBe(0);
    expect(ctx.oscillators.every((o) => o.disconnected && o.stopTime !== null)).toBe(true);
    expect(ctx.gains.every((g) => g.disconnected)).toBe(true);
    expect(ctx.compressors[0]!.disconnected).toBe(true);

    // Danach entsteht beim nächsten Trigger ein frischer Context.
    t.engine.playNote(voiceString, 220);
    expect(t.factory).toHaveBeenCalledTimes(2);
    expect(t.ctx).not.toBe(ctx);
  });

  it('dispose ohne Context ist ein No-op', async () => {
    const t = setup();
    await expect(t.engine.dispose()).resolves.toBeUndefined();
    expect(t.factory).not.toHaveBeenCalled();
  });
});
