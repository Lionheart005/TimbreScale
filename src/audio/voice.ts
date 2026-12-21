import type { EnvelopeType, InstrumentProfile, Partial } from '../types/music';

/** Kleinster Pegel für exponentielle Rampen (exponentialRamp verbietet 0). */
export const MIN_GAIN = 0.0001;
/** Anteil der Samplerate, ab dem Teiltöne verworfen werden (knapp unter Nyquist = 0.5). */
export const NYQUIST_FACTOR = 0.48;
/** Headroom der Amplituden-Normierung: Spitzenpegel einer Stimme bei Velocity 1. */
export const NORMALIZATION_HEADROOM = 0.35;

/** Attack-Zeiten in Sekunden. */
export const ATTACK_SUSTAINED = 0.015;
export const ATTACK_PERCUSSIVE = 0.008;
/** Ausklingzeit des Grundtons bei perkussiven Instrumenten. */
export const PERCUSSIVE_BASE_DECAY = 1.4;
/** Exponent des frequenzabhängigen Oberton-Decays (höhere Teiltöne klingen schneller ab). */
export const PERCUSSIVE_DECAY_EXPONENT = 0.65;
/** Minimale Ausklingzeit eines Teiltons. */
export const MIN_PARTIAL_DECAY = 0.12;
/** Sustain-Pegel relativ zum Attack-Spitzenpegel und Zeitkonstante des sanften Decays dorthin. */
export const SUSTAIN_LEVEL = 0.8;
export const SUSTAIN_DECAY_TIME_CONSTANT = 0.25;
/** Standard-Release (sanfter One-Shot-Release, 450–650 ms). */
export const DEFAULT_RELEASE = 0.55;
/** Zeitkonstante für zipper-freie Frequenzwechsel. */
export const DEFAULT_GLIDE_TIME_CONSTANT = 0.015;
/** Zeitkonstante für Live-Pegeländerungen (Oberton-Editor, Nyquist-Muting). */
const LEVEL_TIME_CONSTANT = 0.03;

/** Ein hörbarer Teilton inkl. normiertem Pegel. */
export interface AudiblePartial {
  ratio: number;
  amplitude: number;
  /** Normierter Teilton-Pegel (amplitude · Normierungsfaktor). */
  level: number;
}

/** Konstruktions-Optionen einer Stimme. */
export interface VoiceOptions {
  /**
   * Überschreibt den Hüllkurventyp des Profils (z. B. `'sustained'` für Drone und
   * Drag-Auditioning, damit auch perkussive Klangfarben dauerhaft klingen).
   */
  envelopeType?: EnvelopeType;
}

/** Start-Optionen einer Stimme. */
export interface VoiceStartOptions {
  /** Haltedauer bis zum automatischen Release (One-Shot). Ohne Angabe: gehalten bis `stop()`. */
  durationSec?: number;
  /** Lautstärke 0..1 (Default 1). */
  velocity?: number;
  /** Release-Dauer des automatischen Releases (Default {@link DEFAULT_RELEASE}). */
  releaseSec?: number;
}

interface PartialNode {
  ratio: number;
  amplitude: number;
  level: number;
  osc: OscillatorNode;
  gain: GainNode;
  /** Teilton liegt nach einem Frequenzwechsel oberhalb der Nyquist-Grenze und ist stummgeschaltet. */
  muted: boolean;
}

const clamp = (x: number, min: number, max: number): number => Math.min(max, Math.max(min, x));

/** Oberste zulässige Teilton-Frequenz für eine Samplerate. */
export function nyquistLimit(sampleRate: number): number {
  return sampleRate * NYQUIST_FACTOR;
}

/**
 * Filtert aktive Teiltöne (`ratio > 0 && amplitude > 0`) unterhalb der Nyquist-Grenze
 * und normiert ihre Pegel, sodass die Summe aller Pegel {@link NORMALIZATION_HEADROOM} ergibt
 * (dichte Spektren übersteuern nicht, alle Presets klingen ähnlich laut).
 */
