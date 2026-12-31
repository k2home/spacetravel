import { chords, chordSeconds, gainFor, type Channel, type Effect, type Scene } from "./model.js";

export type AudioSettings = {
  soundEnabled: boolean;
  musicVolume: number;
  effectsVolume: number;
  ambienceVolume: number;
};
type Tone = {
  type: OscillatorType;
  from: number;
  to?: number;
  at?: number;
  seconds: number;
  level: number;
};
type Rush = { noise: number; to?: number; at?: number; seconds: number; level: number };

/** Every effect is a handful of short tones or filtered noise. */
const effects: Record<Effect, ReadonlyArray<Tone | Rush>> = {
  click: [{ type: "sine", from: 720, to: 560, seconds: 0.05, level: 0.12 }],
  confirm: [
    { type: "sine", from: 440, seconds: 0.14, level: 0.16 },
    { type: "sine", from: 660, at: 0.08, seconds: 0.22, level: 0.16 },
  ],
  error: [
    { type: "triangle", from: 220, seconds: 0.16, level: 0.22 },
    { type: "triangle", from: 165, at: 0.13, seconds: 0.28, level: 0.22 },
  ],
  notification: [
    { type: "sine", from: 880, seconds: 0.4, level: 0.12 },
    { type: "sine", from: 1_318, at: 0.12, seconds: 0.6, level: 0.1 },
  ],
  launch: [
    { noise: 120, to: 900, seconds: 1.8, level: 0.5 },
    { type: "sawtooth", from: 45, to: 130, seconds: 1.7, level: 0.12 },
  ],
  trade: [
    { type: "triangle", from: 988, seconds: 0.09, level: 0.14 },
    { type: "triangle", from: 1_319, at: 0.07, seconds: 0.25, level: 0.14 },
  ],
  build: [
    { noise: 1_600, to: 500, seconds: 0.12, level: 0.35 },
    { type: "square", from: 130, to: 90, at: 0.02, seconds: 0.16, level: 0.08 },
    { noise: 1_200, to: 400, at: 0.2, seconds: 0.14, level: 0.3 },
  ],
  mining: [
    { type: "sawtooth", from: 190, to: 240, seconds: 0.7, level: 0.07 },
    { noise: 2_400, to: 1_500, seconds: 0.7, level: 0.2 },
  ],
  combat: [
    { type: "sawtooth", from: 1_200, to: 160, seconds: 0.25, level: 0.14 },
    { noise: 700, to: 90, at: 0.18, seconds: 0.7, level: 0.7 },
  ],
  scan: [
    { type: "sine", from: 520, to: 1_560, seconds: 0.6, level: 0.12 },
    { type: "sine", from: 520, to: 1_560, at: 0.35, seconds: 0.6, level: 0.05 },
  ],
  message: [{ type: "sine", from: 587, to: 880, seconds: 0.16, level: 0.14 }],
};

/** Background of a place: filtered noise, a humming tone and how fast it swells. */
const places: Record<
  Scene,
  { noise: number; air: number; hum: number; tone: number; swell: number }
> = {
  ship: { noise: 180, air: 0.5, hum: 55, tone: 0.09, swell: 0.07 },
  station: { noise: 420, air: 0.3, hum: 98, tone: 0.06, swell: 0.16 },
  planet: { noise: 640, air: 0.42, hum: 41, tone: 0.03, swell: 0.11 },
  space: { noise: 95, air: 0.42, hum: 36, tone: 0.07, swell: 0.04 },
};
const fadeSeconds = 2.5;

/**
 * Creates every sound in the browser, so there are no files to load or to license. Browsers allow
 * sound only after the first input, and until then nothing is created at all.
 */
export class AudioEngine {
  private context: AudioContext | null = null;
  private channels: Record<Channel, GainNode> | null = null;
  private noise: AudioBuffer | null = null;
  private settings: AudioSettings | null = null;
  private scene: Scene | null = null;
  private place: { scene: Scene; output: GainNode; sources: AudioScheduledSourceNode[] } | null =
    null;
  private chord = 0;
  private chordTimer: number | undefined;
  private hidden = false;

  /** Has to be called from a click or a key press the first time. */
  unlock(): void {
    if (!this.settings?.soundEnabled || typeof window.AudioContext === "undefined") return;
    if (!this.context) this.create();
    this.update();
  }

  apply(settings: AudioSettings): void {
    this.settings = settings;
    this.update();
  }

  /** `null` is silence, for example on the sign-in page. */
  enter(scene: Scene | null): void {
    this.scene = scene;
    this.update();
  }

  setHidden(hidden: boolean): void {
    this.hidden = hidden;
    this.update();
  }

  play(effect: Effect): void {
    const { context, channels, settings } = this;
    if (!context || !channels || context.state !== "running" || !settings?.effectsVolume) return;
    for (const part of effects[effect]) {
      const start = context.currentTime + (part.at ?? 0);
      const end = start + part.seconds;
      const gain = context.createGain();
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(part.level, start + Math.min(0.02, part.seconds / 4));
      gain.gain.exponentialRampToValueAtTime(0.000_1, end);
      gain.connect(channels.effects);
      let source: AudioScheduledSourceNode;
      if ("noise" in part) {
        const filter = context.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.setValueAtTime(part.noise, start);
        filter.frequency.exponentialRampToValueAtTime(part.to ?? part.noise, end);
        filter.connect(gain);
        source = this.rush(context);
        source.connect(filter);
      } else {
        const oscillator = context.createOscillator();
        oscillator.type = part.type;
        oscillator.frequency.setValueAtTime(part.from, start);
        oscillator.frequency.exponentialRampToValueAtTime(part.to ?? part.from, end);
        oscillator.connect(gain);
        source = oscillator;
      }
      source.onended = () => gain.disconnect();
      source.start(start);
      source.stop(end);
    }
  }

