import type { InstrumentProfile } from '../types/music';
import { AdditiveVoice, DEFAULT_RELEASE, type VoiceOptions } from './voice';

/** Erzeugt einen AudioContext (injizierbar für Unit-Tests). */
export type AudioContextFactory = () => AudioContext;

/** Optionen für {@link SynthEngine.playNote}. */
export interface PlayNoteOptions {
  /** Haltedauer (One-Shot). Ohne Angabe und mit `keyId`: gehalten bis `releaseNote(keyId)`. */
  durationSec?: number;
  /** Lautstärke 0..1 (Default 1). */
  velocity?: number;
  /** Kennung einer gehaltenen Note (z. B. Tastatur-Pad); ersetzt eine laufende Note gleicher Kennung. */
  keyId?: string;
}

/** Eine Stimme eines Akkords. */
export interface ChordVoice {
  profile: InstrumentProfile;
  freq: number;
}

/** Default-Pegel des Master-Bus. */
export const DEFAULT_MASTER_VOLUME = 0.85;
/** Limiter-Konfiguration des Master-Bus (`DynamicsCompressorNode`). */
export const LIMITER_SETTINGS = {
  threshold: -6,
  knee: 6,
  ratio: 12,
  attack: 0.003,
  release: 0.15,
} as const;
/** Standard-Dauer eines One-Shots (Pad-Klick). */
export const DEFAULT_NOTE_DURATION = 1.1;
/** Standard-Dauer eines Akkords. */
export const DEFAULT_CHORD_DURATION = 1.8;
/** Drone-Lautstärke (leise im Hintergrund). */
export const DRONE_VELOCITY = 0.38;
/** Audition-Lautstärken: Instrument B (gezogen) und Referenz-Instrument A. */
export const AUDITION_VELOCITY_B = 0.6;
export const AUDITION_VELOCITY_A = 0.34;
/** Zeitkonstante für das Drag-Auditioning. */
export const AUDITION_GLIDE_TIME_CONSTANT = 0.012;

/** Release-Zeiten. */
const NOTE_OFF_RELEASE_SUSTAINED = DEFAULT_RELEASE;
const NOTE_OFF_RELEASE_PERCUSSIVE = 0.25;
const RETRIGGER_RELEASE = 0.03;
const DRONE_RELEASE = 0.6;
const DRONE_CROSSFADE = 0.08;
const AUDITION_RELEASE = 0.12;
const STOP_ALL_RELEASE = 0.08;

const clamp01 = (x: number): number => Math.min(1, Math.max(0, Number.isFinite(x) ? x : 0));

/** Standard-Factory: nativer (ggf. WebKit-präfixierter) AudioContext. */
function defaultContextFactory(): AudioContext {
  const g = globalThis as typeof globalThis & { webkitAudioContext?: typeof AudioContext };
  const Ctor = g.AudioContext ?? g.webkitAudioContext;
  if (!Ctor) throw new Error('Web Audio API wird von dieser Umgebung nicht unterstützt.');
  return new Ctor();
}

interface DroneState {
  voice: AdditiveVoice;
  profile: InstrumentProfile;
  baseFreq: number;
}

interface AuditionState {
  voiceB: AdditiveVoice;
  /** Leise Referenz (Instrument A), nur wenn kein Drone läuft. */
  voiceA: AdditiveVoice | null;
  profileA: InstrumentProfile;
  baseFreq: number;
}

/**
 * Native Web-Audio-Synthese-Engine:
 * Stimmen → `masterGain` → `DynamicsCompressorNode` (Limiter) → `destination`.
 * Der AudioContext wird lazy beim ersten User-Trigger erzeugt (Autoplay-Policy).
 */
export class SynthEngine {
  private readonly contextFactory: AudioContextFactory;
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private limiter: DynamicsCompressorNode | null = null;
  private masterVolume = DEFAULT_MASTER_VOLUME;

  /** Alle noch klingenden Stimmen (werden in `onEnded` entfernt). */
  private readonly voices = new Set<AdditiveVoice>();
  /** Gehaltene Noten nach `keyId`. */
  private readonly keyed = new Map<string, AdditiveVoice>();
  private drone: DroneState | null = null;
  private audition: AuditionState | null = null;

  constructor(contextFactory: AudioContextFactory = defaultContextFactory) {
    this.contextFactory = contextFactory;
  }

