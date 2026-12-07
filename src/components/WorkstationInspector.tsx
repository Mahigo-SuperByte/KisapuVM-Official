import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Play, StepForward, RotateCcw, Terminal, HardDrive, Cpu, Layers, Volume2 } from 'lucide-react';
import {
  KISAPU_REG_NAMES,
  KISAPU_VRAM_HEIGHT,
  KISAPU_VRAM_WIDTH,
  formatHex32,
  formatHex8,
  type KisapuCpu,
} from '../vm/kisapuCpu';
import type { MDiskDevice } from '../vm/mdiskFs';
import type { SClemelKernel, SclemelSyscallResult } from '../vm/sclemelWasm';
import type { YuzAudApu } from '../vm/yuzAudApu';
import { YuzAudMixerApp } from './apps/YuzAudMixerApp';

export type InspectorTab = 'cpu' | 'memory' | 'mdisk' | 'kernel' | 'apu';

interface WorkstationInspectorProps {
  activeTab: InspectorTab;
  onChangeTab: (tab: InspectorTab) => void;
  cpu: KisapuCpu;
  kernel: SClemelKernel;
  mdisk: MDiskDevice;
  apu: YuzAudApu;
  cpuVersion: number;
  diskVersion: number;
  apuVersion: number;
  onStepCpu: () => void;
  onRunCpu: () => void;
  onResetCpu: () => void;
  onAssembleSource: (src: string) => { ok: boolean; bytesWritten: number; error?: string };
  onWasmRefresh: () => void;
  onApuChange: () => void;
  onSwitchToBaremetal: () => void;
}