export function getAudiblePartials(
  partials: readonly Partial[],
  baseFreq: number,
  sampleRate: number,
): AudiblePartial[] {
  if (!(baseFreq > 0) || !Number.isFinite(baseFreq)) return [];
  const limit = nyquistLimit(sampleRate);
  const active = partials.filter(
    (p) => p.ratio > 0 && p.amplitude > 0 && baseFreq * p.ratio < limit,
  );
  const sumAmp = active.reduce((sum, p) => sum + p.amplitude, 0);
  if (sumAmp <= 0) return [];
  const norm = NORMALIZATION_HEADROOM / sumAmp;
  return active.map((p) => ({ ratio: p.ratio, amplitude: p.amplitude, level: p.amplitude * norm }));
}

/**
 * Ausklingzeit eines Teiltons bei perkussiven Instrumenten:
 * `baseDecay / max(1, ratio)^0.65`, mindestens {@link MIN_PARTIAL_DECAY}.
 */
export function computePartialDecay(ratio: number, baseDecay = PERCUSSIVE_BASE_DECAY): number {
  return Math.max(
    MIN_PARTIAL_DECAY,
    baseDecay / Math.pow(Math.max(1, ratio), PERCUSSIVE_DECAY_EXPONENT),
  );
}

/**
 * Eine additive Synthese-Stimme:
 * je Teilton `OscillatorNode (sine)` → `GainNode` (Pegel + ggf. Decay) → `voiceGain` (ADSR) → Ziel.
 */
export class AdditiveVoice {
  /** Wird genau einmal aufgerufen, sobald alle Nodes aufgeräumt sind. */
  onEnded: ((voice: AdditiveVoice) => void) | null = null;

  private readonly ctx: BaseAudioContext;
  private readonly voiceGain: GainNode;
  private nodes: PartialNode[] = [];
  private readonly envelope: EnvelopeType;
  private profile: InstrumentProfile;
  private freq: number;
  private started = false;
  private stopRequested = false;
  private cleanedUp = false;
  private endedCount = 0;
  /** Zeitpunkt, an dem alle Oszillatoren enden (null = gehalten bis `stop()`). */
  private scheduledEnd: number | null = null;

  constructor(
    ctx: BaseAudioContext,
    destination: AudioNode,
    profile: InstrumentProfile,
    freq: number,
    options: VoiceOptions = {},
  ) {
    this.ctx = ctx;
    this.profile = profile;
    this.freq = freq;
    this.envelope = options.envelopeType ?? profile.envelopeType;

    this.voiceGain = ctx.createGain();
    this.voiceGain.gain.value = 0;
    this.voiceGain.connect(destination);

    for (const partial of getAudiblePartials(profile.partials, freq, ctx.sampleRate)) {
      this.nodes.push(this.createPartialNode(partial, freq));
    }
  }

  /** Effektiver Hüllkurventyp dieser Stimme. */
  get envelopeType(): EnvelopeType {
    return this.envelope;
  }

  /** Aktuelle Grundfrequenz der Stimme. */
  get frequency(): number {
    return this.freq;
  }

  /** Anzahl erzeugter Teilton-Oszillatoren (nach Nyquist-Filterung). */
  get partialCount(): number {
    return this.nodes.length;
  }

  /** True, sobald ein Release angefordert wurde, die geplante Endzeit erreicht ist oder alles aufgeräumt ist. */
  get isStopped(): boolean {
    if (this.stopRequested || this.cleanedUp) return true;
    return this.scheduledEnd !== null && this.ctx.currentTime >= this.scheduledEnd;
  }

