// Pure domain logic for Mandarin Browser site permissions & download detection -> M-Disk File Manager

export type BrowserPermissionKey =
  | 'microphone'
  | 'camera'
  | 'geolocation'
  | 'notifications'
  | 'clipboard'
  | 'midi';

export type BrowserPermissionSetting = 'allow' | 'ask' | 'block';

export type BrowserPermissionsMap = Record<BrowserPermissionKey, BrowserPermissionSetting>;

export interface BrowserPermissionDescriptor {
  key: BrowserPermissionKey;
  label: string;
  description: string;
  cdpType: string;
  navigatorName: string;
}

export interface BrowserDownloadRecord {
  id: string;
  filename: string;
  diskPath: string;
  url: string;
  mimeType: string;
  byteSize: number;
  createdAt: string;
  status: 'completed' | 'failed';
  content: string;
  isBinary: boolean;
}

export const DEFAULT_BROWSER_PERMISSIONS: BrowserPermissionsMap = {
  microphone: 'ask',
  camera: 'ask',
  geolocation: 'block',
  notifications: 'ask',
  clipboard: 'allow',
  midi: 'ask',
};

export const BROWSER_PERMISSION_ITEMS: BrowserPermissionDescriptor[] = [
  {
    key: 'microphone',
    label: 'Microphone',
    description: 'Virtual VM audio input stream',
    cdpType: 'audioCapture',
    navigatorName: 'microphone',
  },
  {
    key: 'camera',
    label: 'Webcam',
    description: 'Virtual VM camera feed',
    cdpType: 'videoCapture',
    navigatorName: 'camera',
  },
  {
    key: 'geolocation',
    label: 'Location',
    description: 'Geolocation coordinates',
    cdpType: 'geolocation',
    navigatorName: 'geolocation',
  },
  {
    key: 'notifications',
    label: 'Notifications',
    description: 'Desktop notification alerts',
    cdpType: 'notifications',
    navigatorName: 'notifications',
  },
  {
    key: 'clipboard',
    label: 'Clipboard',
    description: 'Read and write clipboard text',
    cdpType: 'clipboardReadWrite',
    navigatorName: 'clipboard-read',
  },
  {
    key: 'midi',
    label: 'MIDI Devices',
    description: 'Web MIDI synthesizer ports',
    cdpType: 'midi',
    navigatorName: 'midi',
  },
];

export function sanitizeBrowserPermissions(
  input?: Partial<Record<string, unknown>>,
): BrowserPermissionsMap {
  const next: BrowserPermissionsMap = { ...DEFAULT_BROWSER_PERMISSIONS };
  if (!input || typeof input !== 'object') return next;

  for (const item of BROWSER_PERMISSION_ITEMS) {
    const val = input[item.key];
    if (val === 'allow' || val === 'ask' || val === 'block') {
      next[item.key] = val;
    }
  }
  return next;
}

export function toCdpGrantedPermissions(permissions: BrowserPermissionsMap): string[] {
  return BROWSER_PERMISSION_ITEMS.filter((item) => permissions[item.key] === 'allow').map(
    (item) => item.cdpType,
  );
}

export function toCdpPermissionEntries(
  permissions: BrowserPermissionsMap,
): Array<{ name: string; setting: 'granted' | 'denied' | 'prompt' }> {
  return BROWSER_PERMISSION_ITEMS.map((item) => ({
    name: item.navigatorName,
    setting:
      permissions[item.key] === 'allow'
        ? 'granted'
        : permissions[item.key] === 'block'
          ? 'denied'
          : 'prompt',
  }));
}