export const WorkstationInspector: React.FC<WorkstationInspectorProps> = ({
  activeTab,
  onChangeTab,
  cpu,
  kernel,
  mdisk,
  apu,
  cpuVersion,
  diskVersion,
  apuVersion,
  onStepCpu,
  onRunCpu,
  onResetCpu,
  onAssembleSource,
  onWasmRefresh,
  onApuChange,
  onSwitchToBaremetal,
}) => {
  const [asmDraft, setAsmDraft] = useState(cpu.sourceCode);
  const [asmStatus, setAsmStatus] = useState<string>('');
  const [ramPage, setRamPage] = useState<number>(0x0100);
  const [sectorNum, setSectorNum] = useState<number>(0);
  const [lastSyscall, setLastSyscall] = useState<SclemelSyscallResult | null>(null);
  const vramPreviewRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    setAsmDraft(cpu.sourceCode);
  }, [cpu.sourceCode, cpuVersion]);

  useEffect(() => {
    if (activeTab !== 'memory') return;
    const canvas = vramPreviewRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const img = new ImageData(new Uint8ClampedArray(cpu.vram), KISAPU_VRAM_WIDTH, KISAPU_VRAM_HEIGHT);
    ctx.putImageData(img, 0, 0);
  }, [activeTab, cpu, cpuVersion]);

  const disasm = useMemo(() => cpu.disassemble(0x0100, 26), [cpu, cpuVersion]);
  const sectorHex = useMemo(() => mdisk.readSectorHex(sectorNum), [mdisk, sectorNum, diskVersion]);
  const mdiskStats = useMemo(() => mdisk.getStats(), [mdisk, diskVersion]);

  const ramRows = useMemo(() => {
    const rows: { addr: string; hex: string; ascii: string }[] = [];
    for (let r = 0; r < 16; r++) {
      const base = (ramPage + r * 16) & 0xffff;
      const slice = cpu.ram.slice(base, base + 16);
      rows.push({
        addr: formatHex32(base),
        hex: Array.from(slice).map(formatHex8).join(' '),
        ascii: Array.from(slice)
          .map((b) => (b >= 32 && b <= 126 ? String.fromCharCode(b) : '.'))
          .join(''),
      });
    }
    return rows;
  }, [cpu.ram, ramPage, cpuVersion]);

  const handleAssemble = () => {
    const res = onAssembleSource(asmDraft);
    if (res.ok) {
      setAsmStatus(`Assembled ${res.bytesWritten} bytes at 0x0100`);
    } else {
      setAsmStatus(res.error ?? 'Assembly error');
    }
  };

  const tabs: { id: InspectorTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'cpu', label: 'Kisapu CPU & x86-KS', icon: Cpu },
    { id: 'memory', label: 'RAM & 2D VRAM', icon: Layers },
    { id: 'mdisk', label: 'M-Disk Storage', icon: HardDrive },
    { id: 'kernel', label: 'SClemel WASM Kernel', icon: Terminal },
    { id: 'apu', label: 'YuzAUD APU', icon: Volume2 },
  ];

  return (
    <div className="bg-[#202024] border border-white/10 rounded-xl overflow-hidden flex flex-col">
      <div className="px-4 py-2.5 bg-[#26262B] border-b border-white/10 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 overflow-x-auto">
          {tabs.map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => onChangeTab(t.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  activeTab === t.id
                    ? 'bg-[#E95420] text-white font-semibold'
                    : 'text-stone-300 hover:bg-white/10'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 text-xs font-mono text-stone-400 tabular-nums">
          <span>Cycles: {cpu.cycles}</span>
          <span aria-hidden="true">·</span>
          <span>EIP: {formatHex32(cpu.registers.EIP)}</span>
        </div>
      </div>

      {activeTab === 'cpu' && (
        <div className="p-4 grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Registers & Controls */}
          <div className="lg:col-span-4 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onStepCpu}
                className="px-3 py-1.5 bg-[#2C2C32] hover:bg-[#383840] border border-white/10 rounded-md text-xs inline-flex items-center gap-1.5 cursor-pointer"
              >
                <StepForward className="w-3.5 h-3.5" />
                Step
              </button>
              <button
                type="button"
                onClick={onRunCpu}
                className="px-3 py-1.5 bg-[#E95420] hover:bg-[#F26D3D] text-white font-semibold rounded-md text-xs inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                Run
              </button>
              <button
                type="button"
                onClick={onResetCpu}
                className="px-3 py-1.5 bg-[#2C2C32] hover:bg-[#383840] border border-white/10 rounded-md text-xs inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset
              </button>
              <button
                type="button"
                onClick={onSwitchToBaremetal}
                className="px-3 py-1.5 bg-[#2C2C32] hover:bg-[#383840] border border-white/10 rounded-md text-xs text-[#F68E68] cursor-pointer"
              >
                View 2D Monitor
              </button>
            </div>

            <div className="border border-white/10 rounded-lg bg-[#161618] divide-y divide-white/5">
              {KISAPU_REG_NAMES.map((reg) => (
                <div
                  key={reg}
                  className="px-3 py-1.5 flex items-center justify-between text-xs font-mono tabular-nums"
                >
                  <span className="text-stone-400">{reg}</span>
                  <span className="text-[#F68E68]">{formatHex32(cpu.registers[reg])}</span>
                </div>
              ))}
              <div className="px-3 py-1.5 flex items-center justify-between text-xs font-mono tabular-nums">
                <span className="text-stone-400">EIP</span>
                <span className="text-[#26A269]">{formatHex32(cpu.registers.EIP)}</span>
              </div>
              <div className="px-3 py-1.5 flex items-center justify-between text-xs font-mono tabular-nums">
                <span className="text-stone-400">EFLAGS</span>
                <span className="text-stone-200">{formatHex32(cpu.registers.EFLAGS)}</span>
              </div>
            </div>

            <div className="text-[11px] font-mono text-stone-400 space-y-1">
              <div>Status: {cpu.halted ? 'HALTED' : 'READY'}</div>
              <div>Last INT: {cpu.lastInterrupt}</div>
              <div>Fibonacci [0x2000]: {cpu.readU32(0x2000)}</div>
            </div>
          </div>

          {/* Disassembler */}
          <div className="lg:col-span-4 border border-white/10 rounded-lg bg-[#161618] flex flex-col">
            <div className="px-3 py-2 border-b border-white/10 text-xs font-semibold text-stone-300">
              Live x86-KS Disassembly
            </div>
            <div className="flex-1 overflow-y-auto max-h-[360px] divide-y divide-white/5 font-mono text-[11px] tabular-nums">
              {disasm.map((row) => {
                const isCurrent = row.addr === cpu.registers.EIP;
                return (
                  <div
                    key={row.addr}
                    className={`px-3 py-1 flex items-center justify-between gap-2 ${
                      isCurrent ? 'bg-[#E95420]/20 text-white' : 'text-stone-300'
                    }`}
                  >
                    <span className="text-stone-500">{formatHex32(row.addr)}</span>
                    <span className="flex-1 truncate font-medium">{row.mnemonic}</span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Assembler Editor */}
          <div className="lg:col-span-4 border border-white/10 rounded-lg bg-[#161618] flex flex-col">
            <div className="px-3 py-2 border-b border-white/10 flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-stone-300">Kisapu x86-KS Assembler</span>
              <button
                type="button"
                onClick={handleAssemble}
                className="px-2.5 py-1 bg-[#E95420] hover:bg-[#F26D3D] text-white font-semibold rounded text-[11px] cursor-pointer"
              >
                Assemble &amp; Load
              </button>
            </div>
            <textarea
              value={asmDraft}
              onChange={(e) => setAsmDraft(e.target.value)}
              aria-label="Kisapu assembly code"
              spellCheck={false}
              className="flex-1 min-h-[240px] p-3 bg-transparent font-mono text-[11px] text-stone-100 focus:outline-none resize-none"
            />
            {asmStatus && (
              <div className="px-3 py-1.5 border-t border-white/10 text-[11px] text-[#26A269]">
                {asmStatus}
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'memory' && (
        <div className="p-4 grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 border border-white/10 rounded-lg bg-[#161618] overflow-hidden">
            <div className="px-3 py-2 border-b border-white/10 flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-stone-300">Physical RAM Hex Inspector</span>
              <div className="flex items-center gap-1.5">
                {[
                  { label: '0x0100 Code', addr: 0x0100 },
                  { label: '0x2000 Data', addr: 0x2000 },
                  { label: '0xEF80 Stack', addr: 0xef80 },
                ].map((p) => (
                  <button
                    key={p.addr}
                    type="button"
                    onClick={() => setRamPage(p.addr)}
                    className={`px-2 py-1 text-[11px] rounded cursor-pointer ${
                      ramPage === p.addr
                        ? 'bg-[#E95420] text-white font-semibold'
                        : 'bg-[#2C2C32] text-stone-300 hover:bg-[#383840]'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="p-3 font-mono text-[11px] overflow-x-auto space-y-1 tabular-nums">
              {ramRows.map((row) => (
                <div key={row.addr} className="flex items-center gap-4 text-stone-300 whitespace-nowrap">
                  <span className="text-[#F68E68]">{row.addr}</span>
                  <span>{row.hex}</span>
                  <span className="text-stone-500">{row.ascii}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-5 space-y-3">
            <div className="border border-white/10 rounded-lg bg-[#161618] p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-stone-300">
                  GPU2D VRAM Framebuffer (320x200)
                </span>
                <span className="text-[11px] font-mono text-stone-400 tabular-nums">
                  {cpu.gpuCommands.length} blits
                </span>
              </div>
              <canvas
                ref={vramPreviewRef}
                width={KISAPU_VRAM_WIDTH}
                height={KISAPU_VRAM_HEIGHT}
                className="w-full aspect-[16/10] rounded border border-white/15 bg-[#121214]"
                style={{ imageRendering: 'pixelated' }}
              />
            </div>

            <div className="border border-white/10 rounded-lg bg-[#161618] p-3 space-y-1.5 max-h-40 overflow-y-auto">
              <div className="text-xs font-semibold text-stone-300">Hardware 2D Command Log</div>
              {cpu.gpuCommands.length === 0 ? (
                <div className="text-xs text-stone-500">No 2D blitter commands recorded yet.</div>
              ) : (
                cpu.gpuCommands.slice(0, 8).map((cmd) => (
                  <div
                    key={cmd.id}
                    className="flex items-center justify-between text-[11px] font-mono text-stone-300 tabular-nums"
                  >
                    <span>
                      {cmd.op} ({cmd.x},{cmd.y} {cmd.w}x{cmd.h})
                    </span>
                    <span className="text-[#F68E68]">{cmd.colorHex}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {activeTab === 'mdisk' && (
        <div className="p-4 grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-5 border border-white/10 rounded-lg bg-[#161618] p-3 space-y-3">
            <div className="text-xs font-semibold text-stone-300">M-Disk Geometry &amp; Partitions</div>
            <div className="space-y-1.5 text-xs font-mono text-stone-300 tabular-nums">
              <div className="flex justify-between">
                <span className="text-stone-400">Device</span>
                <span>{mdiskStats.deviceName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-stone-400">Capacity</span>
                <span>{mdiskStats.capacityMb} MB ({mdiskStats.totalSectors} sectors)</span>
              </div>
              <div className="flex justify-between">
                <span className="text-stone-400">Allocated Sectors</span>
                <span>{mdiskStats.usedSectors}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-stone-400">Files / Directories</span>
                <span>
                  {mdiskStats.fileCount} / {mdiskStats.dirCount}
                </span>
              </div>
            </div>

            <div className="pt-2 border-t border-white/10 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-stone-300 font-semibold">Inspect Sector</span>
                <div className="flex items-center gap-1.5">
                  {[0, 64, 66, 70].map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setSectorNum(s)}
                      className={`px-2 py-0.5 text-[11px] rounded font-mono cursor-pointer ${
                        sectorNum === s
                          ? 'bg-[#E95420] text-white font-semibold'
                          : 'bg-[#2C2C32] text-stone-300 hover:bg-[#383840]'
                      }`}
                    >
                      S{s}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <div className="lg:col-span-7 border border-white/10 rounded-lg bg-[#161618] overflow-hidden">
            <div className="px-3 py-2 border-b border-white/10 text-xs font-semibold text-stone-300 font-mono tabular-nums">
              M-Disk Sector {sectorNum} Raw Hex Dump (512 bytes)
            </div>
            <div className="p-3 font-mono text-[11px] overflow-x-auto space-y-1 tabular-nums">
              {sectorHex.map((row) => (
                <div key={row.offsetHex} className="flex items-center gap-4 text-stone-300 whitespace-nowrap">
                  <span className="text-[#F68E68]">{row.offsetHex}</span>
                  <span>{row.hex}</span>
                  <span className="text-stone-500">{row.ascii}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {activeTab === 'kernel' && (
        <div className="p-4 grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-5 space-y-3">
            <div className="border border-white/10 rounded-lg bg-[#161618] p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-stone-300">
                  SClemel WebAssembly Runtime
                </span>
                <span className="text-[11px] font-mono text-[#26A269]">
                  {kernel.ready ? 'WASM LIVE' : 'INITIALIZING'}
                </span>
              </div>
              <div className="text-xs font-mono text-stone-300 space-y-1 tabular-nums">
                <div className="flex justify-between">
                  <span className="text-stone-400">WASM Binary Size</span>
                  <span>{kernel.wasmModuleSize} bytes</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-stone-400">Free Linear Pages</span>
                  <span>{kernel.getFreePages()} / 16 pages</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-stone-400">Syscalls Dispatched</span>
                  <span>{kernel.syscallCount}</span>
                </div>
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setLastSyscall(kernel.allocPages(1));
                    onWasmRefresh();
                  }}
                  className="px-2.5 py-1.5 bg-[#E95420] hover:bg-[#F26D3D] text-white font-semibold rounded-md text-xs cursor-pointer"
                >
                  wasm alloc_page(1)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLastSyscall(kernel.scheduleTick(1, 2));
                    onWasmRefresh();
                  }}
                  className="px-2.5 py-1.5 bg-[#2C2C32] hover:bg-[#383840] border border-white/10 rounded-md text-xs cursor-pointer"
                >
                  wasm schedule_tick()
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLastSyscall(kernel.ipcChecksum(0x420, 99));
                    onWasmRefresh();
                  }}
                  className="px-2.5 py-1.5 bg-[#2C2C32] hover:bg-[#383840] border border-white/10 rounded-md text-xs cursor-pointer"
                >
                  wasm ipc_checksum()
                </button>
              </div>

              {lastSyscall && (
                <div className="p-2 bg-[#121214] border border-white/10 rounded text-[11px] font-mono text-[#F68E68] tabular-nums">
                  {lastSyscall.name}({lastSyscall.args.join(', ')}) → {lastSyscall.hexResult} (
                  {lastSyscall.result})
                </div>
              )}
            </div>
          </div>

          <div className="lg:col-span-7 border border-white/10 rounded-lg bg-[#161618] p-3 space-y-2">
            <div className="text-xs font-semibold text-stone-300">SClemel Kernel Process Table</div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs font-mono tabular-nums">
                <thead className="text-stone-400 border-b border-white/10">
                  <tr>
                    <th className="py-1.5 pr-3">PID</th>
                    <th className="py-1.5 pr-3">Command</th>
                    <th className="py-1.5 pr-3">State</th>
                    <th className="py-1.5 pr-3 text-right">Pages</th>
                    <th className="py-1.5 text-right">Ticks</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5 text-stone-200">
                  {kernel.processes.map((p) => (
                    <tr key={p.pid}>
                      <td className="py-1.5 pr-3 text-[#F68E68]">{p.pid}</td>
                      <td className="py-1.5 pr-3">{p.name}</td>
                      <td className="py-1.5 pr-3 text-[#26A269]">{p.state}</td>
                      <td className="py-1.5 pr-3 text-right">{p.wasmPages}</td>
                      <td className="py-1.5 text-right">{p.cpuTicks}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'apu' && (
        <div className="min-h-[420px]">
          <YuzAudMixerApp apu={apu} apuVersion={apuVersion} onApuChange={onApuChange} />
        </div>
      )}
    </div>
  );
};
