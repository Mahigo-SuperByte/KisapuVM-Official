import type { KisapuCpuSnapshot } from './kisapuCpu';
import type { MDiskNode } from './mdiskFs';
import type { YuzAudSnapshot } from './yuzAudApu';

export type HexSnapshotFormat = 'hexitra' | 'citral';
export type CursorTheme = 'citrus-arrow' | 'precision-cross' | 'clementine-pixel';
export type BootTarget = 'mosambios' | 'bios-setup' | 'kisapu-baremetal';

export interface VmStateSnapshot {
  version: number;
  createdAt: string;
  bootTarget: BootTarget;
  cursorTheme: CursorTheme;
  wallpaperId: string;
  installedAppIds: string[];
  cpu: KisapuCpuSnapshot;
  mdiskNodes: MDiskNode[];
  yuzAud?: YuzAudSnapshot;
}

export interface EncodedSnapshotResult {
  format: HexSnapshotFormat;
  checksum: string;
  byteSize: number;
  payload: string;
}

// Deterministic CRC32 over UTF-8 string/bytes
export function computeCrc32(bytes: Uint8Array): string {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc ^= bytes[i];
    for (let j = 0; j < 8; j++) {
      const mask = -(crc & 1);
      crc = (crc >>> 1) ^ (0xedb88320 & mask);
    }
  }
  return ((crc ^ 0xffffffff) >>> 0).toString(16).toUpperCase().padStart(8, '0');
}

function rleEncodeToHex(bytes: number[]): string {
  const parts: string[] = [];
  let i = 0;
  while (i < bytes.length) {
    const val = bytes[i] & 0xff;
    let count = 1;
    while (i + count < bytes.length && (bytes[i + count] & 0xff) === val && count < 255) {
      count++;
    }
    parts.push(
      count.toString(16).padStart(2, '0') + val.toString(16).padStart(2, '0'),
    );
    i += count;
  }
  return parts.join('');
}

function rleDecodeFromHex(hexStr: string): number[] {
  const out: number[] = [];
  for (let i = 0; i + 3 < hexStr.length; i += 4) {
    const count = parseInt(hexStr.slice(i, i + 2), 16);
    const val = parseInt(hexStr.slice(i + 2, i + 4), 16);
    for (let k = 0; k < count; k++) {
      out.push(val);
    }
  }
  return out;
}

function rleDecodeBytes(pairs: number[]): number[] {
  const out: number[] = [];
  for (let i = 0; i + 1 < pairs.length; i += 2) {
    const count = pairs[i];
    const val = pairs[i + 1];
    for (let k = 0; k < count; k++) {
      out.push(val);
    }
  }
  return out;
}

function compressSnapshotForWire(snapshot: VmStateSnapshot): string {
  const wire = {
    ...snapshot,
    cpu: {
      ...snapshot.cpu,
      ramRleHex: rleEncodeToHex(snapshot.cpu.ramBytes),
      vramRleHex: rleEncodeToHex(snapshot.cpu.vramBytes),
      ramBytes: undefined,
      vramBytes: undefined,
    },
  };
  return JSON.stringify(wire);
}

function decompressSnapshotFromWire(jsonStr: string): VmStateSnapshot {
  const parsed = JSON.parse(jsonStr);
  if (!parsed || typeof parsed !== 'object' || !parsed.cpu || !Array.isArray(parsed.mdiskNodes)) {
    throw new Error('Malformed VM snapshot structure');
  }
  const ramBytes =
    typeof parsed.cpu.ramRleHex === 'string'
      ? rleDecodeFromHex(parsed.cpu.ramRleHex)
      : Array.isArray(parsed.cpu.ramRle)
        ? rleDecodeBytes(parsed.cpu.ramRle)
        : Array.isArray(parsed.cpu.ramBytes)
          ? parsed.cpu.ramBytes
          : [];
  const vramBytes =
    typeof parsed.cpu.vramRleHex === 'string'
      ? rleDecodeFromHex(parsed.cpu.vramRleHex)
      : Array.isArray(parsed.cpu.vramRle)
        ? rleDecodeBytes(parsed.cpu.vramRle)
        : Array.isArray(parsed.cpu.vramBytes)
          ? parsed.cpu.vramBytes
          : [];
  return {
    version: parsed.version ?? 1,
    createdAt: parsed.createdAt ?? new Date().toISOString(),
    bootTarget: parsed.bootTarget ?? 'mosambios',
    cursorTheme: parsed.cursorTheme ?? 'citrus-arrow',
    wallpaperId: parsed.wallpaperId ?? 'topographic',
    installedAppIds: Array.isArray(parsed.installedAppIds) ? parsed.installedAppIds : [],
    cpu: {
      ...parsed.cpu,
      ramBytes,
      vramBytes,
    },
    mdiskNodes: parsed.mdiskNodes,
    yuzAud: parsed.yuzAud,
  };
}

