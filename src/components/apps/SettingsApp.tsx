import React, { useState } from 'react';
import { KeyRound, LogOut, User } from 'lucide-react';
import type { CursorTheme } from '../../vm/hexitraCodec';
import {
  changeMosambiUserPassword,
  type MosambiUserAccount,
} from '../../vm/mosambiAuth';

interface SettingsAppProps {
  cursorTheme: CursorTheme;
  wallpaperId: string;
  clockMhz: number;
  currentUser?: MosambiUserAccount;
  onChangeCursor: (theme: CursorTheme) => void;
  onChangeWallpaper: (id: string) => void;
  onChangeClock: (mhz: number) => void;
  onSignOut?: () => void;
}

export const SettingsApp: React.FC<SettingsAppProps> = ({
  cursorTheme,
  wallpaperId,
  clockMhz,
  currentUser,
  onChangeCursor,
  onChangeWallpaper,
  onChangeClock,
  onSignOut,
}) => {
  const [curPw, setCurPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [pwMsg, setPwMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const cursors: { id: CursorTheme; label: string; desc: string }[] = [
    { id: 'citrus-arrow', label: 'Citrus Arrow', desc: 'Crisp amber-accented desktop pointer' },
    { id: 'precision-cross', label: 'Precision Crosshair', desc: 'CAD & 2D graphics crosshair' },
    { id: 'clementine-pixel', label: 'Clementine Pixel', desc: '16-bit retro bitmap pointer' },
  ];

  const wallpapers = [
    { id: 'topographic', label: 'Topographic Slate (Default)' },
    { id: 'obsidian-grid', label: 'Obsidian Hardware Grid' },
    { id: 'satsuma-gradient', label: 'Satsuma Horizon' },
  ];

  const handlePasswordChange = (e: React.FormEvent) => {
    e.preventDefault();
    const res = changeMosambiUserPassword(curPw, newPw, confirmPw);
    if (!res.ok) {
      setPwMsg({ ok: false, text: res.error || 'Failed to update password.' });
      return;
    }
    setCurPw('');
    setNewPw('');
    setConfirmPw('');
    setPwMsg({ ok: true, text: 'Password updated for Main User Citruser.' });
  };

  return (
    <div className="p-4 space-y-5 bg-[#202024] text-stone-100 h-full overflow-y-auto text-xs">
      <div>
        <h3 className="text-sm font-semibold text-white">MosambiOS System Preferences</h3>
        <p className="text-stone-400 mt-0.5">
          Manage Main User account, 2D desktop cursor, WebGL compositor, and Kisapu CPU clock
        </p>
      </div>

      {currentUser && (
        <div className="p-3 bg-[#28282C] border border-white/10 rounded-lg space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-full bg-[#E95420]/20 border border-[#E95420]/50 flex items-center justify-center text-[#F68E68]">
                <User className="w-4 h-4" />
              </div>
              <div>
                <div className="font-semibold text-white">
                  {currentUser.displayName} (@{currentUser.username})
                </div>
                <div className="text-[11px] text-stone-400">
                  {currentUser.role} · Home: {currentUser.homeDir}
                </div>
              </div>
            </div>
            {onSignOut && (
              <button
                type="button"
                onClick={onSignOut}
                className="px-2.5 py-1.5 rounded-md bg-[#32323A] hover:bg-[#E95420] text-stone-100 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out
              </button>
            )}
          </div>

          <form onSubmit={handlePasswordChange} className="pt-2 border-t border-white/10 space-y-2">
            <div className="font-medium text-stone-300 inline-flex items-center gap-1.5">
              <KeyRound className="w-3.5 h-3.5 text-[#E95420]" />
              Change Citruser Password
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="password"
                value={curPw}
                onChange={(e) => setCurPw(e.target.value)}
                placeholder="Current password"
                aria-label="Current password"
                className="px-2.5 py-1.5 bg-[#161618] border border-white/15 rounded-md text-xs text-white focus:outline-none focus:border-[#E95420]"
              />
              <input
                type="password"
                value={newPw}
                onChange={(e) => setNewPw(e.target.value)}
                placeholder="New password"
                aria-label="New password"
                className="px-2.5 py-1.5 bg-[#161618] border border-white/15 rounded-md text-xs text-white focus:outline-none focus:border-[#E95420]"
              />
              <input
                type="password"
                value={confirmPw}
                onChange={(e) => setConfirmPw(e.target.value)}
                placeholder="Confirm password"
                aria-label="Confirm new password"
                className="px-2.5 py-1.5 bg-[#161618] border border-white/15 rounded-md text-xs text-white focus:outline-none focus:border-[#E95420]"
              />
            </div>
            <div className="flex items-center justify-between gap-2">
              <button
                type="submit"
                className="px-3 py-1 bg-[#E95420] hover:bg-[#F26D3D] text-white font-semibold rounded-md cursor-pointer"
              >
                Update Password
              </button>
              {pwMsg && (
                <span className={pwMsg.ok ? 'text-emerald-300' : 'text-red-300'}>{pwMsg.text}</span>
              )}
            </div>
          </form>
        </div>
      )}

      <div className="space-y-2">
        <div className="font-semibold text-stone-300">2D Animated Desktop Cursor</div>
        <div className="grid grid-cols-1 gap-2">
          {cursors.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => onChangeCursor(c.id)}
              className={`p-2.5 rounded-lg border text-left flex items-center justify-between cursor-pointer ${
                cursorTheme === c.id
                  ? 'bg-[#E95420]/15 border-[#E95420] text-white'
                  : 'bg-[#28282C] border-white/10 text-stone-300 hover:border-white/25'
              }`}
            >
              <div>
                <div className="font-medium">{c.label}</div>
                <div className="text-[11px] text-stone-400">{c.desc}</div>
              </div>
              <span className="text-[11px] font-mono text-[#F68E68]">
                {cursorTheme === c.id ? 'ACTIVE' : 'Select'}
              </span>
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-2">
        <div className="font-semibold text-stone-300">WebGL Shader Backdrop</div>
        <div className="grid grid-cols-3 gap-2">
          {wallpapers.map((w) => (
            <button
              key={w.id}
              type="button"
              onClick={() => onChangeWallpaper(w.id)}
              className={`p-2 rounded-lg border text-center cursor-pointer ${
                wallpaperId === w.id
                  ? 'bg-[#E95420]/15 border-[#E95420] text-white'
                  : 'bg-[#28282C] border-white/10 text-stone-300 hover:border-white/25'
              }`}
            >
              {w.label}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-2">
        <div className="font-semibold text-stone-300">Kisapu CPU Clock Frequency</div>
        <div className="flex items-center gap-2">
          {[320, 480, 720].map((mhz) => (
            <button
              key={mhz}
              type="button"
              onClick={() => onChangeClock(mhz)}
              className={`px-3 py-1.5 rounded-md border font-mono tabular-nums cursor-pointer ${
                clockMhz === mhz
                  ? 'bg-[#E95420] text-white border-[#E95420] font-semibold'
                  : 'bg-[#28282C] border-white/10 text-stone-300 hover:border-white/25'
              }`}
            >
              {mhz} MHz
            </button>
          ))}
        </div>
      </div>

      <div className="p-3 bg-[#18181B] border border-white/10 rounded-lg space-y-1 text-[11px] text-stone-400 font-mono">
        <div>OS: MosambiOS 2.4 LTS (Ubuntu GNOME Edition)</div>
        <div>Main User: Citruser (citruser · UID 1000)</div>
        <div>Display: WebGL2 Shader Compositor</div>
        <div>Kernel: SClemel 3.8-wasm (WebAssembly Linear Memory)</div>
        <div>BIOS: Segmential Clementios Rev 2.40 (GNU Unifont)</div>
        <div>Storage: M-Disk 64 MB Virtual NVMe</div>
      </div>
    </div>
  );
};