  private create(): void {
    const context = new window.AudioContext();
    const limiter = context.createDynamicsCompressor();
    limiter.connect(context.destination);
    const channel = () => {
      const gain = context.createGain();
      gain.gain.value = 0;
      gain.connect(limiter);
      return gain;
    };
    this.context = context;
    this.channels = { music: channel(), effects: channel(), ambience: channel() };
    // Brown noise sounds like air and engines. The end leads back to the beginning.
    this.noise = context.createBuffer(1, context.sampleRate * 6, context.sampleRate);
    const samples = this.noise.getChannelData(0);
    let level = 0;
    for (let index = 0; index < samples.length; index += 1) {
      level = (level + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      samples[index] = level * 3.5;
    }
    const drift = samples[samples.length - 1]! - samples[0]!;
    for (let index = 0; index < samples.length; index += 1) {
      samples[index]! -= (drift * index) / samples.length;
    }
  }

  private update(): void {
    const { context, channels, settings } = this;
    if (!context || !channels || !settings) return;
    const audible = settings.soundEnabled && !this.hidden;
    const volumes = {
      music: settings.musicVolume,
      effects: settings.effectsVolume,
      ambience: settings.ambienceVolume,
    };
    if (!audible) {
      // A suspended context needs no computing time.
      window.clearTimeout(this.chordTimer);
      this.chordTimer = undefined;
      if (context.state === "running") void context.suspend();
      return;
    }
    if (context.state === "suspended") void context.resume();
    for (const name of Object.keys(volumes) as Channel[]) {
      channels[name].gain.setTargetAtTime(gainFor(volumes[name]), context.currentTime, 0.1);
    }
    this.changePlace(volumes.ambience > 0 ? this.scene : null);
    if (this.scene && volumes.music > 0) {
      if (this.chordTimer === undefined) this.nextChord();
    } else {
      window.clearTimeout(this.chordTimer);
      this.chordTimer = undefined;
    }
  }

  private nextChord(): void {
    const { context, channels } = this;
    if (!context || !channels) return;
    const start = context.currentTime;
    const end = start + chordSeconds * 1.5;
    const filter = context.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(260, start);
    filter.frequency.linearRampToValueAtTime(900, start + chordSeconds * 0.7);
    filter.frequency.linearRampToValueAtTime(260, end);
    const swell = context.createGain();
    swell.gain.setValueAtTime(0, start);
    swell.gain.linearRampToValueAtTime(0.09, start + chordSeconds * 0.5);
    swell.gain.setValueAtTime(0.09, start + chordSeconds);
    swell.gain.linearRampToValueAtTime(0, end);
    filter.connect(swell);
    swell.connect(channels.music);
    const notes = chords[this.chord++ % chords.length]!;
    for (const [index, frequency] of notes.entries()) {
      // Two slightly different voices let the sound float.
      for (const detune of [-5, 5]) {
        const voice = context.createOscillator();
        voice.type = index < 2 ? "triangle" : "sawtooth";
        voice.frequency.value = frequency;
        voice.detune.value = detune;
        const level = context.createGain();
        level.gain.value = index < 2 ? 0.5 : 0.16;
        voice.connect(level);
        level.connect(filter);
        voice.start(start);
        voice.stop(end);
        if (index === 0 && detune > 0) voice.onended = () => swell.disconnect();
      }
    }
    this.chordTimer = window.setTimeout(() => this.nextChord(), chordSeconds * 1_000);
  }

  private changePlace(scene: Scene | null): void {
    const { context, channels } = this;
    if (!context || !channels || (this.place?.scene ?? null) === scene) return;
    const now = context.currentTime;
    if (this.place) {
      const { output, sources } = this.place;
      output.gain.setTargetAtTime(0, now, fadeSeconds / 4);
      for (const source of sources) source.stop(now + fadeSeconds);
      sources[0]!.onended = () => output.disconnect();
      this.place = null;
    }
    if (!scene) return;
    const { noise, air, hum, tone, swell } = places[scene];
    const output = context.createGain();
    output.gain.setValueAtTime(0, now);
    output.gain.linearRampToValueAtTime(1, now + fadeSeconds);
    output.connect(channels.ambience);
    const filter = context.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = noise;
    const level = context.createGain();
    level.gain.value = air;
    const wind = this.rush(context);
    wind.connect(filter);
    filter.connect(level);
    level.connect(output);
    const engine = context.createOscillator();
    engine.type = "triangle";
    engine.frequency.value = hum;
    const engineLevel = context.createGain();
    engineLevel.gain.value = tone;
    engine.connect(engineLevel);
    engineLevel.connect(output);
    const wave = context.createOscillator();
    wave.frequency.value = swell;
    const depth = context.createGain();
    depth.gain.value = air / 3;
    wave.connect(depth);
    depth.connect(level.gain);
    const sources = [wind, engine, wave];
    for (const source of sources) source.start(now);
    this.place = { scene, output, sources };
  }

  private rush(context: AudioContext): AudioBufferSourceNode {
    const source = context.createBufferSource();
    source.buffer = this.noise;
    source.loop = true;
    return source;
  }
}

export const audioEngine = new AudioEngine();
