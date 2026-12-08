// YuzAUD (UzAud) — Custom 4-Channel Audio Processing Unit (APU) for Kisapu VM & MosambiOS
// Supports real Web Audio API synthesis + live PCM streaming from Chromium Playwright VM.

import { decodeBase64PcmToFloat32, estimatePcmStats } from './pcmAudio';

export type YuzAudWaveform = 'square' | 'triangle' | 'sawtooth' | 'noise';

export interface YuzAudChannel {
  id: number;
  name: string;
  waveform: YuzAudWaveform;
  freqHz: number;
  gain: number; // 0..1
  muted: boolean;
  active: boolean;
}

export interface YuzAudSnapshot {
  masterVolume: number;
  muted: boolean;
  sampleRate: number;
  notesPlayed: number;
  lastEvent: string;
  channels: YuzAudChannel[];
}

export class YuzAudApu {
  public masterVolume: number = 0.35;
  public muted: boolean = false;
  public sampleRate: number = 44100;
  public notesPlayed: number = 0;
  public lastEvent: string = 'APU Idle (44.1 kHz)';
  public channels: YuzAudChannel[] = [
    { id: 0, name: 'CH0 Pulse (BIOS)', waveform: 'square', freqHz: 880, gain: 0.4, muted: false, active: false },
    { id: 1, name: 'CH1 Triangle (Bass)', waveform: 'triangle', freqHz: 220, gain: 0.5, muted: false, active: false },
    { id: 2, name: 'CH2 Yuzu Synth', waveform: 'sawtooth', freqHz: 523.25, gain: 0.35, muted: false, active: false },
    { id: 3, name: 'CH3 LFSR Noise', waveform: 'noise', freqHz: 1200, gain: 0.25, muted: false, active: false },
  ];

  private audioCtx: AudioContext | null = null;
  private activeTimer: ReturnType<typeof setTimeout> | null = null;
  private nextPcmScheduleTime = 0;
  private lastPcmSamples: Float32Array | null = null;
  private lastPcmAt = 0;

