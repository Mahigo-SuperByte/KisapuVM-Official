import React, { useEffect, useRef, useState } from 'react';
import { Folder, FileText, Plus, Trash2, Play, Save, ArrowUp, Upload } from 'lucide-react';
import type { MDiskDevice, MDiskNode } from '../../vm/mdiskFs';
import { formatDownloadedBytesForMDisk, sanitizeDownloadFilename } from '../../vm/browserCapabilities';

interface MDiskFilesAppProps {
  mdisk: MDiskDevice;
  diskVersion: number;
  initialPath?: string;
  pathRequestNonce?: number;
  onRefreshDisk: () => void;
  onRunCappFile: (path: string, source: string) => void;
  onLoadKasmFile: (path: string, source: string) => void;
}

export const MDiskFilesApp: React.FC<MDiskFilesAppProps> = ({
  mdisk,
  diskVersion: _diskVersion,
  initialPath,
  pathRequestNonce,
  onRefreshDisk,
  onRunCappFile,
  onLoadKasmFile,
}) => {
  const [cwd, setCwd] = useState(initialPath || '/home/citruser');
  const [selectedFile, setSelectedFile] = useState<MDiskNode | null>(null);
  const [editorText, setEditorText] = useState('');
  const [newName, setNewName] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const importInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (initialPath) {
      setCwd(mdisk.normalizePath(initialPath));
      setSelectedFile(null);
      setStatusMsg(`Opened ${initialPath}`);
    }
  }, [initialPath, pathRequestNonce, mdisk]);

  const entries = mdisk.listDir(cwd);
  const stats = mdisk.getStats();

  const openFile = (node: MDiskNode) => {
    if (node.type === 'dir') {
      setCwd(node.path);
      setSelectedFile(null);
      setStatusMsg('');
      return;
    }
    setSelectedFile(node);
    setEditorText(node.content);
    setStatusMsg(`Opened ${node.path} (Sector ${node.sectorStart})`);
  };

  const goUp = () => {
    if (cwd === '/') return;
    const parent = cwd.slice(0, cwd.lastIndexOf('/')) || '/';
    setCwd(parent);
    setSelectedFile(null);
  };

  const handleSaveFile = () => {
    if (!selectedFile) return;
    const updated = mdisk.writeFile(selectedFile.path, editorText);
    setSelectedFile(updated);
    onRefreshDisk();
    setStatusMsg(`Saved ${updated.size} bytes to ${updated.path}`);
  };

  const handleCreate = (kind: 'file' | 'dir') => {
    const clean = newName.trim();
    if (!clean) return;
    const target = mdisk.normalizePath(clean, cwd);
    if (kind === 'dir') {
      mdisk.ensureDir(target);
      setStatusMsg(`Created directory ${target}`);
    } else {
      const created = mdisk.writeFile(target, '# New M-Disk file\n');
      setSelectedFile(created);
      setEditorText(created.content);
      setStatusMsg(`Created file ${target}`);
    }
    setNewName('');
    onRefreshDisk();
  };

  const handleDelete = (node: MDiskNode) => {
    mdisk.remove(node.path);
    if (selectedFile?.path === node.path) {
      setSelectedFile(null);
      setEditorText('');
    }
    onRefreshDisk();
    setStatusMsg(`Deleted ${node.path}`);
  };

  const handleImportSystemFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    let lastNode: MDiskNode | null = null;
    for (const file of Array.from(fileList)) {
      const buf = await file.arrayBuffer();
      const safeName = sanitizeDownloadFilename(file.name);
      const formatted = formatDownloadedBytesForMDisk(
        new Uint8Array(buf),
        safeName,
        'system://file-manager',
      );
      const targetPath = mdisk.normalizePath(safeName, cwd);
      lastNode = mdisk.writeFile(targetPath, formatted.content);
    }
    if (lastNode) {
      setSelectedFile(lastNode);
      setEditorText(lastNode.content);
      onRefreshDisk();
      setStatusMsg(
        fileList.length === 1
          ? `Imported ${lastNode.name} into ${cwd}`
          : `Imported ${fileList.length} files into ${cwd}`,
      );
    }
  };

  return (
    <div className="flex flex-col h-full bg-[#202024] text-stone-100">
      <div className="px-3 py-2 border-b border-white/10 flex flex-wrap items-center justify-between gap-2 bg-[#26262B]">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={goUp}
            disabled={cwd === '/'}
            aria-label="Up directory"
            className="p-1.5 bg-[#323238] hover:bg-[#3F3F46] disabled:opacity-40 border border-white/10 rounded-md cursor-pointer"
          >
            <ArrowUp className="w-3.5 h-3.5" />
          </button>
          <span className="font-mono text-xs text-[#F68E68]">{cwd}</span>
        </div>
        <div className="text-[11px] text-stone-400 tabular-nums">
          M-Disk · {stats.fileCount} files · {stats.usedSectors} / {stats.totalSectors} sectors
        </div>
      </div>

      <div className="px-3 py-2 border-b border-white/10 flex items-center gap-2">
        <input
          type="text"
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder="New file or folder name..."
          aria-label="New M-Disk entry name"
          className="flex-1 px-2.5 py-1 bg-[#161618] border border-white/15 rounded-md text-xs text-stone-100 focus:outline-none focus:border-[#E95420]"
        />
        <button
          type="button"
          onClick={() => handleCreate('file')}
          className="px-2.5 py-1 bg-[#2C2C32] hover:bg-[#383840] border border-white/10 rounded-md text-xs inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-3 h-3" />
          File
        </button>
        <button
          type="button"
          onClick={() => handleCreate('dir')}
          className="px-2.5 py-1 bg-[#2C2C32] hover:bg-[#383840] border border-white/10 rounded-md text-xs inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-3 h-3" />
          Folder
        </button>
        <input
          ref={importInputRef}
          type="file"
          multiple
          onChange={(e) => {
            void handleImportSystemFiles(e.target.files);
            e.target.value = '';
          }}
          aria-label="Import file from System File Manager"
          className="hidden"
        />
        <button
          type="button"
          onClick={() => importInputRef.current?.click()}
          title="Import from System File Manager"
          className="px-2.5 py-1 bg-[#E95420] hover:bg-[#F26D3D] text-white font-medium rounded-md text-xs inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Upload className="w-3 h-3" />
          Import
        </button>
      </div>

      <div className="flex-1 grid grid-cols-1 md:grid-cols-2 min-h-0">
        <div className="border-r border-white/10 overflow-y-auto divide-y divide-white/5">
          {entries.length === 0 ? (
            <div className="p-6 text-center text-xs text-stone-500">Directory is empty</div>
          ) : (
            entries.map((entry) => (
              <div
                key={entry.path}
                className={`flex items-center justify-between px-3 py-2 text-xs hover:bg-white/5 ${
                  selectedFile?.path === entry.path ? 'bg-[#E95420]/15' : ''
                }`}
              >
                <button
                  type="button"
                  onClick={() => openFile(entry)}
                  className="flex items-center gap-2 text-left flex-1 min-w-0 cursor-pointer"
                >
                  {entry.type === 'dir' ? (
                    <Folder className="w-4 h-4 text-[#E95420] shrink-0" />
                  ) : (
                    <FileText className="w-4 h-4 text-stone-400 shrink-0" />
                  )}
                  <span className="truncate text-stone-100">{entry.name}</span>
                </button>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-mono text-[11px] text-stone-500 tabular-nums">
                    S{entry.sectorStart} · {entry.size}B
                  </span>
                  <button
                    type="button"
                    onClick={() => handleDelete(entry)}
                    aria-label={`Delete ${entry.name}`}
                    className="p-1 text-stone-500 hover:text-red-400 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        <div className="flex flex-col min-h-0 bg-[#18181B]">
          {selectedFile ? (
            <>
              <div className="px-3 py-2 border-b border-white/10 flex items-center justify-between gap-2">
                <span className="font-mono text-xs text-stone-300 truncate">
                  {selectedFile.path}
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  {selectedFile.name.endsWith('.capp') && (
                    <button
                      type="button"
                      onClick={() => onRunCappFile(selectedFile.path, editorText)}
                      className="px-2 py-1 bg-[#E95420] hover:bg-[#F26D3D] text-white font-semibold rounded text-[11px] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Play className="w-3 h-3" />
                      Run App
                    </button>
                  )}
                  {selectedFile.name.endsWith('.kasm') && (
                    <button
                      type="button"
                      onClick={() => onLoadKasmFile(selectedFile.path, editorText)}
                      className="px-2 py-1 bg-[#26A269] hover:bg-[#2EC27E] text-white font-medium rounded text-[11px] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Play className="w-3 h-3" />
                      Run on Kisapu
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleSaveFile}
                    className="px-2 py-1 bg-[#2C2C32] hover:bg-[#383840] border border-white/10 rounded text-[11px] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Save className="w-3 h-3" />
                    Save
                  </button>
                </div>
              </div>
              <textarea
                value={editorText}
                onChange={(e) => setEditorText(e.target.value)}
                aria-label="M-Disk file editor"
                className="flex-1 p-3 bg-transparent font-mono text-xs text-stone-200 focus:outline-none resize-none"
              />
            </>
          ) : (
            <div className="flex-1 flex items-center justify-center p-4 text-xs text-stone-500">
              Select a file on M-Disk to inspect or edit
            </div>
          )}
        </div>
      </div>

      {statusMsg && (
        <div className="px-3 py-1.5 bg-[#1C1C20] border-t border-white/10 text-[11px] text-stone-400">
          {statusMsg}
        </div>
      )}
    </div>
  );
};