export function sanitizeDownloadFilename(rawName?: string): string {
  const base = (rawName || '')
    .replace(/\\/g, '/')
    .split('/')
    .pop()
    ?.trim() ?? '';

  const cleaned = base
    .replace(/[\x00-\x1f\x7f<>:"/\\|?*]+/g, '_')
    .replace(/^\.+/, '')
    .slice(0, 96);

  if (!cleaned || cleaned === '.' || cleaned === '..') {
    return 'download.bin';
  }
  return cleaned;
}

export function buildDownloadDiskPath(filename: string, homeDir = '/home/citruser'): string {
  const safeHome = homeDir && homeDir.startsWith('/') ? homeDir.replace(/\/+$/, '') : '/home/citruser';
  const safeName = sanitizeDownloadFilename(filename);
  return `${safeHome}/Downloads/${safeName}`;
}

export function inferMimeTypeFromFilename(filename: string): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.json')) return 'application/json';
  if (lower.endsWith('.txt') || lower.endsWith('.log') || lower.endsWith('.md')) return 'text/plain';
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'text/html';
  if (lower.endsWith('.csv')) return 'text/csv';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.kasm')) return 'text/x-kasm';
  if (lower.endsWith('.capp')) return 'text/x-citriapp';
  return 'application/octet-stream';
}

const MAX_MDISK_TEXT_CHARS = 128 * 1024;
const MAX_MDISK_BINARY_PREVIEW_BYTES = 16 * 1024;

export function formatDownloadedBytesForMDisk(
  bytes: Uint8Array,
  filename: string,
  url: string,
): { content: string; isBinary: boolean; mimeType: string } {
  const safeName = sanitizeDownloadFilename(filename);
  const mimeType = inferMimeTypeFromFilename(safeName);

  // Detect printable UTF-8 text (JSON, TXT, HTML, CSV, KASM, CAPP, SVG)
  let nonTextCount = 0;
  const checkLen = Math.min(bytes.length, 4096);
  for (let i = 0; i < checkLen; i++) {
    const b = bytes[i];
    if (b === 0) {
      nonTextCount += 100;
      break;
    }
    const isWhitespace = b === 9 || b === 10 || b === 13;
    const isPrintableAscii = b >= 32 && b <= 126;
    const isUtf8High = b >= 128;
    if (!isWhitespace && !isPrintableAscii && !isUtf8High) {
      nonTextCount++;
    }
  }

  const isBinary = checkLen > 0 && nonTextCount / checkLen > 0.08;
  if (!isBinary) {
    const decoder = new TextDecoder('utf-8', { fatal: false });
    const text = decoder.decode(bytes.subarray(0, MAX_MDISK_TEXT_CHARS));
    return { content: text, isBinary: false, mimeType };
  }

  const slice = bytes.subarray(0, MAX_MDISK_BINARY_PREVIEW_BYTES);
  const b64 =
    typeof Buffer !== 'undefined'
      ? Buffer.from(slice.buffer, slice.byteOffset, slice.byteLength).toString('base64')
      : '';

  const content = [
    `[BINARY FILE DOWNLOADED VIA MANDARIN BROWSER]`,
    `File: ${safeName}`,
    `MIME: ${mimeType}`,
    `Size: ${bytes.length} bytes`,
    `Source: ${url}`,
    ``,
    `Base64 (${slice.length} bytes stored):`,
    b64,
  ].join('\n');

  return { content, isBinary: true, mimeType };
}

export interface BrowserFileChooserRequest {
  id: string;
  url: string;
  multiple: boolean;
  accept: string;
}

export interface BrowserImportFilePayload {
  name: string;
  base64?: string;
  textContent?: string;
}

const MAX_IMPORT_FILE_BYTES = 5 * 1024 * 1024;
const MAX_IMPORT_FILES = 10;

export function decodeMDiskFileForImport(
  content: string,
  filename: string,
): { name: string; bytes: Uint8Array; base64: string } {
  const safeName = sanitizeDownloadFilename(filename);
  const marker = '[BINARY FILE DOWNLOADED VIA MANDARIN BROWSER]';
  if (content.startsWith(marker)) {
    const b64Match = content.match(/Base64\s*\([^)]+\):\s*\r?\n([A-Za-z0-9+/=\r\n]+)/);
    if (b64Match && b64Match[1]) {
      const cleanB64 = b64Match[1].replace(/\s+/g, '');
      if (typeof Buffer !== 'undefined') {
        const buf = Buffer.from(cleanB64, 'base64');
        return {
          name: safeName,
          bytes: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength),
          base64: cleanB64,
        };
      }
      const bin = atob(cleanB64);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return { name: safeName, bytes: out, base64: cleanB64 };
    }
  }

  const encoder = new TextEncoder();
  const bytes = encoder.encode(content);
  let base64 = '';
  if (typeof Buffer !== 'undefined') {
    base64 = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
  } else {
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    base64 = btoa(bin);
  }
  return { name: safeName, bytes, base64 };
}

export function validateImportFileList(
  rawFiles: unknown,
  multiple: boolean,
): { ok: true; files: Array<{ name: string; bytes: Uint8Array }> } | { ok: false; error: string } {
  if (!Array.isArray(rawFiles) || rawFiles.length === 0) {
    return { ok: false, error: 'At least one file is required for import.' };
  }
  const capped = multiple ? rawFiles.slice(0, MAX_IMPORT_FILES) : [rawFiles[0]];
  const parsed: Array<{ name: string; bytes: Uint8Array }> = [];

  for (const item of capped) {
    if (!item || typeof item !== 'object') {
      return { ok: false, error: 'Invalid file import entry.' };
    }
    const rec = item as BrowserImportFilePayload;
    const safeName = sanitizeDownloadFilename(typeof rec.name === 'string' ? rec.name : 'import.bin');
    let bytes: Uint8Array;

    if (typeof rec.base64 === 'string' && rec.base64.length > 0) {
      const clean = rec.base64.replace(/\s+/g, '');
      const buf = Buffer.from(clean, 'base64');
      if (buf.byteLength > MAX_IMPORT_FILE_BYTES) {
        return { ok: false, error: `${safeName} exceeds the 5 MB VM import limit.` };
      }
      bytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    } else if (typeof rec.textContent === 'string') {
      const enc = new TextEncoder().encode(rec.textContent);
      if (enc.byteLength > MAX_IMPORT_FILE_BYTES) {
        return { ok: false, error: `${safeName} exceeds the 5 MB VM import limit.` };
      }
      bytes = enc;
    } else {
      bytes = new Uint8Array(0);
    }
    parsed.push({ name: safeName, bytes });
  }

  return { ok: true, files: parsed };
}

