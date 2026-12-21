/**
 * Realistic Web Audio API feline & cozy room foley synthesizer.
 * Uses vocal-tract formant filtering, dual-phase breathing purr synthesis,
 * turbulent multi-band hisses, procedural foley, and a warm cozy-room convolution reverb.
 * Zero external audio file dependencies; safely no-ops if muted or AudioContext is unavailable.
 */

export type MeowMood = 'greeting' | 'demand' | 'upset' | 'playful';

export interface CatVoiceOptions {
  /** Cat visual size scale (~0.62 tiny kitten to ~1.18 large adult). Higher scale = deeper voice. */
  sizeScale?: number;
  /** Stable identifier (e.g. cat profile ID) for consistent per-cat vocal timbre. */
  seed?: string;
  /** Emotional contour for meows. */
  mood?: MeowMood;
}

function hashSeed(seed?: string): number {
  if (!seed) return 0.5;
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 1000) / 1000;
}

function randRange(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private dryBus: GainNode | null = null;
  private reverbSend: GainNode | null = null;
  private whiteNoiseBuf: AudioBuffer | null = null;
  private pinkNoiseBuf: AudioBuffer | null = null;
  private warmDriveCurve: Float32Array<ArrayBuffer> | null = null;

  private muted = false;
  private lastPurrAt = 0;
  private lastMeowAt = 0;

  isMuted(): boolean {
    return this.muted;
  }

  setMuted(next: boolean): void {
    this.muted = next;
    if (this.masterGain && this.ctx) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(next ? 0.0001 : 0.92, now, 0.02);
    }
    if (!next) {
      this.unlock();
    }
  }

  unlock(): void {
    if (this.muted || typeof window === 'undefined') return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
      this.initGraph(this.ctx);
    }
    return this.ctx;
  }

  private initGraph(ctx: AudioContext): void {
    // Master output chain: dry + cozy room reverb -> gentle compressor -> master gain -> destination
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -14;
    compressor.knee.value = 18;
    compressor.ratio.value = 3.2;
    compressor.attack.value = 0.008;
    compressor.release.value = 0.16;

    const master = ctx.createGain();
    master.gain.value = this.muted ? 0.0001 : 0.92;

    const dry = ctx.createGain();
    dry.gain.value = 1.0;

    const reverbSend = ctx.createGain();
    reverbSend.gain.value = 0.22;

    const convolver = ctx.createConvolver();
    convolver.buffer = this.buildCozyRoomIR(ctx, 0.36);

    const reverbDamp = ctx.createBiquadFilter();
    reverbDamp.type = 'lowpass';
    reverbDamp.frequency.value = 3600;

    dry.connect(compressor);
    reverbSend.connect(convolver);
    convolver.connect(reverbDamp);
    reverbDamp.connect(compressor);
    compressor.connect(master);
    master.connect(ctx.destination);

    this.masterGain = master;
    this.dryBus = dry;
    this.reverbSend = reverbSend;
    this.whiteNoiseBuf = this.buildWhiteNoiseBuffer(ctx, 2.0);
    this.pinkNoiseBuf = this.buildPinkNoiseBuffer(ctx, 2.5);
    this.warmDriveCurve = this.buildWarmDriveCurve(256);
  }

  private buildCozyRoomIR(ctx: AudioContext, durationSec: number): AudioBuffer {
    const length = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < length; i++) {
        const t = i / length;
        // Fast warm wooden-room decay with soft early reflections
        const env = Math.pow(1 - t, 3.1);
        const white = Math.random() * 2 - 1;
        lp = lp * 0.62 + white * 0.38;
        data[i] = lp * env * 0.45;
      }
      // Subtle early wall/floor reflections
      const taps = [0.011, 0.023, 0.039, 0.058];
      taps.forEach((sec, idx) => {
        const sample = Math.floor(sec * ctx.sampleRate) + ch * 17;
        if (sample < length) {
          data[sample] += (0.28 / (idx + 1)) * (idx % 2 === 0 ? 1 : -1);
        }
      });
    }
    return buffer;
  }

  private buildWhiteNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * durationSec);
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  private buildPinkNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * durationSec);
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    // Paul Kellet's refined pink noise filter
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      const pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
      b6 = white * 0.115926;
      data[i] = Math.max(-1, Math.min(1, pink));
    }
    return buffer;
  }

  private buildWarmDriveCurve(samples: number): Float32Array<ArrayBuffer> {
    const buf = new ArrayBuffer(samples * Float32Array.BYTES_PER_ELEMENT);
    const curve = new Float32Array(buf);
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / (samples - 1) - 1;
      curve[i] = Math.tanh(x * 1.85) / Math.tanh(1.85);
    }
    return curve;
  }

  private getCtx(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    const ctx = this.ensureContext();
    if (!ctx) return null;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
      // Never queue audio while suspended — prevents delayed sound blasts on first click.
      return null;
    }
    return ctx.state === 'running' ? ctx : null;
  }

  private routeToRoom(node: AudioNode, reverbAmount = 0.28): void {
    if (!this.ctx || !this.dryBus || !this.reverbSend) return;
    node.connect(this.dryBus);
    if (reverbAmount > 0) {
      const send = this.ctx.createGain();
      send.gain.value = reverbAmount;
      node.connect(send);
      send.connect(this.reverbSend);
    }
  }

  /**
   * Computes a consistent pitch & formant multiplier from a cat's size and seed.
   * Kittens (~0.68) sound brighter and higher; big/senior cats (~1.12) sound deeper and fuller.
   */
  private resolveVoiceScale(voice?: CatVoiceOptions): { pitchMult: number; formantMult: number } {
    const size = voice?.sizeScale ?? 0.96;
    const clampedSize = Math.max(0.6, Math.min(1.22, size));
    const seedOffset = (hashSeed(voice?.seed) - 0.5) * 0.16; // +/- 8% unique per cat
    const pitchMult = Math.max(0.74, Math.min(1.48, 1.0 + (0.96 - clampedSize) * 0.72 + seedOffset));
    const formantMult = Math.max(0.84, Math.min(1.32, 1.0 + (0.96 - clampedSize) * 0.45 + seedOffset * 0.5));
    return { pitchMult, formantMult };
  }

  /**
   * Realistic vocal-tract formant meow ("m-e-a-o-w").
   * Layers a harmonic glottal buzz + breathy aspiration through 3 sweeping vowel formants (F1/F2/F3).
   */
  playMeow(loud = false, voice?: CatVoiceOptions): void {
    const nowMs = Date.now();
    if (nowMs - this.lastMeowAt < 180) return;
    this.lastMeowAt = nowMs;

    const ctx = this.getCtx();
    if (!ctx || !this.pinkNoiseBuf) return;
    const now = ctx.currentTime;

    const { pitchMult, formantMult } = this.resolveVoiceScale(voice);
    const mood: MeowMood = voice?.mood ?? (loud ? 'demand' : 'greeting');

    const dur =
      mood === 'playful'
        ? randRange(0.24, 0.34)
        : loud || mood === 'demand'
          ? randRange(0.5, 0.68)
          : randRange(0.38, 0.54);

    // Base fundamental frequency (cats typically vocalize 420–780 Hz)
    const baseF0 = (loud ? 545 : 485) * pitchMult * randRange(0.95, 1.06);

    // Glottal vocal fold source: sawtooth + warm sub-triangle + soft saturation
    const glottalBus = ctx.createGain();
    glottalBus.gain.value = 1.0;

    const oscMain = ctx.createOscillator();
    oscMain.type = 'sawtooth';

    const oscBody = ctx.createOscillator();
    oscBody.type = 'triangle';
    const bodyGain = ctx.createGain();
    bodyGain.gain.value = 0.42;

    // Natural pitch contour depending on mood
    const startF0 = baseF0 * (mood === 'upset' ? 0.92 : 0.78);
    const peakF0 =
      baseF0 *
      (mood === 'playful' ? 1.36 : mood === 'demand' ? 1.32 : mood === 'upset' ? 1.18 : 1.24);
    const endF0 =
      baseF0 *
      (mood === 'greeting' ? 0.96 : mood === 'playful' ? 1.12 : mood === 'upset' ? 0.68 : 0.76);

    const peakTime = dur * (mood === 'playful' ? 0.42 : 0.34);

    for (const osc of [oscMain, oscBody]) {
      const mult = osc === oscBody ? 0.5 : 1.0;
      osc.frequency.setValueAtTime(startF0 * mult, now);
      osc.frequency.exponentialRampToValueAtTime(peakF0 * mult, now + peakTime);
      osc.frequency.exponentialRampToValueAtTime(peakF0 * 0.94 * mult, now + dur * 0.62);
      osc.frequency.exponentialRampToValueAtTime(Math.max(90, endF0 * mult), now + dur);
    }

    // Subtle organic vocal vibrato + pitch micro-flutter
    const vibrato = ctx.createOscillator();
    const vibratoGain = ctx.createGain();
    vibrato.type = 'sine';
    vibrato.frequency.value = randRange(5.4, 7.2);
    vibratoGain.gain.setValueAtTime(2, now);
    vibratoGain.gain.linearRampToValueAtTime(baseF0 * 0.022, now + peakTime);
    vibratoGain.gain.linearRampToValueAtTime(baseF0 * 0.01, now + dur);
    vibrato.connect(vibratoGain);
    vibratoGain.connect(oscMain.frequency);
    vibratoGain.connect(oscBody.frequency);

    // Breathy aspiration noise mixed into vocal tract
    const breathSrc = ctx.createBufferSource();
    breathSrc.buffer = this.pinkNoiseBuf;
    breathSrc.loop = true;
    const breathFilter = ctx.createBiquadFilter();
    breathFilter.type = 'bandpass';
    breathFilter.frequency.value = 1850 * formantMult;
    breathFilter.Q.value = 0.9;
    const breathGain = ctx.createGain();
    breathGain.gain.setValueAtTime(0.01, now);
    breathGain.gain.linearRampToValueAtTime(loud ? 0.15 : 0.1, now + dur * 0.2);
    breathGain.gain.exponentialRampToValueAtTime(0.015, now + dur);

    breathSrc.connect(breathFilter);
    breathFilter.connect(breathGain);
    breathGain.connect(glottalBus);

    oscMain.connect(glottalBus);
    oscBody.connect(bodyGain);
    bodyGain.connect(glottalBus);

    // Gentle vocal-cord waveshaper warmth
    const shaper = ctx.createWaveShaper();
    if (this.warmDriveCurve) shaper.curve = this.warmDriveCurve;
    glottalBus.connect(shaper);

    // 3-Formant Vocal Tract Bank: /m/ (nasal) -> /æ-e/ (open) -> /o-u/ (rounded tail)
    const formantMix = ctx.createGain();
    formantMix.gain.value = 1.0;

    const formants: Array<{
      start: number;
      open: number;
      end: number;
      q: number;
      weight: number;
    }> = [
      // F1: jaw opening
      { start: 340, open: 840, end: 430, q: 4.8, weight: 0.78 },
      // F2: tongue/mouth brightness ("ee" -> "oo")
      { start: 1050, open: 2150, end: 1020, q: 6.2, weight: 0.56 },
      // F3: feline nasal clarity
      { start: 2600, open: 3350, end: 2550, q: 7.5, weight: 0.24 },
    ];

    const openAt = dur * 0.24;
    const holdAt = dur * 0.54;

    for (const f of formants) {
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = f.q;
      bp.frequency.setValueAtTime(f.start * formantMult, now);
      bp.frequency.exponentialRampToValueAtTime(f.open * formantMult, now + openAt);
      bp.frequency.exponentialRampToValueAtTime(f.open * 0.95 * formantMult, now + holdAt);
      bp.frequency.exponentialRampToValueAtTime(f.end * formantMult, now + dur);

      const fg = ctx.createGain();
      fg.gain.value = f.weight;
      shaper.connect(bp);
      bp.connect(fg);
      fg.connect(formantMix);
    }

    // Soft nasal body bypass so the meow doesn't sound hollow/thin
    const nasalLP = ctx.createBiquadFilter();
    nasalLP.type = 'lowpass';
    nasalLP.frequency.value = 620 * formantMult;
    const nasalGain = ctx.createGain();
    nasalGain.gain.value = 0.22;
    shaper.connect(nasalLP);
    nasalLP.connect(nasalGain);
    nasalGain.connect(formantMix);

    // Natural amplitude envelope: soft nasal /m/ onset -> full open vowel -> gentle trailing off
    const outGain = ctx.createGain();
    const peakAmp = loud ? 0.24 : 0.15;
    outGain.gain.setValueAtTime(0.0005, now);
    outGain.gain.linearRampToValueAtTime(peakAmp * 0.45, now + 0.04);
    outGain.gain.linearRampToValueAtTime(peakAmp, now + openAt);
    outGain.gain.setValueAtTime(peakAmp * 0.92, now + holdAt);
    outGain.gain.exponentialRampToValueAtTime(0.0008, now + dur);

    formantMix.connect(outGain);
    this.routeToRoom(outGain, 0.32);

    const stopAt = now + dur + 0.04;
    oscMain.start(now);
    oscBody.start(now);
    vibrato.start(now);
    breathSrc.start(now, randRange(0, 1.2));

    oscMain.stop(stopAt);
    oscBody.stop(stopAt);
    vibrato.stop(stopAt);
    breathSrc.stop(stopAt);
  }

  /**
   * Realistic closed-mouth feline trill / chirrup ("mrrrp?").
   * Uses nasal formants + rising questioning pitch + synchronized AM/FM vocal-fold roll (~29 Hz).
   */
  playTrill(voice?: CatVoiceOptions): void {
    const ctx = this.getCtx();
    if (!ctx || !this.pinkNoiseBuf) return;
    const now = ctx.currentTime;
    const { pitchMult, formantMult } = this.resolveVoiceScale(voice);
    const dur = randRange(0.28, 0.38);

    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    const startF0 = 310 * pitchMult * randRange(0.95, 1.05);
    const endF0 = 585 * pitchMult * randRange(0.95, 1.06);
    osc.frequency.setValueAtTime(startF0, now);
    osc.frequency.exponentialRampToValueAtTime(startF0 * 1.15, now + dur * 0.35);
    osc.frequency.exponentialRampToValueAtTime(endF0, now + dur);

    // Rolling feline "r-r-r" modulation (both frequency and amplitude)
    const rollRate = randRange(26, 32);
    const fmLfo = ctx.createOscillator();
    fmLfo.type = 'sine';
    fmLfo.frequency.value = rollRate;
    const fmDepth = ctx.createGain();
    fmDepth.gain.setValueAtTime(34 * pitchMult, now);
    fmDepth.gain.exponentialRampToValueAtTime(14 * pitchMult, now + dur);
    fmLfo.connect(fmDepth);
    fmDepth.connect(osc.frequency);

    // Soft nasal breath layer
    const breath = ctx.createBufferSource();
    breath.buffer = this.pinkNoiseBuf;
    breath.loop = true;
    const breathGain = ctx.createGain();
    breathGain.gain.value = 0.07;

    const srcMix = ctx.createGain();
    osc.connect(srcMix);
    breath.connect(breathGain);
    breathGain.connect(srcMix);

    // Closed-mouth nasal formants
    const f1 = ctx.createBiquadFilter();
    f1.type = 'bandpass';
    f1.frequency.setValueAtTime(480 * formantMult, now);
    f1.frequency.exponentialRampToValueAtTime(760 * formantMult, now + dur);
    f1.Q.value = 3.8;

    const f2 = ctx.createBiquadFilter();
    f2.type = 'bandpass';
    f2.frequency.setValueAtTime(1250 * formantMult, now);
    f2.frequency.exponentialRampToValueAtTime(1750 * formantMult, now + dur);
    f2.Q.value = 5.0;

    const f2Gain = ctx.createGain();
    f2Gain.gain.value = 0.42;

    const formantSum = ctx.createGain();
    srcMix.connect(f1);
    f1.connect(formantSum);
    srcMix.connect(f2);
    f2.connect(f2Gain);
    f2Gain.connect(formantSum);

    // Amplitude roll (AM) synced to the trill frequency
    const amNode = ctx.createGain();
    amNode.gain.value = 0.72;
    const amLfo = ctx.createOscillator();
    amLfo.type = 'sine';
    amLfo.frequency.value = rollRate;
    const amDepth = ctx.createGain();
    amDepth.gain.value = 0.28;
    amLfo.connect(amDepth);
    amDepth.connect(amNode.gain);

    const outGain = ctx.createGain();
    outGain.gain.setValueAtTime(0.001, now);
    outGain.gain.linearRampToValueAtTime(0.16, now + 0.04);
    outGain.gain.setValueAtTime(0.14, now + dur * 0.72);
    outGain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    formantSum.connect(amNode);
    amNode.connect(outGain);
    this.routeToRoom(outGain, 0.28);

    const stopAt = now + dur + 0.04;
    osc.start(now);
    fmLfo.start(now);
    amLfo.start(now);
    breath.start(now, randRange(0, 1.0));

    osc.stop(stopAt);
    fmLfo.stop(stopAt);
    amLfo.stop(stopAt);
    breath.stop(stopAt);
  }

  /**
   * Realistic dual-phase breathing cat purr (inhale + exhale cycle).
   * Combines a ~26 Hz laryngeal rumble with chest-filtered pink-noise breath airflow.
   */
  playPurr(voice?: CatVoiceOptions): void {
    const nowMs = Date.now();
    if (nowMs - this.lastPurrAt < 1300) return;
    this.lastPurrAt = nowMs;

    const ctx = this.getCtx();
    if (!ctx || !this.pinkNoiseBuf) return;
    const now = ctx.currentTime;

    const { pitchMult } = this.resolveVoiceScale(voice);
    // Real cats purr between 24 and 28 Hz regardless of size, with subtle size warmth
    const purrHz = randRange(24.5, 27.5) * (0.94 + (pitchMult - 1) * 0.12);
    const inhaleDur = randRange(0.58, 0.68);
    const pauseDur = 0.07;
    const exhaleDur = randRange(0.68, 0.8);
    const totalDur = inhaleDur + pauseDur + exhaleDur;

    // 1. Laryngeal chest rumble (fundamental + soft 2nd harmonic)
    const rumble1 = ctx.createOscillator();
    rumble1.type = 'triangle';
    rumble1.frequency.setValueAtTime(purrHz, now);
    rumble1.frequency.linearRampToValueAtTime(purrHz * 1.04, now + inhaleDur);
    rumble1.frequency.linearRampToValueAtTime(purrHz * 0.94, now + totalDur);

    const rumble2 = ctx.createOscillator();
    rumble2.type = 'sawtooth';
    rumble2.frequency.setValueAtTime(purrHz * 2, now);
    rumble2.frequency.linearRampToValueAtTime(purrHz * 2.04, now + inhaleDur);
    rumble2.frequency.linearRampToValueAtTime(purrHz * 1.88, now + totalDur);

    const r2Gain = ctx.createGain();
    r2Gain.gain.value = 0.35;

    const rumbleMix = ctx.createGain();
    rumble1.connect(rumbleMix);
    rumble2.connect(r2Gain);
    r2Gain.connect(rumbleMix);

    const chestFilter = ctx.createBiquadFilter();
    chestFilter.type = 'lowpass';
    chestFilter.frequency.setValueAtTime(145, now);
    chestFilter.frequency.linearRampToValueAtTime(175, now + inhaleDur * 0.6);
    chestFilter.frequency.linearRampToValueAtTime(118, now + totalDur);
    chestFilter.Q.value = 1.6;

    const rumbleOut = ctx.createGain();
    rumbleOut.gain.value = 0.58;
    rumbleMix.connect(chestFilter);
    chestFilter.connect(rumbleOut);

    // 2. Velvety pulsed breath air (pink noise modulated at purrHz)
    const airSrc = ctx.createBufferSource();
    airSrc.buffer = this.pinkNoiseBuf;
    airSrc.loop = true;

    const airBP = ctx.createBiquadFilter();
    airBP.type = 'bandpass';
    airBP.frequency.setValueAtTime(240, now);
    airBP.frequency.linearRampToValueAtTime(320, now + inhaleDur * 0.55);
    airBP.frequency.linearRampToValueAtTime(210, now + totalDur);
    airBP.Q.value = 1.25;

    const airPulseGain = ctx.createGain();
    airPulseGain.gain.value = 0.38;

    const pulseLfo = ctx.createOscillator();
    pulseLfo.type = 'sine';
    pulseLfo.frequency.value = purrHz;
    const pulseDepth = ctx.createGain();
    pulseDepth.gain.value = 0.32;
    pulseLfo.connect(pulseDepth);
    pulseDepth.connect(airPulseGain.gain);

    airSrc.connect(airBP);
    airBP.connect(airPulseGain);

    // 3. Dual-phase inhale / exhale breath envelope
    const breathEnv = ctx.createGain();
    breathEnv.gain.setValueAtTime(0.0008, now);
    // Inhale swell
    breathEnv.gain.linearRampToValueAtTime(0.115, now + inhaleDur * 0.45);
    breathEnv.gain.linearRampToValueAtTime(0.095, now + inhaleDur * 0.85);
    // Soft dip between inhale and exhale
    breathEnv.gain.linearRampToValueAtTime(0.025, now + inhaleDur + pauseDur * 0.5);
    // Exhale swell (slightly fuller, softer tail)
    breathEnv.gain.linearRampToValueAtTime(0.105, now + inhaleDur + pauseDur + exhaleDur * 0.38);
    breathEnv.gain.linearRampToValueAtTime(0.075, now + inhaleDur + pauseDur + exhaleDur * 0.72);
    breathEnv.gain.exponentialRampToValueAtTime(0.0008, now + totalDur);

    rumbleOut.connect(breathEnv);
    airPulseGain.connect(breathEnv);
    this.routeToRoom(breathEnv, 0.14);

    const stopAt = now + totalDur + 0.05;
    rumble1.start(now);
    rumble2.start(now);
    pulseLfo.start(now);
    airSrc.start(now, randRange(0, 1.0));

    rumble1.stop(stopAt);
    rumble2.stop(stopAt);
    pulseLfo.stop(stopAt);
    airSrc.stop(stopAt);
  }

  /**
   * Realistic feline hiss: sharp glottal air-chuff onset + dual sweeping turbulent fricative bands.
   */
  playHiss(voice?: CatVoiceOptions): void {
    const ctx = this.getCtx();
    if (!ctx || !this.whiteNoiseBuf || !this.pinkNoiseBuf) return;
    const now = ctx.currentTime;
    const { formantMult } = this.resolveVoiceScale(voice);
    const dur = randRange(0.36, 0.48);

    // 1. Primary oral turbulence band (arched tongue hiss)
    const whiteSrc = ctx.createBufferSource();
    whiteSrc.buffer = this.whiteNoiseBuf;
    whiteSrc.loop = true;

    const oralBP = ctx.createBiquadFilter();
    oralBP.type = 'bandpass';
    oralBP.frequency.setValueAtTime(4100 * formantMult, now);
    oralBP.frequency.exponentialRampToValueAtTime(2550 * formantMult, now + dur);
    oralBP.Q.value = 1.65;

    // 2. High teeth/sibilant air hiss
    const sibilantHP = ctx.createBiquadFilter();
    sibilantHP.type = 'bandpass';
    sibilantHP.frequency.setValueAtTime(7200, now);
    sibilantHP.frequency.exponentialRampToValueAtTime(4800, now + dur);
    sibilantHP.Q.value = 1.2;

    const sibilantGain = ctx.createGain();
    sibilantGain.gain.value = 0.45;

    // 3. Initial forced-air throat chuff ("kh-hhh!")
    const pinkSrc = ctx.createBufferSource();
    pinkSrc.buffer = this.pinkNoiseBuf;
    pinkSrc.loop = true;

    const chuffBP = ctx.createBiquadFilter();
    chuffBP.type = 'bandpass';
    chuffBP.frequency.setValueAtTime(1150 * formantMult, now);
    chuffBP.frequency.exponentialRampToValueAtTime(680 * formantMult, now + 0.14);
    chuffBP.Q.value = 1.4;

    const chuffGain = ctx.createGain();
    chuffGain.gain.setValueAtTime(0.001, now);
    chuffGain.gain.linearRampToValueAtTime(0.55, now + 0.018);
    chuffGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

    // Turbulent airflow flutter
    const flutterNode = ctx.createGain();
    flutterNode.gain.value = 0.88;
    const flutterLfo = ctx.createOscillator();
    flutterLfo.type = 'sine';
    flutterLfo.frequency.value = randRange(38, 52);
    const flutterDepth = ctx.createGain();
    flutterDepth.gain.value = 0.12;
    flutterLfo.connect(flutterDepth);
    flutterDepth.connect(flutterNode.gain);

    const outGain = ctx.createGain();
    outGain.gain.setValueAtTime(0.001, now);
    outGain.gain.linearRampToValueAtTime(0.18, now + 0.025);
    outGain.gain.setValueAtTime(0.16, now + 0.09);
    outGain.gain.exponentialRampToValueAtTime(0.0008, now + dur);

    whiteSrc.connect(oralBP);
    oralBP.connect(flutterNode);
    whiteSrc.connect(sibilantHP);
    sibilantHP.connect(sibilantGain);
    sibilantGain.connect(flutterNode);
    pinkSrc.connect(chuffBP);
    chuffBP.connect(chuffGain);
    chuffGain.connect(flutterNode);

    flutterNode.connect(outGain);
    this.routeToRoom(outGain, 0.24);

    const stopAt = now + dur + 0.04;
    whiteSrc.start(now, randRange(0, 0.8));
    pinkSrc.start(now, randRange(0, 0.8));
    flutterLfo.start(now);

    whiteSrc.stop(stopAt);
    pinkSrc.stop(stopAt);
    flutterLfo.stop(stopAt);
  }

  /**
   * Realistic human finger snap: crisp finger-nail transient + hollow palm-cavity pop.
   */
  playSnap(): void {
    const ctx = this.getCtx();
    if (!ctx || !this.whiteNoiseBuf) return;
    const now = ctx.currentTime;

    // 1. Crisp finger-skin impact transient (~4ms)
    const clickSrc = ctx.createBufferSource();
    clickSrc.buffer = this.whiteNoiseBuf;
    const clickBP = ctx.createBiquadFilter();
    clickBP.type = 'bandpass';
    clickBP.frequency.value = randRange(2900, 3600);
    clickBP.Q.value = 2.2;
    const clickGain = ctx.createGain();
    clickGain.gain.setValueAtTime(0.32, now);
    clickGain.gain.exponentialRampToValueAtTime(0.001, now + 0.016);

    clickSrc.connect(clickBP);
    clickBP.connect(clickGain);

    // 2. Hollow palm-cavity resonant pop
    const popSrc = ctx.createBufferSource();
    popSrc.buffer = this.whiteNoiseBuf;
    const popBP = ctx.createBiquadFilter();
    popBP.type = 'bandpass';
    popBP.frequency.setValueAtTime(randRange(1180, 1380), now);
    popBP.frequency.exponentialRampToValueAtTime(760, now + 0.032);
    popBP.Q.value = 5.5;
    const popGain = ctx.createGain();
    popGain.gain.setValueAtTime(0.001, now);
    popGain.gain.linearRampToValueAtTime(0.34, now + 0.004);
    popGain.gain.exponentialRampToValueAtTime(0.001, now + 0.038);

    popSrc.connect(popBP);
    popBP.connect(popGain);

    const sum = ctx.createGain();
    clickGain.connect(sum);
    popGain.connect(sum);
    this.routeToRoom(sum, 0.25);

    clickSrc.start(now, randRange(0, 1.0));
    popSrc.start(now, randRange(0, 1.0));
    clickSrc.stop(now + 0.025);
    popSrc.stop(now + 0.05);
  }

  /**
   * Realistic knocked-prop crash / clatter (mug, planter, book hitting wooden floor).
   */
  playCrash(): void {
    const ctx = this.getCtx();
    if (!ctx || !this.whiteNoiseBuf) return;
    const now = ctx.currentTime;

    const impacts = [
      { delay: 0, amp: 0.26, thudHz: 175, clackHz: 1850 },
      { delay: 0.085, amp: 0.14, thudHz: 210, clackHz: 2250 },
      { delay: 0.155, amp: 0.075, thudHz: 245, clackHz: 2600 },
    ];

    for (const hit of impacts) {
      const t = now + hit.delay;

      // Wooden floor thump
      const thud = ctx.createOscillator();
      thud.type = 'triangle';
      thud.frequency.setValueAtTime(hit.thudHz * randRange(0.92, 1.08), t);
      thud.frequency.exponentialRampToValueAtTime(58, t + 0.09);
      const thudGain = ctx.createGain();
      thudGain.gain.setValueAtTime(hit.amp * 0.75, t);
      thudGain.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
      thud.connect(thudGain);
      this.routeToRoom(thudGain, 0.34);
      thud.start(t);
      thud.stop(t + 0.11);

      // Ceramic/hard-surface clatter transient
      const clackSrc = ctx.createBufferSource();
      clackSrc.buffer = this.whiteNoiseBuf;
      const clackBP = ctx.createBiquadFilter();
      clackBP.type = 'bandpass';
      clackBP.frequency.value = hit.clackHz * randRange(0.9, 1.12);
      clackBP.Q.value = 3.2;
      const clackGain = ctx.createGain();
      clackGain.gain.setValueAtTime(hit.amp, t);
      clackGain.gain.exponentialRampToValueAtTime(0.001, t + 0.045);

      clackSrc.connect(clackBP);
      clackBP.connect(clackGain);
      this.routeToRoom(clackGain, 0.32);
      clackSrc.start(t, randRange(0, 1.0));
      clackSrc.stop(t + 0.055);
    }
  }

  /**
   * Realistic food pouring into ceramic bowl (dry kibble cascade vs wet food plop).
   */
  playFoodPour(foodId?: string): void {
    const ctx = this.getCtx();
    if (!ctx || !this.whiteNoiseBuf) return;
    const now = ctx.currentTime;

    const isWet = foodId === 'wet_pate' || foodId === 'tuna_puree' || foodId === 'goat_milk';

    if (isWet) {
      // Soft wet scoop / pour into ceramic bowl
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(240, now);
      osc.frequency.exponentialRampToValueAtTime(520, now + 0.09);
      osc.frequency.exponentialRampToValueAtTime(310, now + 0.16);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.12, now + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      osc.connect(gain);
      this.routeToRoom(gain, 0.22);
      osc.start(now);
      osc.stop(now + 0.19);
      return;
    }

    // Dry kibble/treat cascade rattling into a ceramic bowl
    const pelletCount = 9;
    for (let i = 0; i < pelletCount; i++) {
      const t = now + i * 0.028 + randRange(0, 0.018);
      const src = ctx.createBufferSource();
      src.buffer = this.whiteNoiseBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = randRange(2400, 4800);
      bp.Q.value = 5.5;

      const g = ctx.createGain();
      const amp = randRange(0.06, 0.13) * (1 - i / (pelletCount * 1.4));
      g.gain.setValueAtTime(amp, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.022);

      src.connect(bp);
      bp.connect(g);
      this.routeToRoom(g, 0.24);
      src.start(t, randRange(0, 1.0));
      src.stop(t + 0.028);
    }

    // Subtle ceramic bowl ping
    const ping = ctx.createOscillator();
    ping.type = 'sine';
    ping.frequency.value = randRange(1380, 1520);
    const pingGain = ctx.createGain();
    pingGain.gain.setValueAtTime(0.032, now + 0.02);
    pingGain.gain.exponentialRampToValueAtTime(0.0005, now + 0.18);
    ping.connect(pingGain);
    this.routeToRoom(pingGain, 0.25);
    ping.start(now + 0.02);
    ping.stop(now + 0.2);
  }

  /**
   * Subtle realistic nibbling / crunching when a cat eats from your hand.
   */
  playEatCrunch(isWet = false): void {
    const ctx = this.getCtx();
    if (!ctx || !this.whiteNoiseBuf) return;
    const now = ctx.currentTime;
    const bites = isWet ? 2 : 3;

    for (let i = 0; i < bites; i++) {
      const t = now + i * randRange(0.11, 0.15);
      const src = ctx.createBufferSource();
      src.buffer = this.whiteNoiseBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = isWet ? randRange(950, 1450) : randRange(2200, 3800);
      bp.Q.value = isWet ? 1.8 : 2.6;

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(isWet ? 0.045 : 0.08, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t + (isWet ? 0.055 : 0.042));

      src.connect(bp);
      bp.connect(g);
      this.routeToRoom(g, 0.12);
      src.start(t, randRange(0, 1.0));
      src.stop(t + 0.065);
    }
  }

  /**
   * Realistic per-toy foley sounds (jingle ball, plush mouse, crinkle tunnel, wooden puzzle, laser click, feather swoosh).
   */
  playToySound(toyId: string): void {
    const ctx = this.getCtx();
    if (!ctx || !this.whiteNoiseBuf || !this.pinkNoiseBuf) return;
    const now = ctx.currentTime;

    if (toyId === 'rolling_ball') {
      // Soft plastic bounce + delicate jingle bell inside
      this.playSoftPlace();
      const bellPartials = [3120, 4480, 5890];
      bellPartials.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = freq * randRange(0.98, 1.02);
        const g = ctx.createGain();
        const t = now + 0.015 + idx * 0.012;
        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(0.045 / (idx + 1), t + 0.005);
        g.gain.exponentialRampToValueAtTime(0.0005, t + 0.24);
        osc.connect(g);
        this.routeToRoom(g, 0.3);
        osc.start(t);
        osc.stop(t + 0.26);
      });
      return;
    }

    if (toyId === 'crinkle_tunnel') {
      // Crisp Mylar / paper tunnel crinkle bursts
      for (let i = 0; i < 6; i++) {
        const t = now + i * 0.032 + randRange(0, 0.015);
        const src = ctx.createBufferSource();
        src.buffer = this.whiteNoiseBuf;
        const hp = ctx.createBiquadFilter();
        hp.type = 'bandpass';
        hp.frequency.value = randRange(3800, 7400);
        hp.Q.value = 3.0;
        const g = ctx.createGain();
        g.gain.setValueAtTime(randRange(0.06, 0.11), t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.026);
        src.connect(hp);
        hp.connect(g);
        this.routeToRoom(g, 0.22);
        src.start(t, randRange(0, 1.0));
        src.stop(t + 0.032);
      }
      return;
    }

    if (toyId === 'laser_pointer') {
      // Tiny crisp plastic click
      const src = ctx.createBufferSource();
      src.buffer = this.whiteNoiseBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 4200;
      bp.Q.value = 4.0;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.12, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.012);
      src.connect(bp);
      bp.connect(g);
      this.routeToRoom(g, 0.14);
      src.start(now, randRange(0, 1.0));
      src.stop(now + 0.018);
      return;
    }

    if (toyId === 'feather_wand') {
      // Soft feather-air swoosh
      const src = ctx.createBufferSource();
      src.buffer = this.pinkNoiseBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(650, now);
      bp.frequency.exponentialRampToValueAtTime(1650, now + 0.08);
      bp.frequency.exponentialRampToValueAtTime(520, now + 0.18);
      bp.Q.value = 1.4;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.09, now + 0.06);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
      src.connect(bp);
      bp.connect(g);
      this.routeToRoom(g, 0.2);
      src.start(now, randRange(0, 1.0));
      src.stop(now + 0.21);
      return;
    }

    // catnip_mouse, leaf_puzzle, treat_maze -> soft plush/wood placement thud
    this.playSoftPlace();
  }

  /**
   * Soft wooden/table placement thud when setting an item or prop down.
   */
  playSoftPlace(): void {
    const ctx = this.getCtx();
    if (!ctx || !this.pinkNoiseBuf) return;
    const now = ctx.currentTime;

    const thud = ctx.createOscillator();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(randRange(165, 205), now);
    thud.frequency.exponentialRampToValueAtTime(72, now + 0.065);
    const thudGain = ctx.createGain();
    thudGain.gain.setValueAtTime(0.11, now);
    thudGain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);

    thud.connect(thudGain);
    this.routeToRoom(thudGain, 0.2);
    thud.start(now);
    thud.stop(now + 0.085);
  }

  /**
   * Warm acoustic kalimba / wooden marimba chime for puzzle solves & positive milestones.
   */
  playChime(): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99]; // C5, E5, G5

    notes.forEach((freq, idx) => {
      const t = now + idx * 0.075;

      // Fundamental warm woody tone
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq;

      // Soft mallet overtone (decays faster than fundamental like a real marimba/kalimba)
      const overtone = ctx.createOscillator();
      overtone.type = 'triangle';
      overtone.frequency.value = freq * 2.0;

      const overtoneGain = ctx.createGain();
      overtoneGain.gain.setValueAtTime(0.025, t);
      overtoneGain.gain.exponentialRampToValueAtTime(0.0005, t + 0.08);

      const mainGain = ctx.createGain();
      mainGain.gain.setValueAtTime(0.0008, t);
      mainGain.gain.linearRampToValueAtTime(0.075, t + 0.012);
      mainGain.gain.exponentialRampToValueAtTime(0.0006, t + 0.42);

      osc.connect(mainGain);
      overtone.connect(overtoneGain);
      overtoneGain.connect(mainGain);
      this.routeToRoom(mainGain, 0.36);

      osc.start(t);
      overtone.start(t);
      osc.stop(t + 0.45);
      overtone.stop(t + 0.12);
    });
  }
}

export const soundEngine = new SoundEngine();