// Hexitra Custom Hexadecimal Alphabet (uses custom citrus-shifted nibble mapping + position salt)
const HEXITRA_DIGITS = '0123456789ABCDEF';

export function encodeHexitra(snapshot: VmStateSnapshot): EncodedSnapshotResult {
  const json = compressSnapshotForWire(snapshot);
  const bytes = new TextEncoder().encode(json);
  const checksum = computeCrc32(bytes);

  const chunks: string[] = [];
  let lineBuf = '';
  for (let i = 0; i < bytes.length; i++) {
    const salted = (bytes[i] ^ (0xc7 + (i % 29))) & 0xff;
    const hi = (salted >> 4) & 0x0f;
    const lo = salted & 0x0f;
    lineBuf += HEXITRA_DIGITS[hi] + HEXITRA_DIGITS[lo];
    if ((i + 1) % 32 === 0) {
      chunks.push(lineBuf);
      lineBuf = '';
    }
  }
  if (lineBuf) chunks.push(lineBuf);

  const payload = `HXTR1|CRC=${checksum}|LEN=${bytes.length}\n${chunks.join('\n')}\n::END-HEXITRA`;
  return {
    format: 'hexitra',
    checksum,
    byteSize: bytes.length,
    payload,
  };
}

// Citral Custom Hexadecimal Format (lowercase RLE-burst nibble encoding)
const CITRAL_DIGITS = '0123456789abcdef';

export function encodeCitral(snapshot: VmStateSnapshot): EncodedSnapshotResult {
  const json = compressSnapshotForWire(snapshot);
  const bytes = new TextEncoder().encode(json);
  const checksum = computeCrc32(bytes);

  const lines: string[] = [];
  let lineBuf = '';
  let i = 0;
  while (i < bytes.length) {
    const val = (bytes[i] ^ 0x5a) & 0xff;
    let run = 1;
    while (i + run < bytes.length && ((bytes[i + run] ^ 0x5a) & 0xff) === val && run < 255) {
      run++;
    }
    const byteHex = CITRAL_DIGITS[(val >> 4) & 0x0f] + CITRAL_DIGITS[val & 0x0f];
    const token =
      run >= 4
        ? `!${CITRAL_DIGITS[(run >> 4) & 0x0f]}${CITRAL_DIGITS[run & 0x0f]}${byteHex}`
        : byteHex.repeat(run);
    lineBuf += token;
    if (lineBuf.length >= 64) {
      lines.push(lineBuf);
      lineBuf = '';
    }
    i += run;
  }
  if (lineBuf) lines.push(lineBuf);

  const payload = `CTRL1|CRC=${checksum}|LEN=${bytes.length}\n${lines.join('\n')}\n::END-CITRAL`;
  return {
    format: 'citral',
    checksum,
    byteSize: bytes.length,
    payload,
  };
}

export function encodeVmSnapshot(
  snapshot: VmStateSnapshot,
  format: HexSnapshotFormat,
): EncodedSnapshotResult {
  return format === 'citral' ? encodeCitral(snapshot) : encodeHexitra(snapshot);
}

