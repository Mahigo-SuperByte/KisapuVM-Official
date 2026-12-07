// Safe JSON response helpers & static-host (EdgeOne Pages) Manduck local vault fallback

import type { HexSnapshotFormat } from './hexitraCodec';

export interface SafeFetchResult<T> {
  ok: boolean;
  status: number;
  isStaticFallback: boolean;
  data?: T;
  error?: string;
}

export function isJsonResponse(headers: Pick<Headers, 'get'>): boolean {
  const ct = (headers.get('content-type') || '').toLowerCase();
  return ct.includes('application/json');
}

export async function safeFetchJson<T>(
  url: string,
  init?: RequestInit,
): Promise<SafeFetchResult<T>> {
  try {
    const res = await fetch(url, init);
    if (!isJsonResponse(res.headers)) {
      // Static hosts (e.g. EdgeOne Pages SPA rewrites) return 200 text/html (<!doctype html>)
      return {
        ok: false,
        status: res.status,
        isStaticFallback: true,
        error: 'Backend API unavailable in static hosting mode',
      };
    }
    const text = await res.text();
    const trimmed = text.trim();
    if (trimmed.startsWith('<')) {
      return {
        ok: false,
        status: res.status,
        isStaticFallback: true,
        error: 'Received HTML instead of JSON API response',
      };
    }
    const data = JSON.parse(trimmed) as T;
    if (!res.ok) {
      const errMsg =
        typeof (data as { error?: unknown })?.error === 'string'
          ? (data as { error: string }).error
          : `HTTP ${res.status}`;
      return { ok: false, status: res.status, isStaticFallback: false, data, error: errMsg };
    }
    return { ok: true, status: res.status, isStaticFallback: false, data };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      isStaticFallback: true,
      error: err instanceof Error ? err.message : 'Network error',
    };
  }
}

export interface LocalManduckRecord {
  id: string;
  name: string;
  format: HexSnapshotFormat;
  checksum: string;
  byteSize: number;
  payloadLength: number;
  createdAt: string;
  vmSummary: {
    os: string;
    cpu: string;
    kernel: string;
    eip: string;
    fileCount: number;
  };
  payload: string;
}

const LOCAL_VAULT_KEY = 'mosambi_manduck_local_vault_v1';

function readLocalVaultRaw(): LocalManduckRecord[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const raw = window.localStorage.getItem(LOCAL_VAULT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalVaultRaw(records: LocalManduckRecord[]): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(LOCAL_VAULT_KEY, JSON.stringify(records));
    }
  } catch {
    // Ignore quota errors
  }
}

export function listLocalManduckSnapshots(): Omit<LocalManduckRecord, 'payload'>[] {
  return readLocalVaultRaw().map(({ payload: _omit, ...meta }) => meta);
}

export function getLocalManduckSnapshot(id: string): LocalManduckRecord | null {
  return readLocalVaultRaw().find((r) => r.id === id) ?? null;
}

export function saveLocalManduckSnapshot(input: {
  name: string;
  format: HexSnapshotFormat;
  checksum: string;
  byteSize: number;
  vmSummary: LocalManduckRecord['vmSummary'];
  payload: string;
}): LocalManduckRecord {
  const records = readLocalVaultRaw();
  const next: LocalManduckRecord = {
    id: `mdk_local_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    name: input.name.trim().slice(0, 80),
    format: input.format,
    checksum: input.checksum,
    byteSize: input.byteSize,
    payloadLength: input.payload.length,
    createdAt: new Date().toISOString(),
    vmSummary: { ...input.vmSummary },
    payload: input.payload,
  };
  writeLocalVaultRaw([next, ...records].slice(0, 40));
  return next;
}

export function deleteLocalManduckSnapshot(id: string): boolean {
  const records = readLocalVaultRaw();
  const next = records.filter((r) => r.id !== id);
  if (next.length === records.length) return false;
  writeLocalVaultRaw(next);
  return true;
}
