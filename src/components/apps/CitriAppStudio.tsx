import React, { useState } from 'react';
import { Play, Save } from 'lucide-react';
import type { MDiskDevice } from '../../vm/mdiskFs';
import { CitriAppRunner } from './CitriAppRunner';

interface CitriAppStudioProps {
  mdisk: MDiskDevice;
  onSaveToDisk: (path: string, source: string) => void;
  onSysBench: () => number;
}

const STARTER_TEMPLATE = `APP "Kinnow Counter"
ICON "box"
CATEGORY "Utilities"
SIZE 360 320

STATE {
  count = 0
  label = "Kinnow Cycles"
}

FN increment() {
  SET count = count + 1
  CLEAR "#0F172A"
  DRAW_RECT 20 20 count*12 36 "#F59E0B"
  DRAW_TEXT 24 84 "Count: " + count "#E2E8F0"
}

FN reset_count() {
  SET count = 0
  CLEAR "#0F172A"
}

UI {
  TEXT state.label
  DISPLAY state.count
  CANVAS 320 110 ON_CLICK increment
  ROW {
    BUTTON "Increment" -> increment()
    BUTTON "Reset" -> reset_count()
  }
}
`;

export const CitriAppStudio: React.FC<CitriAppStudioProps> = ({
  mdisk,
  onSaveToDisk,
  onSysBench,
}) => {
  const appFiles = mdisk.listDir('/apps').filter((n) => n.name.endsWith('.capp'));
  const [filePath, setFilePath] = useState(appFiles[0]?.path ?? '/apps/custom-app.capp');
  const [source, setSource] = useState(
    () => mdisk.readFile(appFiles[0]?.path ?? '') ?? STARTER_TEMPLATE,
  );
  const [activeSource, setActiveSource] = useState(source);
  const [savedNotice, setSavedNotice] = useState('');

  const handleSelectFile = (path: string) => {
    if (path === '__new__') {
      const nextPath = `/apps/custom-${Date.now().toString().slice(-3)}.capp`;
      setFilePath(nextPath);
      setSource(STARTER_TEMPLATE);
      setActiveSource(STARTER_TEMPLATE);
      return;
    }
    const content = mdisk.readFile(path);
    if (content !== null) {
      setFilePath(path);
      setSource(content);
      setActiveSource(content);
    }
  };

  const handleSave = () => {
    onSaveToDisk(filePath, source);
    setActiveSource(source);
    setSavedNotice(`Saved to ${filePath}`);
    window.setTimeout(() => setSavedNotice(''), 2500);
  };

  return (
    <div className="flex flex-col h-full bg-[#202024] text-stone-100">
      <div className="px-3 py-2 border-b border-white/10 flex flex-wrap items-center justify-between gap-2 bg-[#26262B]">
        <div className="flex items-center gap-2">
          <select
            value={appFiles.some((f) => f.path === filePath) ? filePath : '__new__'}
            onChange={(e) => handleSelectFile(e.target.value)}
            aria-label="Select .capp source file"
            className="px-2.5 py-1 bg-[#161618] border border-white/15 rounded-md text-xs text-stone-100"
          >
            {appFiles.map((f) => (
              <option key={f.path} value={f.path}>
                {f.path}
              </option>
            ))}
            <option value="__new__">+ New CitriLang App</option>
          </select>
          {savedNotice && <span className="text-xs text-[#26A269]">{savedNotice}</span>}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveSource(source)}
            className="px-2.5 py-1 bg-[#E95420] hover:bg-[#F26D3D] text-white font-semibold rounded-md text-xs inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" />
            Compile &amp; Run
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="px-2.5 py-1 bg-[#2C2C32] hover:bg-[#383840] border border-white/10 rounded-md text-xs inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            Save to M-Disk
          </button>
        </div>
      </div>

      <div className="flex-1 grid grid-cols-1 md:grid-cols-2 min-h-0">
        <div className="flex flex-col border-r border-white/10 min-h-0">
          <div className="px-3 py-1.5 text-[11px] text-stone-400 bg-[#1C1C20] border-b border-white/10">
            CitriLang (.capp) Source Editor
          </div>
          <textarea
            value={source}
            onChange={(e) => setSource(e.target.value)}
            aria-label="CitriLang source code"
            spellCheck={false}
            className="flex-1 p-3 bg-[#161618] font-mono text-xs text-stone-100 focus:outline-none resize-none leading-relaxed"
          />
        </div>
        <div className="flex flex-col min-h-0">
          <div className="px-3 py-1.5 text-[11px] text-stone-400 bg-[#1C1C20] border-b border-white/10">
            Live Desktop Runtime Preview
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto">
            <CitriAppRunner
              source={activeSource}
              onSysBench={onSysBench}
              onFsRead={(p) => mdisk.readFile(p) ?? ''}
              onFsWrite={(p, c) => mdisk.writeFile(p, c)}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
