import { TickEvents, World } from '../sim/world';

/**
 * Procedural Web Audio API sonification engine (NEON SYNTH).
 * Turns live population dynamics, births, horizontal gene splices, and predation
 * into a reactive cyberpunk ambient soundscape with zero external audio assets.
 */
export class NeonSynth {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private droneFilter: BiquadFilterNode | null = null;
  private droneOsc1: OscillatorNode | null = null;
  private droneOsc2: OscillatorNode | null = null;
  public enabled = false;
  private lastNoteTime = 0;

  // D minor pentatonic / cyberpunk harmonic scale (Hz)
  private static readonly SCALE = [146.83, 174.61, 220.0, 261.63, 293.66, 349.23, 440.0, 523.25, 587.33];

  public toggle(): boolean {
    if (!this.enabled) {
      this.start();
    } else {
      this.stop();
    }
    return this.enabled;
  }

  public start(): void {
    if (this.enabled) return;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.001;
      this.masterGain.connect(this.ctx.destination);

      this.droneFilter = this.ctx.createBiquadFilter();
      this.droneFilter.type = 'lowpass';
      this.droneFilter.frequency.value = 260;
      this.droneFilter.Q.value = 3.5;

      const droneGain = this.ctx.createGain();
      droneGain.gain.value = 0.14;
      this.droneFilter.connect(droneGain);
      droneGain.connect(this.masterGain);

      this.droneOsc1 = this.ctx.createOscillator();
      this.droneOsc1.type = 'sawtooth';
      this.droneOsc1.frequency.value = 73.42; // D2
      this.droneOsc1.connect(this.droneFilter);
      this.droneOsc1.start();

      this.droneOsc2 = this.ctx.createOscillator();
      this.droneOsc2.type = 'triangle';
      this.droneOsc2.frequency.value = 110.25; // A2 slightly detuned
      this.droneOsc2.connect(this.droneFilter);
      this.droneOsc2.start();
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.cancelScheduledValues(this.ctx.currentTime);
      this.masterGain.gain.linearRampToValueAtTime(0.32, this.ctx.currentTime + 0.35);
    }
    this.enabled = true;
  }

  public stop(): void {
    if (!this.enabled) return;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.cancelScheduledValues(this.ctx.currentTime);
      this.masterGain.gain.linearRampToValueAtTime(0.0001, this.ctx.currentTime + 0.2);
    }
    this.enabled = false;
  }

  public update(world: World, events: TickEvents): void {
    if (!this.enabled || !this.ctx || !this.masterGain || !this.droneFilter) return;

    const now = this.ctx.currentTime;
    // Modulate ambient drone cutoff with biodiversity & biomass
    const targetCutoff = 160 + Math.min(720, world.shannonDiversity * 220 + world.aliveCount * 0.12);
    this.droneFilter.frequency.setTargetAtTime(targetCutoff, now, 0.25);

    if (now - this.lastNoteTime < 0.085) return;

    if (events.splices > 0) {
      // Shimmering high FM-like ping on horizontal gene transfer
      const freq = NeonSynth.SCALE[(world.tick + events.splices) % NeonSynth.SCALE.length] * 2;
      this.playPluck(freq, 0.09, 0.26, 'sine');
      this.lastNoteTime = now;
    } else if (events.kills > 0) {
      // Deep sub-pulse on predation
      this.playPluck(65.41 + (events.kills % 4) * 8, 0.14, 0.18, 'triangle');
      this.lastNoteTime = now;
    } else if (events.births > 1) {
      const idx = (world.aliveCount + world.tick) % NeonSynth.SCALE.length;
      this.playPluck(NeonSynth.SCALE[idx], 0.055, 0.22, 'triangle');
      this.lastNoteTime = now;
    }
  }

  public playInterventionAlarm(): void {
    if (!this.enabled || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(440, now);
    osc.frequency.exponentialRampToValueAtTime(220, now + 0.35);
    g.gain.setValueAtTime(0.16, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.4);
  }

  private playPluck(freq: number, volume: number, duration: number, type: OscillatorType): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(volume, now + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0008, now + duration);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }
}