export function decodeVmSnapshot(payload: string): {
  format: HexSnapshotFormat;
  checksum: string;
  snapshot: VmStateSnapshot;
} {
  const trimmed = payload.trim();
  const lines = trimmed.split(/\r?\n/);
  if (lines.length < 3) {
    throw new Error('Invalid Hexitra/Citral snapshot envelope');
  }

  const header = lines[0].trim();
  const footer = lines[lines.length - 1].trim();
  const body = lines.slice(1, -1).join('').replace(/\s+/g, '');

  const match = header.match(/^(HXTR1|CTRL1)\|CRC=([0-9A-F]{8})\|LEN=(\d+)$/);
  if (!match) {
    throw new Error('Unrecognized Hexitra/Citral header signature');
  }

  const [, magic, expectedCrc, lenStr] = match;
  const expectedLen = parseInt(lenStr, 10);

  if (magic === 'HXTR1') {
    if (footer !== '::END-HEXITRA') {
      throw new Error('Missing ::END-HEXITRA trailer');
    }
    if (body.length % 2 !== 0) {
      throw new Error('Corrupted Hexitra hex stream length');
    }
    const byteCount = body.length / 2;
    const out = new Uint8Array(byteCount);
    for (let i = 0; i < byteCount; i++) {
      const hi = HEXITRA_DIGITS.indexOf(body[i * 2].toUpperCase());
      const lo = HEXITRA_DIGITS.indexOf(body[i * 2 + 1].toUpperCase());
      if (hi < 0 || lo < 0) {
        throw new Error(`Invalid Hexitra hex digit at offset ${i}`);
      }
      const salted = (hi << 4) | lo;
      out[i] = (salted ^ (0xc7 + (i % 29))) & 0xff;
    }
    if (out.length !== expectedLen) {
      throw new Error(`Hexitra length mismatch: expected ${expectedLen}, got ${out.length}`);
    }
    const actualCrc = computeCrc32(out);
    if (actualCrc !== expectedCrc) {
      throw new Error(`Hexitra CRC32 mismatch: expected ${expectedCrc}, got ${actualCrc}`);
    }
    const jsonStr = new TextDecoder().decode(out);
    return {
      format: 'hexitra',
      checksum: actualCrc,
      snapshot: decompressSnapshotFromWire(jsonStr),
    };
  }

  // CTRL1 (Citral)
  if (footer !== '::END-CITRAL') {
    throw new Error('Missing ::END-CITRAL trailer');
  }

  const decoded: number[] = [];
  let p = 0;
  while (p < body.length) {
    if (body[p] === '!') {
      const rHi = CITRAL_DIGITS.indexOf(body[p + 1]?.toLowerCase() ?? '');
      const rLo = CITRAL_DIGITS.indexOf(body[p + 2]?.toLowerCase() ?? '');
      const vHi = CITRAL_DIGITS.indexOf(body[p + 3]?.toLowerCase() ?? '');
      const vLo = CITRAL_DIGITS.indexOf(body[p + 4]?.toLowerCase() ?? '');
      if (rHi < 0 || rLo < 0 || vHi < 0 || vLo < 0) {
        throw new Error(`Invalid Citral RLE token at offset ${p}`);
      }
      const count = (rHi << 4) | rLo;
      const val = (((vHi << 4) | vLo) ^ 0x5a) & 0xff;
      for (let k = 0; k < count; k++) decoded.push(val);
      p += 5;
    } else {
      const vHi = CITRAL_DIGITS.indexOf(body[p]?.toLowerCase() ?? '');
      const vLo = CITRAL_DIGITS.indexOf(body[p + 1]?.toLowerCase() ?? '');
      if (vHi < 0 || vLo < 0) {
        throw new Error(`Invalid Citral hex byte at offset ${p}`);
      }
      decoded.push((((vHi << 4) | vLo) ^ 0x5a) & 0xff);
      p += 2;
    }
  }

  const out = new Uint8Array(decoded);
  if (out.length !== expectedLen) {
    throw new Error(`Citral length mismatch: expected ${expectedLen}, got ${out.length}`);
  }
  const actualCrc = computeCrc32(out);
  if (actualCrc !== expectedCrc) {
    throw new Error(`Citral CRC32 mismatch: expected ${expectedCrc}, got ${actualCrc}`);
  }
  const jsonStr = new TextDecoder().decode(out);
  return {
    format: 'citral',
    checksum: actualCrc,
    snapshot: decompressSnapshotFromWire(jsonStr),
  };
}