  /** Startet alle Oszillatoren mit Attack und plant ggf. Decay, Release und Stop. */
  start(now: number = this.ctx.currentTime, options: VoiceStartOptions = {}): void {
    if (this.started || this.cleanedUp) return;
    this.started = true;

    if (this.nodes.length === 0) {
      // Nichts hörbar (z. B. alle Teiltöne oberhalb Nyquist) → sofort aufräumen.
      this.cleanup();
      return;
    }

    const percussive = this.envelope === 'percussive';
    const peak = Math.max(MIN_GAIN, clamp(options.velocity ?? 1, 0, 1));
    const attack = percussive ? ATTACK_PERCUSSIVE : ATTACK_SUSTAINED;
    const release = Math.max(0.005, options.releaseSec ?? DEFAULT_RELEASE);
    const g = this.voiceGain.gain;

    // Klickfreier Attack ab MIN_GAIN.
    g.cancelScheduledValues(now);
    g.setValueAtTime(MIN_GAIN, now);
    g.linearRampToValueAtTime(peak, now + attack);

    // Oszillatoren zuerst starten: stop() vor start() wirft InvalidStateError.
    for (const node of this.nodes) node.osc.start(now);

    if (!percussive) {
      // Sanftes Decay auf den Sustain-Pegel; gehalten bis Release.
      g.setTargetAtTime(peak * SUSTAIN_LEVEL, now + attack, SUSTAIN_DECAY_TIME_CONSTANT);
      for (const node of this.nodes) node.gain.gain.setValueAtTime(node.level, now);
    } else {
      // Frequenzabhängiges Oberton-Decay je Teilton.
      let maxDecay = 0;
      for (const node of this.nodes) {
        const decay = computePartialDecay(node.ratio);
        maxDecay = Math.max(maxDecay, decay);
        const p = node.gain.gain;
        p.setValueAtTime(node.level, now);
        p.setValueAtTime(node.level, now + attack);
        p.exponentialRampToValueAtTime(Math.min(MIN_GAIN, node.level), now + attack + decay);
      }
      const naturalEnd = now + attack + maxDecay + 0.05;
      const wantsEarlyRelease =
        options.durationSec !== undefined && now + options.durationSec + release < naturalEnd;
      if (!wantsEarlyRelease) {
        // Natürliches Ausklingen: Rest-Pegel kurz vor Ende linear auf 0 → Stop.
        g.setValueAtTime(peak, naturalEnd - 0.02);
        g.linearRampToValueAtTime(0, naturalEnd);
        this.scheduleOscStop(naturalEnd + 0.01);
      }
    }

    if (options.durationSec !== undefined && this.scheduledEnd === null) {
      const releaseAt = now + Math.max(attack, options.durationSec);
      // setTargetAtTime schließt stetig an den aktuellen Verlauf an (kein Sprung → kein Klick).
      g.setTargetAtTime(0, releaseAt, release / 7);
      this.scheduleOscStop(releaseAt + release + 0.02);
    }
  }

  /** Stufenloser, zipper-freier Frequenzwechsel aller Teiltöne. */
  setFrequency(freq: number, timeConstant: number = DEFAULT_GLIDE_TIME_CONSTANT): void {
    if (!(freq > 0) || !Number.isFinite(freq) || this.cleanedUp) return;
    this.freq = freq;
    const now = this.ctx.currentTime;
    const limit = nyquistLimit(this.ctx.sampleRate);
    for (const node of this.nodes) {
      const target = freq * node.ratio;
      if (target >= limit) {
        // Oberhalb Nyquist: stummschalten statt Aliasing.
        if (!node.muted) {
          node.gain.gain.cancelScheduledValues(now);
          node.gain.gain.setTargetAtTime(0, now, timeConstant);
          node.muted = true;
        }
        node.osc.frequency.setTargetAtTime(limit, now, timeConstant);
        continue;
      }
      node.osc.frequency.setTargetAtTime(target, now, timeConstant);
      if (node.muted && this.envelope === 'sustained') {
        node.gain.gain.cancelScheduledValues(now);
        node.gain.gain.setTargetAtTime(node.level, now, timeConstant);
        node.muted = false;
      }
    }
  }