  /** Erzeugt (falls nötig) den AudioContext samt Master-Bus und entsperrt ihn (Autoplay). */
  ensureContext(): AudioContext {
    if (!this.ctx) {
      const ctx = this.contextFactory();
      const masterGain = ctx.createGain();
      masterGain.gain.value = this.masterVolume;

      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = LIMITER_SETTINGS.threshold;
      limiter.knee.value = LIMITER_SETTINGS.knee;
      limiter.ratio.value = LIMITER_SETTINGS.ratio;
      limiter.attack.value = LIMITER_SETTINGS.attack;
      limiter.release.value = LIMITER_SETTINGS.release;

      masterGain.connect(limiter);
      limiter.connect(ctx.destination);

      this.ctx = ctx;
      this.masterGain = masterGain;
      this.limiter = limiter;
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {
        /* Resume wird beim nächsten User-Trigger erneut versucht. */
      });
    }
    return this.ctx;
  }

  /** True, sobald ein AudioContext existiert. */
  get isInitialized(): boolean {
    return this.ctx !== null;
  }

  /** Anzahl aktuell klingender bzw. ausklingender Stimmen (inkl. Drone/Audition). */
  get activeVoiceCount(): number {
    return this.voices.size;
  }

  // ───────────────────────────── Noten & Akkorde ─────────────────────────────

  /** Spielt eine Note (One-Shot oder – mit `keyId` und ohne `durationSec` – gehalten). */
  playNote(profile: InstrumentProfile, freq: number, options: PlayNoteOptions = {}): void {
    if (!(freq > 0) || !Number.isFinite(freq)) return;
    const { keyId, velocity = 1 } = options;
    const durationSec =
      options.durationSec ?? (keyId === undefined ? DEFAULT_NOTE_DURATION : undefined);

    if (keyId !== undefined) {
      const previous = this.keyed.get(keyId);
      if (previous) {
        this.keyed.delete(keyId);
        previous.stop(RETRIGGER_RELEASE);
      }
    }

    const voice = this.spawnVoice(profile, freq, { velocity, durationSec });
    if (voice && keyId !== undefined) {
      this.keyed.set(keyId, voice);
      voice.onEnded = (v) => {
        this.voices.delete(v);
        if (this.keyed.get(keyId) === v) this.keyed.delete(keyId);
      };
    }
  }

  /** Lässt eine gehaltene Note los (sustained: Release; percussive: sanftes Dämpfen). */
  releaseNote(keyId: string, releaseSec?: number): void {
    const voice = this.keyed.get(keyId);
    if (!voice) return;
    this.keyed.delete(keyId);
    voice.stop(
      releaseSec ??
        (voice.envelopeType === 'percussive'
          ? NOTE_OFF_RELEASE_PERCUSSIVE
          : NOTE_OFF_RELEASE_SUSTAINED),
    );
  }

  /** Taste gedrückt (z. B. Pad `A S D F G H J K`). */
  noteOn(keyId: string, profile: InstrumentProfile, freq: number, velocity = 1): void {
    this.playNote(profile, freq, { keyId, velocity });
  }

  /** Taste losgelassen. */
  noteOff(keyId: string): void {
    this.releaseNote(keyId);
  }

  /** True, wenn unter `keyId` eine gehaltene Note klingt. */
  isNoteActive(keyId: string): boolean {
    const voice = this.keyed.get(keyId);
    return voice !== undefined && !voice.isStopped;
  }

  /** Spielt mehrere Stimmen gleichzeitig mit Velocity `1 / √n`. */
  playChord(voices: readonly ChordVoice[], durationSec: number = DEFAULT_CHORD_DURATION): void {
    if (voices.length === 0) return;
    const velocity = 1 / Math.sqrt(voices.length);
    const ctx = this.ensureContext();
    const now = ctx.currentTime;
    for (const { profile, freq } of voices) {
      if (!(freq > 0) || !Number.isFinite(freq)) continue;
      this.spawnVoice(profile, freq, { velocity, durationSec }, {}, now);
    }
  }

  // ───────────────────────────── Drone (Instrument A) ─────────────────────────────

  /** Schaltet den Grundton-Bordun ein/aus. */
  setDrone(enabled: boolean, profile: InstrumentProfile, baseFreq: number): void {
    if (!enabled) {
      if (this.drone) {
        this.drone.voice.stop(DRONE_RELEASE);
        this.drone = null;
      }
      return;
    }
    if (this.drone) {
      this.updateDrone(profile, baseFreq);
      return;
    }
    const voice = this.spawnDroneVoice(profile, baseFreq);
    if (!voice) return;
    this.drone = { voice, profile, baseFreq };

    // Der Drone übernimmt die Referenz-Rolle einer laufenden Audition.
    if (this.audition?.voiceA) {
      this.audition.voiceA.stop(AUDITION_RELEASE);
      this.audition.voiceA = null;
    }
  }

  /** Aktualisiert einen laufenden Drone live (Grundton, Preset, Obertöne) – ohne Knacksen. */
  updateDrone(profile: InstrumentProfile, baseFreq: number): void {
    const drone = this.drone;
    if (!drone || !(baseFreq > 0) || !Number.isFinite(baseFreq)) return;

    const sameProfile = drone.profile === profile;
    if (sameProfile && drone.baseFreq === baseFreq) return;

    if (sameProfile) {
      drone.voice.setFrequency(baseFreq);
    } else if (!drone.voice.updateProfile(profile, baseFreq)) {
      // Rebuild nötig (andere Teiltonanzahl) → kurzer Crossfade
      // (15 ms Attack der neuen Stimme + 80 ms Release der alten).
      const next = this.spawnDroneVoice(profile, baseFreq);
      drone.voice.stop(DRONE_CROSSFADE);
      if (!next) {
        this.drone = null;
        return;
      }
      drone.voice = next;
    }
    drone.profile = profile;
    drone.baseFreq = baseFreq;
  }

  /** True, wenn der Drone läuft. */
  isDroneActive(): boolean {
    return this.drone !== null;
  }

  // ───────────────────────────── Drag-Auditioning ─────────────────────────────

  /** Startet Instrument B bei `baseFreq · ratio` (+ leise Referenz A, falls kein Drone läuft). */
  startAudition(
    profileA: InstrumentProfile,
    profileB: InstrumentProfile,
    baseFreq: number,
    ratio: number,
  ): void {
    if (!(baseFreq > 0) || !(ratio > 0)) return;
    this.stopAudition();
    const ctx = this.ensureContext();
    const now = ctx.currentTime;
    const sustained: VoiceOptions = { envelopeType: 'sustained' };

    const voiceB = this.spawnVoice(
      profileB,
      baseFreq * ratio,
      { velocity: AUDITION_VELOCITY_B },
      sustained,
      now,
    );
    if (!voiceB) return;
    const voiceA = this.drone
      ? null
      : this.spawnVoice(profileA, baseFreq, { velocity: AUDITION_VELOCITY_A }, sustained, now);
    this.audition = { voiceB, voiceA, profileA, baseFreq };
  }

  /** Verschiebt Instrument B stufenlos auf `baseFreq · ratio`. */
  updateAudition(ratio: number, baseFreq: number): void {
    const audition = this.audition;
    if (!audition || !(ratio > 0) || !(baseFreq > 0)) return;
    audition.voiceB.setFrequency(baseFreq * ratio, AUDITION_GLIDE_TIME_CONSTANT);
    if (audition.voiceA && baseFreq !== audition.baseFreq) {
      audition.voiceA.setFrequency(baseFreq, AUDITION_GLIDE_TIME_CONSTANT);
    }
    audition.baseFreq = baseFreq;
  }

  /** Faded die Audition-Stimmen aus (ein aktiver Drone bleibt unberührt). */
  stopAudition(): void {
    const audition = this.audition;
    if (!audition) return;
    audition.voiceB.stop(AUDITION_RELEASE);
    audition.voiceA?.stop(AUDITION_RELEASE);
    this.audition = null;
  }

  /** True, solange eine Audition läuft. */
  isAuditionActive(): boolean {
    return this.audition !== null;
  }

  // ───────────────────────────── Master & Cleanup ─────────────────────────────

  /** Setzt die Master-Lautstärke (0..1). */
  setMasterVolume(volume: number): void {
    this.masterVolume = clamp01(volume);
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(this.masterVolume, now, 0.02);
    }
  }

  /** Aktuelle Master-Lautstärke (0..1). */
  getMasterVolume(): number {
    return this.masterVolume;
  }

  /** Stoppt alle Stimmen, Audition und Drone (kurzer Fade-out). */
  stopAll(): void {
    for (const voice of this.voices) voice.stop(STOP_ALL_RELEASE);
    this.keyed.clear();
    this.drone = null;
    this.audition = null;
  }

  /** Stoppt alles, trennt alle Nodes und schließt den AudioContext. */
  async dispose(): Promise<void> {
    this.stopAll();
    for (const voice of [...this.voices]) voice.dispose();
    this.voices.clear();
    const ctx = this.ctx;
    this.masterGain?.disconnect();
    this.limiter?.disconnect();
    this.ctx = null;
    this.masterGain = null;
    this.limiter = null;
    if (ctx && ctx.state !== 'closed') {
      await ctx.close().catch(() => {
        /* Context bereits geschlossen bzw. nicht schließbar. */
      });
    }
  }

  // ───────────────────────────── intern ─────────────────────────────

  private spawnVoice(
    profile: InstrumentProfile,
    freq: number,
    start: { velocity?: number; durationSec?: number },
    options: VoiceOptions = {},
    now?: number,
  ): AdditiveVoice | null {
    const ctx = this.ensureContext();
    const voice = new AdditiveVoice(ctx, this.masterGain!, profile, freq, options);
    this.voices.add(voice);
    voice.onEnded = (v) => this.voices.delete(v);
    voice.start(now ?? ctx.currentTime, start);
    if (voice.partialCount === 0) {
      this.voices.delete(voice);
      return null;
    }
    return voice;
  }

  /** Drone-Stimme: immer `sustained` (auch bei perkussiven Presets), leise im Hintergrund. */
  private spawnDroneVoice(profile: InstrumentProfile, baseFreq: number): AdditiveVoice | null {
    if (!(baseFreq > 0) || !Number.isFinite(baseFreq)) return null;
    return this.spawnVoice(
      profile,
      baseFreq,
      { velocity: DRONE_VELOCITY },
      { envelopeType: 'sustained' },
    );
  }
}

/** App-weite Singleton-Instanz. */
export const synthEngine = new SynthEngine();