  private ensureAudioContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    if (!this.audioCtx) {
      this.audioCtx = new Ctor();
    }
    if (this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
    }
    return this.audioCtx;
  }

  public unlockAudio(): void {
    const ctx = this.ensureAudioContext();
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
  }

  public setChannelFreq(channelId: number, freqHz: number): void {
    const ch = this.channels[channelId];
    if (!ch) return;
    ch.freqHz = Math.max(40, Math.min(8000, Number(freqHz) || 440));
  }

  public setChannelGain(channelId: number, gain: number): void {
    const ch = this.channels[channelId];
    if (!ch) return;
    ch.gain = Math.max(0, Math.min(1, Number(gain) || 0));
  }

  public toggleChannelMute(channelId: number): void {
    const ch = this.channels[channelId];
    if (!ch) return;
    ch.muted = !ch.muted;
  }

  public playTone(channelId: number, freqHz: number, durationMs = 180, label?: string): void {
    const ch = this.channels[channelId] ?? this.channels[0];
    const clampedFreq = Math.max(40, Math.min(8000, Number(freqHz) || ch.freqHz));
    ch.freqHz = clampedFreq;
    ch.active = true;
    this.notesPlayed += 1;
    this.lastEvent = label ?? `${ch.name} @ ${Math.round(clampedFreq)} Hz (${durationMs}ms)`;

    if (this.activeTimer) clearTimeout(this.activeTimer);
    this.activeTimer = setTimeout(() => {
      this.channels.forEach((c) => {
        c.active = false;
      });
    }, Math.min(durationMs, 400));

    if (this.muted || ch.muted || this.masterVolume <= 0) return;

    const ctx = this.ensureAudioContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const dur = Math.max(0.03, durationMs / 1000);
    const outGain = ctx.createGain();
    const vol = Math.max(0.001, this.masterVolume * ch.gain * 0.35);
    outGain.gain.setValueAtTime(vol, now);
    outGain.gain.exponentialRampToValueAtTime(0.0008, now + dur);
    outGain.connect(ctx.destination);

    if (ch.waveform === 'noise') {
      const len = Math.max(128, Math.floor(ctx.sampleRate * dur));
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      let lfsr = 0xace1;
      for (let i = 0; i < len; i++) {
        const bit = ((lfsr >> 0) ^ (lfsr >> 2) ^ (lfsr >> 3) ^ (lfsr >> 5)) & 1;
        lfsr = (lfsr >> 1) | (bit << 15);
        data[i] = (lfsr & 1 ? 1 : -1) * 0.5;
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(outGain);
      src.start(now);
      src.stop(now + dur);
    } else {
      const osc = ctx.createOscillator();
      osc.type = ch.waveform;
      osc.frequency.setValueAtTime(clampedFreq, now);
      osc.connect(outGain);
      osc.start(now);
      osc.stop(now + dur);
    }
  }

  public playBiosBeep(): void {
    this.playTone(0, 880, 120, 'BIOS POST Beep (880 Hz)');
  }

  public playMosambiChime(): void {
    // 3-note Kinnow Yuzu chime: C5 -> E5 -> G5
    this.playTone(2, 523.25, 140, 'MosambiOS Startup Chime');
    if (typeof window !== 'undefined') {
      window.setTimeout(() => this.playTone(2, 659.25, 140, 'MosambiOS Chime E5'), 110);
      window.setTimeout(() => this.playTone(2, 783.99, 240, 'MosambiOS Chime G5'), 220);
    }
  }

  public playPcmChunk(pcmBase64: string, sampleRate = 22050): number {
    const samples = decodeBase64PcmToFloat32(pcmBase64);
    if (samples.length === 0) return 0;

    const stats = estimatePcmStats(samples, sampleRate);
    const ch = this.channels[2];
    if (ch) {
      ch.freqHz = stats.estFreqHz;
      ch.active = true;
    }
    if (Date.now() - this.lastPcmAt > 350) {
      this.notesPlayed += 1;
    }
    this.lastPcmAt = Date.now();
    this.lastPcmSamples = samples;
    this.lastEvent = `Mandarin Browser PCM (${sampleRate} Hz · ${Math.round(stats.estFreqHz)} Hz)`;

    if (this.activeTimer) clearTimeout(this.activeTimer);
    this.activeTimer = setTimeout(() => {
      this.channels.forEach((c) => {
        c.active = false;
      });
    }, 260);

    if (this.muted || (ch && ch.muted) || this.masterVolume <= 0) {
      return samples.length;
    }

    const ctx = this.ensureAudioContext();
    if (!ctx) return samples.length;

    const buffer = ctx.createBuffer(1, samples.length, Math.max(8000, Math.min(96000, sampleRate)));
    buffer.getChannelData(0).set(samples);

    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const gain = ctx.createGain();
    gain.gain.value = Math.max(0.05, Math.min(1.5, this.masterVolume * 2.1));
    src.connect(gain);
    gain.connect(ctx.destination);

    const now = ctx.currentTime;
    if (this.nextPcmScheduleTime < now + 0.005 || this.nextPcmScheduleTime > now + 1.2) {
      this.nextPcmScheduleTime = now + 0.02;
    }
    src.start(this.nextPcmScheduleTime);
    this.nextPcmScheduleTime += buffer.duration;
    return samples.length;
  }

  public playDiskSeek(): void {
    this.playTone(3, 1400, 55, 'M-Disk Sector Seek Burst');
  }

  // Generate deterministic 64-sample waveform frame for oscilloscope visualization & testing
  public sampleWaveform(samples = 64, phaseOffset = 0): number[] {
    if (
      this.lastPcmSamples &&
      this.lastPcmSamples.length >= samples &&
      Date.now() - this.lastPcmAt < 450 &&
      !this.muted
    ) {
      const out: number[] = [];
      const stride = Math.max(1, Math.floor(this.lastPcmSamples.length / samples));
      for (let i = 0; i < samples; i++) {
        const idx = (i * stride) % this.lastPcmSamples.length;
        out.push(Math.max(-1, Math.min(1, this.lastPcmSamples[idx] * this.masterVolume * 2.2)));
      }
      return out;
    }

    const out: number[] = [];
    for (let i = 0; i < samples; i++) {
      let sum = 0;
      const t = (i + phaseOffset) / samples;
      for (const ch of this.channels) {
        if (ch.muted || this.muted) continue;
        const cycles = (ch.freqHz / 220) * t;
        const frac = cycles - Math.floor(cycles);
        let v = 0;
        if (ch.waveform === 'square') {
          v = frac < 0.5 ? 1 : -1;
        } else if (ch.waveform === 'triangle') {
          v = 1 - 4 * Math.abs(Math.round(frac - 0.25) - (frac - 0.25));
        } else if (ch.waveform === 'sawtooth') {
          v = 2 * frac - 1;
        } else {
          // Deterministic pseudo-noise
          v = Math.sin((i + 1) * 12.9898 + phaseOffset * 78.233) * 0.7;
        }
        const weight = ch.active ? ch.gain * 1.15 : ch.gain * 0.35;
        sum += v * weight;
      }
      out.push(Math.max(-1, Math.min(1, sum * this.masterVolume * 1.4)));
    }
    return out;
  }

  public exportSnapshot(): YuzAudSnapshot {
    return {
      masterVolume: this.masterVolume,
      muted: this.muted,
      sampleRate: this.sampleRate,
      notesPlayed: this.notesPlayed,
      lastEvent: this.lastEvent,
      channels: this.channels.map((c) => ({ ...c })),
    };
  }

  public importSnapshot(snap: YuzAudSnapshot): void {
    this.masterVolume = Number(snap.masterVolume ?? 0.35);
    this.muted = Boolean(snap.muted);
    this.sampleRate = Number(snap.sampleRate ?? 44100);
    this.notesPlayed = Number(snap.notesPlayed ?? 0);
    this.lastEvent = snap.lastEvent || 'Restored YuzAUD state';
    if (Array.isArray(snap.channels) && snap.channels.length === 4) {
      this.channels = snap.channels.map((c) => ({ ...c, active: false }));
    }
  }
}
