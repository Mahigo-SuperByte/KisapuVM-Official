import React, { useEffect, useState } from 'react';
import { CloudUpload, Download, RefreshCw, RotateCcw, Trash2, FileCode2 } from 'lucide-react';
import type { HexSnapshotFormat } from '../../vm/hexitraCodec';
import {
  deleteLocalManduckSnapshot,
  getLocalManduckSnapshot,
  listLocalManduckSnapshots,
  safeFetchJson,
  saveLocalManduckSnapshot,
} from '../../vm/staticRuntime';

export interface ManduckCloudMeta {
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
}

interface ManduckCloudAppProps {
  onGenerateEncoded: (format: HexSnapshotFormat) => {
    format: HexSnapshotFormat;
    checksum: string;
    byteSize: number;
    payload: string;
  };
  onRestorePayload: (payload: string) => { ok: boolean; message: string };
  vmSummary: {
    os: string;
    cpu: string;
    kernel: string;
    eip: string;
    fileCount: number;
  };
}

export const ManduckCloudApp: React.FC<ManduckCloudAppProps> = ({
  onGenerateEncoded,
  onRestorePayload,
  vmSummary,
}) => {
  const [format, setFormat] = useState<HexSnapshotFormat>('hexitra');
  const [snapName, setSnapName] = useState('Mosambi-Workstation-Checkpoint');
  const [previewEncoded, setPreviewEncoded] = useState<{
    format: HexSnapshotFormat;
    checksum: string;
    byteSize: number;
    payload: string;
  } | null>(null);
  const [cloudSnapshots, setCloudSnapshots] = useState<ManduckCloudMeta[]>([]);
  const [loadingCloud, setLoadingCloud] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [importText, setImportText] = useState('');
  const [localVaultActive, setLocalVaultActive] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const fetchCloudList = async () => {
    setLoadingCloud(true);
    const res = await safeFetchJson<{ snapshots?: ManduckCloudMeta[] }>('/api/manduck/snapshots');
    if (res.ok && res.data) {
      setLocalVaultActive(false);
      setCloudSnapshots(Array.isArray(res.data.snapshots) ? res.data.snapshots : []);
    } else if (res.isStaticFallback) {
      setLocalVaultActive(true);
      setCloudSnapshots(listLocalManduckSnapshots());
    } else {
      setFeedback({
        kind: 'err',
        text: res.error || 'Failed to load Manduck Cloud vault',
      });
    }
    setLoadingCloud(false);
  };

  useEffect(() => {
    fetchCloudList();
  }, []);

  const handleGenerateLocal = () => {
    const encoded = onGenerateEncoded(format);
    setPreviewEncoded(encoded);
    setFeedback({
      kind: 'ok',
      text: `Encoded VM snapshot in ${format.toUpperCase()} (${encoded.byteSize} bytes · CRC ${encoded.checksum})`,
    });
  };

  const handleExportToManduck = async () => {
    if (!snapName.trim()) {
      setFeedback({ kind: 'err', text: 'Please enter a snapshot name before exporting.' });
      return;
    }
    setExporting(true);
    try {
      const encoded = previewEncoded?.format === format ? previewEncoded : onGenerateEncoded(format);
      setPreviewEncoded(encoded);

      if (!localVaultActive) {
        const res = await safeFetchJson('/api/manduck/snapshots', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: snapName.trim(),
            format: encoded.format,
            checksum: encoded.checksum,
            byteSize: encoded.byteSize,
            vmSummary,
            payload: encoded.payload,
          }),
        });
        if (res.ok) {
          setFeedback({
            kind: 'ok',
            text: `Exported "${snapName.trim()}" (${encoded.format.toUpperCase()}) to Manduck (Tottorial) Cloud`,
          });
          await fetchCloudList();
          return;
        }
        if (!res.isStaticFallback) {
          throw new Error(res.error || 'Export to Manduck Cloud failed');
        }
        setLocalVaultActive(true);
      }

      saveLocalManduckSnapshot({
        name: snapName.trim(),
        format: encoded.format,
        checksum: encoded.checksum,
        byteSize: encoded.byteSize,
        vmSummary,
        payload: encoded.payload,
      });
      setCloudSnapshots(listLocalManduckSnapshots());
      setFeedback({
        kind: 'ok',
        text: `Saved "${snapName.trim()}" (${encoded.format.toUpperCase()}) to Manduck Browser Vault`,
      });
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Export failed',
      });
    } finally {
      setExporting(false);
    }
  };

  const handleRestoreFromCloud = async (id: string, name: string) => {
    if (localVaultActive || id.startsWith('mdk_local_')) {
      const localRec = getLocalManduckSnapshot(id);
      if (!localRec) {
        setFeedback({ kind: 'err', text: 'Snapshot not found in Manduck Vault' });
        return;
      }
      const result = onRestorePayload(localRec.payload);
      setFeedback({
        kind: result.ok ? 'ok' : 'err',
        text: result.ok ? `Restored "${name}" from Manduck Vault` : result.message,
      });
      return;
    }

    const res = await safeFetchJson<{ snapshot: { payload: string } }>(`/api/manduck/snapshots/${id}`);
    if (res.ok && res.data?.snapshot?.payload) {
      const result = onRestorePayload(res.data.snapshot.payload);
      setFeedback({
        kind: result.ok ? 'ok' : 'err',
        text: result.ok ? `Restored "${name}" from Manduck Cloud` : result.message,
      });
      return;
    }

    setFeedback({
      kind: 'err',
      text: res.error || 'Snapshot not found in Manduck Cloud',
    });
  };

  const handleDeleteFromCloud = async (id: string) => {
    if (localVaultActive || id.startsWith('mdk_local_')) {
      deleteLocalManduckSnapshot(id);
      setCloudSnapshots(listLocalManduckSnapshots());
      setFeedback({ kind: 'ok', text: 'Deleted snapshot from Manduck Vault' });
      return;
    }

    const res = await safeFetchJson(`/api/manduck/snapshots/${id}`, { method: 'DELETE' });
    if (res.ok) {
      await fetchCloudList();
      setFeedback({ kind: 'ok', text: 'Deleted snapshot from Manduck Cloud vault' });
      return;
    }
    setFeedback({
      kind: 'err',
      text: res.error || 'Delete failed',
    });
  };

  const handleDownloadFile = () => {
    const encoded = previewEncoded ?? onGenerateEncoded(format);
    setPreviewEncoded(encoded);
    const blob = new Blob([encoded.payload], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${snapName.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-') || 'kisapu-vm'}.${encoded.format}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportManual = () => {
    if (!importText.trim()) return;
    const res = onRestorePayload(importText);
    setFeedback({ kind: res.ok ? 'ok' : 'err', text: res.message });
  };

  return (
    <div className="flex flex-col h-full bg-[#202024] text-stone-100 overflow-y-auto p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
        <div>
          <h3 className="text-sm font-semibold text-white">
            Manduck (Tottorial) Cloud &amp; Hexitra / Citral Vault
          </h3>
          <p className="text-xs text-stone-400">
            Serialize Kisapu CPU, RAM, WebGL VRAM, and M-Disk into custom hexadecimal snapshots
          </p>
        </div>
        <button
          type="button"
          onClick={fetchCloudList}
          className="px-2.5 py-1.5 bg-[#2C2C32] hover:bg-[#383840] border border-white/10 rounded-md text-xs inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loadingCloud ? 'animate-spin' : ''}`} />
          Sync Vault
        </button>
      </div>

      {feedback && (
        <div
          role="status"
          className={`px-3 py-2 rounded-md border text-xs ${
            feedback.kind === 'ok'
              ? 'bg-[#173326] border-[#26A269]/60 text-emerald-100'
              : 'bg-red-950/50 border-red-700/60 text-red-200'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="p-3.5 bg-[#28282D] border border-white/10 rounded-lg space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label htmlFor="snap-name-input" className="block text-xs text-stone-400 mb-1">
              Snapshot Name
            </label>
            <input
              id="snap-name-input"
              type="text"
              value={snapName}
              onChange={(e) => setSnapName(e.target.value)}
              className="w-full px-3 py-1.5 bg-[#161618] border border-white/15 rounded-md text-xs text-stone-100 focus:outline-none focus:border-[#E95420]"
            />
          </div>
          <div>
            <span className="block text-xs text-stone-400 mb-1">Custom Hexadecimal Format</span>
            <div className="flex items-center gap-1 bg-[#161618] p-1 rounded-md border border-white/10">
              <button
                type="button"
                onClick={() => setFormat('hexitra')}
                className={`flex-1 py-1 text-xs rounded cursor-pointer ${
                  format === 'hexitra'
                    ? 'bg-[#E95420] text-white font-semibold'
                    : 'text-stone-400 hover:text-stone-200'
                }`}
              >
                Hexitra (.hexitra)
              </button>
              <button
                type="button"
                onClick={() => setFormat('citral')}
                className={`flex-1 py-1 text-xs rounded cursor-pointer ${
                  format === 'citral'
                    ? 'bg-[#E95420] text-white font-semibold'
                    : 'text-stone-400 hover:text-stone-200'
                }`}
              >
                Citral (.citral)
              </button>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportToManduck}
            disabled={exporting}
            className="px-3.5 py-1.5 bg-[#E95420] hover:bg-[#F26D3D] disabled:opacity-50 text-white font-semibold rounded-md text-xs inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <CloudUpload className="w-3.5 h-3.5" />
            {exporting ? 'Exporting...' : 'Export to Manduck Cloud'}
          </button>
          <button
            type="button"
            onClick={handleGenerateLocal}
            className="px-3 py-1.5 bg-[#2C2C32] hover:bg-[#383840] border border-white/10 rounded-md text-xs inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileCode2 className="w-3.5 h-3.5" />
            Preview Hex Payload
          </button>
          <button
            type="button"
            onClick={handleDownloadFile}
            className="px-3 py-1.5 bg-[#2C2C32] hover:bg-[#383840] border border-white/10 rounded-md text-xs inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Download .{format}
          </button>
        </div>

        {previewEncoded && (
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px] text-stone-400 font-mono tabular-nums">
              <span>
                Format: {previewEncoded.format.toUpperCase()} · CRC32: {previewEncoded.checksum}
              </span>
              <span>{previewEncoded.payload.length} chars</span>
            </div>
            <pre className="p-2.5 bg-[#161618] border border-white/10 rounded-md text-[11px] font-mono text-[#F68E68] max-h-28 overflow-auto">
              {previewEncoded.payload.slice(0, 900)}
              {previewEncoded.payload.length > 900 ? '\n... (truncated preview)' : ''}
            </pre>
          </div>
        )}
      </div>

      <div className="space-y-2">
        <h4 className="text-xs font-semibold text-stone-300">
          Manduck (Tottorial) Stored Snapshots ({cloudSnapshots.length})
        </h4>
        {cloudSnapshots.length === 0 ? (
          <div className="p-6 text-center bg-[#28282D] border border-white/10 rounded-lg text-xs text-stone-400">
            No snapshots stored in Manduck Cloud yet. Export a Hexitra or Citral checkpoint above.
          </div>
        ) : (
          <div className="divide-y divide-white/10 border border-white/10 rounded-lg bg-[#28282D]">
            {cloudSnapshots.map((snap) => (
              <div
                key={snap.id}
                className="p-3 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-semibold text-white truncate">{snap.name}</div>
                  <div className="text-[11px] text-stone-400 font-mono tabular-nums">
                    {snap.format.toUpperCase()} · CRC {snap.checksum} · {snap.vmSummary.fileCount}{' '}
                    files · {new Date(snap.createdAt).toLocaleTimeString()}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleRestoreFromCloud(snap.id, snap.name)}
                    className="px-2.5 py-1 bg-[#26A269] hover:bg-[#2EC27E] text-white rounded-md text-xs inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Restore
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteFromCloud(snap.id)}
                    aria-label={`Delete snapshot ${snap.name}`}
                    className="p-1.5 bg-[#323238] hover:bg-red-900/50 text-stone-400 hover:text-red-300 border border-white/10 rounded-md cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="p-3 bg-[#28282D] border border-white/10 rounded-lg space-y-2">
        <label htmlFor="hexitra-import-area" className="block text-xs font-semibold text-stone-300">
          Restore from Hexitra / Citral Hex Payload
        </label>
        <textarea
          id="hexitra-import-area"
          value={importText}
          onChange={(e) => setImportText(e.target.value)}
          placeholder="Paste HXTR1 or CTRL1 hexadecimal payload here..."
          className="w-full h-20 p-2 bg-[#161618] border border-white/15 rounded-md font-mono text-[11px] text-stone-200 focus:outline-none focus:border-[#E95420]"
        />
        <button
          type="button"
          onClick={handleImportManual}
          className="px-3 py-1.5 bg-[#2C2C32] hover:bg-[#383840] border border-white/10 rounded-md text-xs cursor-pointer"
        >
          Decode &amp; Restore Payload
        </button>
      </div>
    </div>
  );
};
