import React, { useState } from 'react';
import { Download, Play, Search, Trash2, Code2 } from 'lucide-react';
import { POMELONIA_CATALOG, type PomeloniaCatalogItem } from '../../vm/citriLang';

interface PomeloniaStoreProps {
  installedIds: string[];
  onInstall: (item: PomeloniaCatalogItem) => void;
  onUninstall: (item: PomeloniaCatalogItem) => void;
  onLaunch: (item: PomeloniaCatalogItem) => void;
}

const CATEGORIES = ['All', 'Games', 'Productivity', 'Utilities', 'System'] as const;

export const PomeloniaStore: React.FC<PomeloniaStoreProps> = ({
  installedIds,
  onInstall,
  onUninstall,
  onLaunch,
}) => {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>('All');
  const [inspectItem, setInspectItem] = useState<PomeloniaCatalogItem | null>(null);

  const filtered = POMELONIA_CATALOG.filter((item) => {
    const matchesCat = category === 'All' || item.category === category;
    const matchesQuery =
      !query.trim() ||
      item.title.toLowerCase().includes(query.toLowerCase()) ||
      item.description.toLowerCase().includes(query.toLowerCase());
    return matchesCat && matchesQuery;
  });

  return (
    <div className="flex flex-col h-full bg-[#202024] text-stone-100">
      <div className="p-3 border-b border-white/10 space-y-2.5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-white">Pomelonia Software Center</h3>
            <p className="text-xs text-stone-400">
              Open-source CitriLang (.capp) packages compiled for MosambiOS &amp; M-Disk
            </p>
          </div>
          <div className="relative w-48">
            <Search className="w-3.5 h-3.5 text-stone-400 absolute left-2.5 top-2.5" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search packages..."
              aria-label="Search Pomelonia apps"
              className="w-full pl-8 pr-2.5 py-1.5 bg-[#161618] border border-white/15 rounded-md text-xs text-stone-100 focus:outline-none focus:border-[#E95420]"
            />
          </div>
        </div>

        <div className="flex items-center gap-1 bg-[#161618] p-1 rounded-lg border border-white/10 overflow-x-auto">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`px-2.5 py-1 text-xs rounded-md whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                category === cat
                  ? 'bg-[#E95420] text-white font-semibold'
                  : 'text-stone-400 hover:text-stone-100'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
        {filtered.length === 0 ? (
          <div className="text-center py-8 text-xs text-stone-400">
            No matching packages in Pomelonia catalog.
          </div>
        ) : (
          filtered.map((item) => {
            const installed = installedIds.includes(item.id);
            return (
              <div
                key={item.id}
                className="p-3 bg-[#28282D] border border-white/10 rounded-lg flex flex-col gap-2"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-sm font-semibold text-white">{item.title}</div>
                    <div className="text-[11px] text-stone-400">
                      {item.category} · v{item.version} · {item.sizeKb.toFixed(1)} KB · {item.author}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setInspectItem(inspectItem?.id === item.id ? null : item)}
                      aria-label={`Inspect source for ${item.title}`}
                      className="px-2 py-1 text-xs bg-[#333339] hover:bg-[#3F3F46] text-stone-200 border border-white/10 rounded-md inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Code2 className="w-3.5 h-3.5" />
                      .capp
                    </button>
                    {installed ? (
                      <>
                        <button
                          type="button"
                          onClick={() => onLaunch(item)}
                          className="px-2.5 py-1 text-xs bg-[#E95420] hover:bg-[#F26D3D] text-white font-semibold rounded-md inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <Play className="w-3.5 h-3.5" />
                          Launch
                        </button>
                        <button
                          type="button"
                          onClick={() => onUninstall(item)}
                          aria-label={`Uninstall ${item.title}`}
                          className="p-1 text-xs bg-[#333339] hover:bg-red-900/50 text-stone-400 hover:text-red-300 border border-white/10 rounded-md cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onInstall(item)}
                        className="px-2.5 py-1 text-xs bg-[#26A269] hover:bg-[#2EC27E] text-white font-medium rounded-md inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Install
                      </button>
                    )}
                  </div>
                </div>
                <p className="text-xs text-stone-300">{item.description}</p>
                {inspectItem?.id === item.id && (
                  <pre className="mt-1 p-2.5 bg-[#161618] border border-white/10 rounded-md text-[11px] font-mono text-[#F68E68] overflow-x-auto max-h-40">
                    {item.source}
                  </pre>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
