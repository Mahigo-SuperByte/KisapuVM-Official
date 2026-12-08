// Real-time Int16 PCM encoder/decoder & telemetry for Playwright VM -> YuzAUD audio streaming

const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
  }
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i] ?? 0;
    const b1 = bytes[i + 1] ?? 0;
    const b2 = bytes[i + 2] ?? 0;
    const triplet = (b0 << 16) | (b1 << 8) | b2;
    out += BASE64_CHARS[(triplet >> 18) & 63];
    out += BASE64_CHARS[(triplet >> 12) & 63];
    out += i + 1 < bytes.length ? BASE64_CHARS[(triplet >> 6) & 63] : '=';
    out += i + 2 < bytes.length ? BASE64_CHARS[triplet & 63] : '=';
  }
  return out;
}

export function base64ToBytes(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    const buf = Buffer.from(b64, 'base64');
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

export function encodeFloat32PcmToBase64(
  samples: ArrayLike<number>,
  downsampleFactor = 2,
): { base64: string; peak: number; sampleCount: number } | null {
  const step = Math.max(1, Math.floor(downsampleFactor));
  const outCount = Math.floor(samples.length / step);
  if (outCount <= 0) return null;

  let peak = 0;
  for (let i = 0; i < samples.length; i++) {
    const a = Math.abs(samples[i] || 0);
    if (a > peak) peak = a;
  }
  if (peak < 0.0015) return null;

  const bytes = new Uint8Array(outCount * 2);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < outCount; i++) {
    const idx = i * step;
    let sum = 0;
    for (let k = 0; k < step; k++) {
      sum += samples[idx + k] || 0;
    }
    const avg = Math.max(-1, Math.min(1, sum / step));
    const int16 = avg < 0 ? Math.round(avg * 32768) : Math.round(avg * 32767);
    view.setInt16(i * 2, int16, true);
  }

  return {
    base64: bytesToBase64(bytes),
    peak,
    sampleCount: outCount,
  };
}

export function decodeBase64PcmToFloat32(base64: string): Float32Array {
  if (!base64) return new Float32Array(0);
  const bytes = base64ToBytes(base64);
  const count = Math.floor(bytes.length / 2);
  const out = new Float32Array(count);
  const view = new DataView(bytes.buffer, bytes.byteOffset, count * 2);
  for (let i = 0; i < count; i++) {
    out[i] = view.getInt16(i * 2, true) / 32768;
  }
  return out;
}

export function estimatePcmStats(
  samples: ArrayLike<number>,
  sampleRate: number,
): { peak: number; estFreqHz: number } {
  let peak = 0;
  let zeroCrossings = 0;
  let prev = samples[0] ?? 0;
  for (let i = 0; i < samples.length; i++) {
    const v = samples[i] || 0;
    const a = Math.abs(v);
    if (a > peak) peak = a;
    if ((prev < 0 && v >= 0) || (prev >= 0 && v < 0)) {
      zeroCrossings++;
    }
    prev = v;
  }
  const durSec = samples.length / Math.max(1, sampleRate);
  const estFreqHz =
    zeroCrossings > 1 && durSec > 0 ? Math.round(zeroCrossings / (2 * durSec)) : 440;
  return { peak, estFreqHz: Math.max(40, Math.min(8000, estFreqHz)) };
}
