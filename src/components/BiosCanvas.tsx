import React, { useEffect, useState } from 'react';
import { formatHex32 } from '../vm/kisapuCpu';
import type { KisapuCpu } from '../vm/kisapuCpu';
import type { BootTarget } from '../vm/hexitraCodec';
import type { MDiskStats } from '../vm/mdiskFs';
import { WebGLEmulatorScreen } from './WebGLEmulatorScreen';

interface BiosCanvasProps {
  mode: 'post' | 'bios-setup' | 'baremetal';
  cpu: KisapuCpu;
  mdiskStats: MDiskStats;
  wasmBytes: number;
  wasmFreePages: number;
  bootTarget: BootTarget;
  vramVersion: number;
  onSelectBootTarget: (target: BootTarget) => void;
  onEnterSetup: () => void;
  onCompleteBoot: (target: BootTarget) => void;
  onStepCpu: () => void;
  onRunCpu: () => void;
  onResetCpu: () => void;
  onClockChange: (mhz: number) => void;
}

type BiosTab = 'main' | 'cpu' | 'storage' | 'kernel' | 'boot';

export const BiosCanvas: React.FC<BiosCanvasProps> = ({
  mode,
  cpu,
  mdiskStats,
  wasmBytes,
  wasmFreePages,
  bootTarget,
  vramVersion,
  onSelectBootTarget,
  onEnterSetup,
  onCompleteBoot,
  onStepCpu,
  onRunCpu,
  onResetCpu,
  onClockChange,
}) => {
  const [postStage, setPostStage] = useState(0);
  const [activeTab, setActiveTab] = useState<BiosTab>('main');

  useEffect(() => {
    if (mode !== 'post') return;
    setPostStage(0);
    const timers = [
      window.setTimeout(() => setPostStage(1), 220),
      window.setTimeout(() => setPostStage(2), 450),
      window.setTimeout(() => setPostStage(3), 700),
      window.setTimeout(() => setPostStage(4), 950),
      window.setTimeout(() => onCompleteBoot(bootTarget), 1450),
    ];
    return () => timers.forEach((t) => clearTimeout(t));
  }, [mode, bootTarget, onCompleteBoot]);

  if (mode === 'post') {
    return (
      <div
        className="relative w-full h-full bg-[#171116] text-stone-100 font-unifont p-6 flex flex-col justify-between select-none overflow-hidden"
        data-testid="bios-post-screen"
      >
        <div className="space-y-4">
          <div className="flex items-start justify-between border-b border-white/10 pb-4">
            <div>
              <div className="text-[#E95420] text-xl tracking-wide font-semibold">
                Segmential Clementios BIOS v2.40 (Open-Source Firmware)
              </div>
              <div className="text-stone-400 text-sm mt-1">
                Display Font: GNU Unifont 16x16 Bitmap · WebGL2 Compositor &amp; SClemel WASM Bridge
              </div>
            </div>
            <div className="text-right text-xs text-stone-400 tabular-nums">
              <div>ROM: /boot/segmential-clementios.rom</div>
              <div>ARCH: Kisapu x86-KS</div>
            </div>
          </div>

          <div className="space-y-2 text-sm leading-relaxed">
            <div className="text-stone-200">
              Kisapu (Kinnow Satsuma) CPU @ {cpu.clockMhz} MHz ...{' '}
              <span className="text-[#26A269]">DETECTED (32-bit x86-KS)</span>
            </div>
            {postStage >= 1 && (
              <div className="text-stone-200">
                System Memory Test: 65536 KB Extended RAM + 256 KB WebGL 2D VRAM ...{' '}
                <span className="text-[#26A269]">OK</span>
              </div>
            )}
            {postStage >= 2 && (
              <div className="text-stone-200">
                Storage Controller: {mdiskStats.deviceName} ({mdiskStats.capacityMb} MB,{' '}
                {mdiskStats.fileCount} files) ...{' '}
                <span className="text-[#26A269]">MOUNTED</span>
              </div>
            )}
            {postStage >= 3 && (
              <>
                <div className="text-stone-200">
                  YuzAUD (UzAud) 4-Channel APU @ 44.1 kHz ...{' '}
                  <span className="text-[#26A269]">DETECTED (PCM/Synth)</span>
                </div>
                <div className="text-stone-200">
                  SClemel WebAssembly Kernel Binary ({wasmBytes} bytes, {wasmFreePages} free pages) ...{' '}
                  <span className="text-[#26A269]">VERIFIED</span>
                </div>
              </>
            )}
            {postStage >= 4 && (
              <div className="text-[#F68E68] pt-2">
                Handing control to boot target:{' '}
                {bootTarget === 'mosambios'
                  ? 'MosambiOS 2.4 LTS (Ubuntu-Style GNOME Desktop)'
                  : 'Kisapu Bare-Metal WebGL Monitor'}
                ...
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-4 text-sm">
          <div className="text-stone-400">
            Configure Segmential Clementios firmware or boot directly into MosambiOS
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onEnterSetup}
              className="px-4 py-1.5 bg-[#262626] hover:bg-[#333333] text-stone-100 border border-white/15 rounded-md text-sm whitespace-nowrap shrink-0 cursor-pointer"
            >
              BIOS Setup (F2)
            </button>
            <button
              type="button"
              onClick={() => onCompleteBoot(bootTarget)}
              className="px-4 py-1.5 bg-[#E95420] hover:bg-[#F26D3D] text-white font-semibold rounded-md text-sm whitespace-nowrap shrink-0 cursor-pointer"
            >
              Boot Immediately
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (mode === 'bios-setup') {
    const tabs: { id: BiosTab; label: string }[] = [
      { id: 'main', label: 'Main' },
      { id: 'cpu', label: 'Kisapu CPU' },
      { id: 'storage', label: 'M-Disk' },
      { id: 'kernel', label: 'SClemel WASM' },
      { id: 'boot', label: 'Boot' },
    ];

    return (
      <div
        className="w-full h-full bg-[#1C141A] text-stone-100 font-unifont flex flex-col justify-between select-none overflow-y-auto"
        data-testid="bios-setup-screen"
      >
        <div>
          <div className="bg-[#E95420] text-white px-5 py-2 flex items-center justify-between text-sm font-semibold">
            <span>Segmential Clementios BIOS Setup Utility</span>
            <span>GNU Unifont Console · Rev 2.40</span>
          </div>

          <div className="flex items-center gap-1 px-4 pt-3 border-b border-white/10 bg-[#251A22]">
            {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`px-4 py-2 text-sm border-t border-x rounded-t-md whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === t.id
                    ? 'bg-[#1C141A] text-[#F68E68] border-white/15'
                    : 'bg-transparent text-stone-400 border-transparent hover:text-stone-100'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="p-6 grid grid-cols-1 md:grid-cols-3 gap-6 text-sm">
            <div className="md:col-span-2 space-y-3 border border-white/10 rounded-lg p-4 bg-[#241B22]">
              {activeTab === 'main' && (
                <>
                  <div className="text-[#F68E68] border-b border-white/10 pb-2 mb-2">
                    System Overview
                  </div>
                  <div className="flex justify-between">
                    <span className="text-stone-400">BIOS Vendor</span>
                    <span>Segmential Clementios Open Firmware</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-stone-400">Firmware Font</span>
                    <span>GNU Unifont 16x16 Bitmap</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-stone-400">Processor</span>
                    <span>Kisapu (Kinnow Satsuma x86-KS)</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-stone-400">System Memory</span>
                    <span className="tabular-nums">64 MB Virtual / 64 KB Direct Window</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-stone-400">Display Pipeline</span>
                    <span>WebGL2 Shader Compositor + 320x200 VRAM</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-stone-400">Audio Processing Unit</span>
                    <span>YuzAUD (UzAud) 4-Ch APU @ 44.1 kHz</span>
                  </div>
                </>
              )}

              {activeTab === 'cpu' && (
                <>
                  <div className="text-[#F68E68] border-b border-white/10 pb-2 mb-2">
                    Kisapu CPU Configuration
                  </div>
                  <div className="flex items-center justify-between py-1">
                    <span className="text-stone-400">Clock Target Frequency</span>
                    <div className="flex items-center gap-2">
                      {[320, 480, 720].map((mhz) => (
                        <button
                          key={mhz}
                          type="button"
                          onClick={() => onClockChange(mhz)}
                          className={`px-3 py-1 border rounded text-xs cursor-pointer ${
                            cpu.clockMhz === mhz
                              ? 'border-[#E95420] bg-[#E95420]/20 text-white'
                              : 'border-white/15 text-stone-300 hover:border-white/30'
                          }`}
                        >
                          {mhz} MHz
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-stone-400">WebGL 2D Framebuffer</span>
                    <span className="text-[#26A269]">[Enabled]</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-stone-400">Current EIP</span>
                    <span className="tabular-nums">{formatHex32(cpu.registers.EIP)}</span>
                  </div>
                </>
              )}

              {activeTab === 'storage' && (
                <>
                  <div className="text-[#F68E68] border-b border-white/10 pb-2 mb-2">
                    M-Disk Virtual Storage Device
                  </div>
                  <div className="flex justify-between">
                    <span className="text-stone-400">Primary Drive</span>
                    <span>{mdiskStats.deviceName}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-stone-400">Total Capacity</span>
                    <span className="tabular-nums">
                      {mdiskStats.capacityMb} MB ({mdiskStats.totalSectors} sectors)
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-stone-400">Allocated Files / Dirs</span>
                    <span className="tabular-nums">
                      {mdiskStats.fileCount} files / {mdiskStats.dirCount} dirs
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-stone-400">Boot Partition</span>
                    <span>/dev/mdisk0p1 (MosambiOS Linux)</span>
                  </div>
                </>
              )}

              {activeTab === 'kernel' && (
                <>
                  <div className="text-[#F68E68] border-b border-white/10 pb-2 mb-2">
                    SClemel WebAssembly Kernel Image
                  </div>
                  <div className="flex justify-between">
                    <span className="text-stone-400">Kernel Image</span>
                    <span>/boot/sclemel.wasm</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-stone-400">WASM Module Size</span>
                    <span className="tabular-nums">{wasmBytes} bytes</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-stone-400">Free Linear Pages</span>
                    <span className="tabular-nums">{wasmFreePages} / 16 pages</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-stone-400">Default Shell</span>
                    <span>/bin/csh (Calamansish / Citrish)</span>
                  </div>
                </>
              )}

              {activeTab === 'boot' && (
                <>
                  <div className="text-[#F68E68] border-b border-white/10 pb-2 mb-2">
                    Select Boot Operating System / Target
                  </div>
                  <div className="space-y-2 pt-1">
                    <button
                      type="button"
                      onClick={() => onSelectBootTarget('mosambios')}
                      className={`w-full text-left px-3 py-2 border rounded flex items-center justify-between cursor-pointer ${
                        bootTarget === 'mosambios'
                          ? 'border-[#E95420] bg-[#E95420]/20 text-white'
                          : 'border-white/15 text-stone-300 hover:border-white/30'
                      }`}
                    >
                      <span>1. MosambiOS 2.4 LTS (Ubuntu GNOME Desktop + SClemel WASM)</span>
                      <span className="text-xs">{bootTarget === 'mosambios' ? 'SELECTED' : ''}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onSelectBootTarget('kisapu-baremetal')}
                      className={`w-full text-left px-3 py-2 border rounded flex items-center justify-between cursor-pointer ${
                        bootTarget === 'kisapu-baremetal'
                          ? 'border-[#E95420] bg-[#E95420]/20 text-white'
                          : 'border-white/15 text-stone-300 hover:border-white/30'
                      }`}
                    >
                      <span>2. Kisapu Bare-Metal WebGL Framebuffer (x86-KS Direct)</span>
                      <span className="text-xs">
                        {bootTarget === 'kisapu-baremetal' ? 'SELECTED' : ''}
                      </span>
                    </button>
                  </div>
                </>
              )}
            </div>

            <div className="border border-white/10 rounded-lg p-4 bg-[#241B22] flex flex-col justify-between">
              <div className="space-y-2">
                <div className="text-[#F68E68] border-b border-white/10 pb-2">Item Help</div>
                <p className="text-stone-300 text-xs leading-relaxed">
                  Segmential Clementios initializes the Kisapu x86-KS CPU, binds the WebGL2 display
                  framebuffer, mounts M-Disk, and boots the SClemel WebAssembly kernel.
                </p>
              </div>
              <div className="space-y-2 pt-4">
                <button
                  type="button"
                  onClick={() => onCompleteBoot(bootTarget)}
                  className="w-full py-2 px-3 bg-[#E95420] hover:bg-[#F26D3D] text-white font-semibold rounded-md text-sm cursor-pointer"
                >
                  Save &amp; Boot Target
                </button>
                <button
                  type="button"
                  onClick={() => onCompleteBoot('mosambios')}
                  className="w-full py-2 px-3 bg-[#2E2E2E] hover:bg-[#3A3A3A] text-stone-100 border border-white/15 rounded-md text-sm cursor-pointer"
                >
                  Boot MosambiOS LTS
                </button>
              </div>
            </div>
          </div>
        </div>

        <div className="bg-[#251A22] border-t border-white/10 px-5 py-2 flex items-center justify-between text-xs text-stone-400">
          <span>Segmential Clementios Open Firmware</span>
          <span>Click tabs to inspect hardware · Save &amp; Boot to launch OS</span>
        </div>
      </div>
    );
  }

  // Bare-metal Kisapu 2D GPU framebuffer rendered on WebGL Emulator Screen
  return (
    <div
      className="w-full h-full bg-[#18181B] flex flex-col justify-between p-4 select-none"
      data-testid="baremetal-monitor-screen"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
        <div>
          <div className="text-sm font-semibold text-[#F68E68] font-unifont">
            Kisapu Bare-Metal WebGL Framebuffer (320x200 VRAM)
          </div>
          <div className="text-xs text-stone-400 font-mono tabular-nums">
            EIP: {formatHex32(cpu.registers.EIP)} · EAX: {formatHex32(cpu.registers.EAX)} · EBX:{' '}
            {formatHex32(cpu.registers.EBX)} · Cycles: {cpu.cycles} ·{' '}
            {cpu.halted ? 'HALTED' : 'READY'}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onStepCpu}
            className="px-3 py-1.5 text-xs bg-[#2B2B2E] hover:bg-[#38383C] text-stone-100 border border-white/15 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
          >
            Step
          </button>
          <button
            type="button"
            onClick={onRunCpu}
            className="px-3 py-1.5 text-xs bg-[#E95420] hover:bg-[#F26D3D] text-white font-semibold rounded-md whitespace-nowrap shrink-0 cursor-pointer"
          >
            Run Program
          </button>
          <button
            type="button"
            onClick={onResetCpu}
            className="px-3 py-1.5 text-xs bg-[#2B2B2E] hover:bg-[#38383C] text-stone-200 border border-white/15 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
          >
            Reset
          </button>
          <button
            type="button"
            onClick={() => onCompleteBoot('mosambios')}
            className="px-3 py-1.5 text-xs bg-[#26A269] hover:bg-[#2EC27E] text-white font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer"
          >
            Boot MosambiOS
          </button>
        </div>
      </div>

      <div className="flex-1 flex items-center justify-center py-3">
        <WebGLEmulatorScreen
          mode="vram"
          wallpaperId="topographic"
          vram={cpu.vram}
          vramVersion={vramVersion}
          className="w-full max-w-[660px] aspect-[16/10] border border-white/15 rounded-lg shadow-xl"
        />
      </div>
    </div>
  );
};