  /**
   * Aktualisiert Teilton-Ratios/-Amplituden live (z. B. Oberton-Editor beim Drone).
   * @returns `true`, wenn in-place aktualisiert wurde; `false`, wenn ein Rebuild nötig ist
   *          (andere Anzahl hörbarer Teiltöne oder perkussive Hüllkurve mit laufendem Decay).
   */
  updateProfile(profile: InstrumentProfile, freq: number): boolean {
    if (this.cleanedUp || !(freq > 0) || !Number.isFinite(freq)) return false;
    if (this.envelope === 'percussive') return false;
    const next = getAudiblePartials(profile.partials, freq, this.ctx.sampleRate);
    if (next.length !== this.nodes.length || next.length === 0) return false;

    const now = this.ctx.currentTime;
    next.forEach((partial, i) => {
      const node = this.nodes[i]!;
      node.ratio = partial.ratio;
      node.amplitude = partial.amplitude;
      node.level = partial.level;
      node.muted = false;
      node.osc.frequency.setTargetAtTime(freq * partial.ratio, now, DEFAULT_GLIDE_TIME_CONSTANT);
      node.gain.gain.cancelScheduledValues(now);
      node.gain.gain.setTargetAtTime(partial.level, now, LEVEL_TIME_CONSTANT);
    });
    this.profile = profile;
    this.freq = freq;
    return true;
  }

  /** Aktuell verwendetes Profil. */
  get currentProfile(): InstrumentProfile {
    return this.profile;
  }

  /**
   * Sanfter Fade-out und Stop. Nodes werden im `onended` der Oszillatoren getrennt.
   * Mehrfachaufrufe sind wirkungslos.
   */
  stop(releaseSec: number = DEFAULT_RELEASE): void {
    if (this.cleanedUp || this.stopRequested) return;
    this.stopRequested = true;
    if (!this.started) {
      this.cleanup();
      return;
    }
    const now = this.ctx.currentTime;
    if (this.scheduledEnd !== null && now >= this.scheduledEnd) return; // klingt ohnehin schon aus
    const release = Math.max(0.005, releaseSec);
    const g = this.voiceGain.gain;
    const current = Math.max(MIN_GAIN, g.value);
    g.cancelScheduledValues(now);
    g.setValueAtTime(current, now);
    g.exponentialRampToValueAtTime(MIN_GAIN, now + release);
    g.linearRampToValueAtTime(0, now + release + 0.01);
    this.scheduleOscStop(now + release + 0.02);
  }

  /** Sofortiges, hartes Aufräumen (z. B. beim Schließen des AudioContext). */
  dispose(): void {
    if (this.cleanedUp) return;
    this.stopRequested = true;
    for (const node of this.nodes) {
      node.osc.onended = null;
      if (this.started) {
        try {
          node.osc.stop();
        } catch {
          /* bereits gestoppt */
        }
      }
    }
    this.cleanup();
  }

  private createPartialNode(partial: AudiblePartial, freq: number): PartialNode {
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = freq * partial.ratio;
    const gain = this.ctx.createGain();
    gain.gain.value = partial.level;
    osc.connect(gain);
    gain.connect(this.voiceGain);
    osc.onended = () => {
      this.endedCount += 1;
      if (this.endedCount >= this.nodes.length) this.cleanup();
    };
    return { ...partial, osc, gain, muted: false };
  }

  private scheduleOscStop(when: number): void {
    this.scheduledEnd = when;
    for (const node of this.nodes) {
      try {
        node.osc.stop(when);
      } catch {
        /* bereits gestoppt */
      }
    }
  }

  private cleanup(): void {
    if (this.cleanedUp) return;
    this.cleanedUp = true;
    for (const node of this.nodes) {
      node.osc.onended = null;
      node.osc.disconnect();
      node.gain.disconnect();
    }
    this.voiceGain.disconnect();
    this.nodes = [];
    const cb = this.onEnded;
    this.onEnded = null;
    cb?.(this);
  }
}

/** Factory-Variante von {@link AdditiveVoice}. */
export function createVoice(
  ctx: BaseAudioContext,
  destination: AudioNode,
  profile: InstrumentProfile,
  freq: number,
  options?: VoiceOptions,
): AdditiveVoice {
  return new AdditiveVoice(ctx, destination, profile, freq, options);
}
