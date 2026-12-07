import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Power, Maximize2, Minimize2, Volume2, VolumeX } from 'lucide-react';
import { KisapuCpu } from './vm/kisapuCpu';
import { SClemelKernel } from './vm/sclemelWasm';
import { MDiskDevice } from './vm/mdiskFs';
import { YuzAudApu } from './vm/yuzAudApu';
import {
  decodeVmSnapshot,
  encodeVmSnapshot,
  type BootTarget,
  type CursorTheme,
  type HexSnapshotFormat,
  type VmStateSnapshot,
} from './vm/hexitraCodec';
import type { PomeloniaCatalogItem } from './vm/citriLang';
import { BiosCanvas } from './components/BiosCanvas';
import { MosambiDesktop } from './components/MosambiDesktop';
import { MosambiLoginScreen } from './components/MosambiLoginScreen';
import { WorkstationInspector, type InspectorTab } from './components/WorkstationInspector';
import { ManduckCloudApp } from './components/apps/ManduckCloudApp';
import type { MosambiUserAccount } from './vm/mosambiAuth';

type WorkstationView = 'display' | 'hardware' | 'storage' | 'manduck';
type ScreenPhase = 'post' | 'bios-setup' | 'mosambios' | 'baremetal';

export default function App() {
  const autostart = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('autostart') === '1';
  }, []);

  const emulatorStageRef = useRef<HTMLDivElement | null>(null);

  const kernelRef = useRef<SClemelKernel | null>(null);
  if (!kernelRef.current) kernelRef.current = new SClemelKernel();

  const mdiskRef = useRef<MDiskDevice | null>(null);
  if (!mdiskRef.current) mdiskRef.current = new MDiskDevice();

  const apuRef = useRef<YuzAudApu | null>(null);
  if (!apuRef.current) apuRef.current = new YuzAudApu();

  const cpuRef = useRef<KisapuCpu | null>(null);
  if (!cpuRef.current) {
    cpuRef.current = new KisapuCpu((vector, regs) => {
      const k = kernelRef.current;
      if (k && k.ready) {
        const res = k.ipcChecksum(regs.EAX, vector);
        return `SClemel WASM INT 0x${vector.toString(16).toUpperCase()} -> ${res.hexResult}`;
      }
      return `INT 0x${vector.toString(16).toUpperCase()}`;
    });
  }

  const cpu = cpuRef.current;
  const kernel = kernelRef.current;
  const mdisk = mdiskRef.current;
  const apu = apuRef.current;

  const [workstationView, setWorkstationView] = useState<WorkstationView>('display');
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('cpu');
  const [bootTarget, setBootTarget] = useState<BootTarget>('mosambios');
  const [screenPhase, setScreenPhase] = useState<ScreenPhase>(autostart ? 'mosambios' : 'post');
  const [cursorTheme, setCursorTheme] = useState<CursorTheme>('citrus-arrow');
  const [wallpaperId, setWallpaperId] = useState<string>('topographic');
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [installedAppIds, setInstalledAppIds] = useState<string[]>([]);
  const [cpuVersion, setCpuVersion] = useState(0);
  const [diskVersion, setDiskVersion] = useState(0);
  const [apuVersion, setApuVersion] = useState(0);
  const [wasmReady, setWasmReady] = useState(false);
  const [authenticatedUser, setAuthenticatedUser] = useState<MosambiUserAccount | null>(null);

  useEffect(() => {
    let mounted = true;
    kernel.boot().then(() => {
      if (mounted) {
        setWasmReady(true);
        setCpuVersion((v) => v + 1);
      }
    });
    return () => {
      mounted = false;
    };
  }, [kernel]);

  // Sync Escape key & native Fullscreen API state
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isFullscreen) {
        setIsFullscreen(false);
      }
    };
    const onFsChange = () => {
      if (!document.fullscreenElement) {
        // Only drop fullscreen automatically if native fullscreen exited via Esc
        setIsFullscreen((prev) => (prev ? false : prev));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('fullscreenchange', onFsChange);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('fullscreenchange', onFsChange);
    };
  }, [isFullscreen]);

  const handleToggleFullscreen = useCallback(() => {
    setIsFullscreen((prev) => {
      const next = !prev;
      if (next) {
        if (document.fullscreenEnabled && emulatorStageRef.current?.requestFullscreen) {
          emulatorStageRef.current.requestFullscreen().catch(() => {
            // CSS expanded fullscreen remains active seamlessly when native Fullscreen API is restricted
          });
        }
      } else if (document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      }
      return next;
    });
  }, []);

  const handleCompleteBoot = useCallback(
    (target: BootTarget) => {
      setBootTarget(target);
      if (target === 'kisapu-baremetal') {
        cpu.reset(true);
        cpu.run(500);
        setCpuVersion((v) => v + 1);
        setScreenPhase('baremetal');
      } else if (target === 'bios-setup') {
        setScreenPhase('bios-setup');
      } else {
        apu.playMosambiChime();
        setApuVersion((v) => v + 1);
        setScreenPhase('mosambios');
      }
    },
    [cpu, apu],
  );

  const handleRebootPost = useCallback(() => {
    setIsFullscreen(false);
    if (document.fullscreenElement && document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    }
    setAuthenticatedUser(null);
    setWorkstationView('display');
    apu.playBiosBeep();
    setApuVersion((v) => v + 1);
    setScreenPhase('post');
  }, [apu]);

  const handleEnterBiosSetup = useCallback(() => {
    setIsFullscreen(false);
    setAuthenticatedUser(null);
    setWorkstationView('display');
    setScreenPhase('bios-setup');
  }, []);

  const handleStepCpu = useCallback(() => {
    cpu.step();
    setCpuVersion((v) => v + 1);
  }, [cpu]);

  const handleRunCpu = useCallback(() => {
    cpu.run(1000);
    setCpuVersion((v) => v + 1);
  }, [cpu]);

  const handleResetCpu = useCallback(() => {
    cpu.reset(true);
    setCpuVersion((v) => v + 1);
  }, [cpu]);

  const handleAssembleSource = useCallback(
    (src: string) => {
      const res = cpu.assembleAndLoad(src);
      setCpuVersion((v) => v + 1);
      return res;
    },
    [cpu],
  );

  const handleInstallApp = useCallback(
    (item: PomeloniaCatalogItem) => {
      mdisk.writeFile(`/apps/${item.fileName}`, item.source);
      setInstalledAppIds((prev) => (prev.includes(item.id) ? prev : [...prev, item.id]));
      setDiskVersion((v) => v + 1);
    },
    [mdisk],
  );

  const handleUninstallApp = useCallback(
    (item: PomeloniaCatalogItem) => {
      mdisk.remove(`/apps/${item.fileName}`);
      setInstalledAppIds((prev) => prev.filter((id) => id !== item.id));
      setDiskVersion((v) => v + 1);
    },
    [mdisk],
  );

  const handleGenerateEncoded = useCallback(
    (format: HexSnapshotFormat) => {
      const snap: VmStateSnapshot = {
        version: 1,
        createdAt: new Date().toISOString(),
        bootTarget,
        cursorTheme,
        wallpaperId,
        installedAppIds,
        cpu: cpu.exportSnapshot(),
        mdiskNodes: mdisk.exportNodes(),
        yuzAud: apu.exportSnapshot(),
      };
      return encodeVmSnapshot(snap, format);
    },
    [bootTarget, cursorTheme, wallpaperId, installedAppIds, cpu, mdisk, apu],
  );

  const handleRestorePayload = useCallback(
    (payload: string) => {
      try {
        const decoded = decodeVmSnapshot(payload);
        cpu.importSnapshot(decoded.snapshot.cpu);
        mdisk.importNodes(decoded.snapshot.mdiskNodes);
        if (decoded.snapshot.yuzAud) {
          apu.importSnapshot(decoded.snapshot.yuzAud);
        }
        setBootTarget(decoded.snapshot.bootTarget);
        setCursorTheme(decoded.snapshot.cursorTheme);
        setWallpaperId(decoded.snapshot.wallpaperId);
        setInstalledAppIds(decoded.snapshot.installedAppIds);
        setCpuVersion((v) => v + 1);
        setDiskVersion((v) => v + 1);
        setApuVersion((v) => v + 1);
        return {
          ok: true,
          message: `Restored ${decoded.format.toUpperCase()} snapshot (CRC ${decoded.checksum})`,
        };
      } catch (err) {
        return {
          ok: false,
          message: err instanceof Error ? err.message : 'Failed to decode Hexitra/Citral snapshot',
        };
      }
    },
    [cpu, mdisk, apu],
  );

  const mdiskStats = mdisk.getStats();

  const handleNavClick = (view: WorkstationView) => {
    setIsFullscreen(false);
    setWorkstationView(view);
    if (view === 'hardware') setInspectorTab('cpu');
    if (view === 'storage') setInspectorTab('mdisk');
  };

  return (
    <div className="min-h-screen bg-[#18181B] text-stone-100 flex flex-col">
      {/* Strict 3-Zone Top Bar Contract (Ubuntu Yaru Open-Source Style) */}
      <header className="border-b border-white/10 bg-[#1F1F23]">
        <div className="max-w-[1440px] mx-auto px-6 py-3.5 flex items-center justify-between gap-8">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              setWorkstationView('display');
            }}
            className="text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0 font-display"
          >
            Kisapu VM
          </a>

          <nav className="flex items-center gap-6 text-sm font-medium text-stone-400 overflow-x-auto">
            <button
              type="button"
              onClick={() => handleNavClick('display')}
              className={`hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                workstationView === 'display' ? 'text-[#E95420] font-semibold' : ''
              }`}
            >
              Display
            </button>
            <button
              type="button"
              onClick={() => handleNavClick('hardware')}
              className={`hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                workstationView === 'hardware' ? 'text-[#E95420] font-semibold' : ''
              }`}
            >
              Hardware
            </button>
            <button
              type="button"
              onClick={() => handleNavClick('storage')}
              className={`hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                workstationView === 'storage' ? 'text-[#E95420] font-semibold' : ''
              }`}
            >
              Storage
            </button>
            <button
              type="button"
              onClick={() => handleNavClick('manduck')}
              className={`hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                workstationView === 'manduck' ? 'text-[#E95420] font-semibold' : ''
              }`}
            >
              Manduck Cloud
            </button>
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={handleRebootPost}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#E95420] hover:bg-[#F26D3D] rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Power className="w-3.5 h-3.5" />
              Reboot BIOS
            </button>
          </div>
        </div>
      </header>

      {/* Main Open-Source Workstation Content */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-6 py-5 space-y-4">
        {workstationView === 'display' && (
          <div className="space-y-3">
            {/* Clean Open-Source Emulator Toolbar (no VirtualBox hypervisor bezel) */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 text-xs text-stone-400 tabular-nums">
                <span className="font-semibold text-stone-100">
                  {screenPhase === 'mosambios'
                    ? 'MosambiOS 2.4 LTS'
                    : screenPhase === 'baremetal'
                      ? 'Kisapu Bare-Metal Framebuffer'
                      : 'Segmential Clementios BIOS'}
                </span>
                <span aria-hidden="true">·</span>
                <span>Kisapu {cpu.clockMhz} MHz</span>
                <span aria-hidden="true">·</span>
                <span>WebGL2 Screen</span>
                <span aria-hidden="true">·</span>
                <span>SClemel {wasmReady ? 'WASM' : 'Init'}</span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    apu.muted = !apu.muted;
                    if (!apu.muted) apu.playBiosBeep();
                    setApuVersion((v) => v + 1);
                  }}
                  className="px-3 py-1.5 bg-[#242428] hover:bg-[#2F2F35] border border-white/10 rounded-md text-xs text-stone-200 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {apu.muted ? (
                    <VolumeX className="w-3.5 h-3.5 text-stone-400" />
                  ) : (
                    <Volume2 className="w-3.5 h-3.5 text-[#E95420]" />
                  )}
                  YuzAUD
                </button>
                <button
                  type="button"
                  onClick={handleEnterBiosSetup}
                  className="px-3 py-1.5 bg-[#242428] hover:bg-[#2F2F35] border border-white/10 rounded-md text-xs text-stone-200 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  BIOS Setup (F2)
                </button>
                <button
                  type="button"
                  onClick={() => handleCompleteBoot('kisapu-baremetal')}
                  className="px-3 py-1.5 bg-[#242428] hover:bg-[#2F2F35] border border-white/10 rounded-md text-xs text-stone-200 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  2D Bare-Metal
                </button>
                <button
                  type="button"
                  onClick={() => handleCompleteBoot('mosambios')}
                  className="px-3 py-1.5 bg-[#E95420] hover:bg-[#F26D3D] text-white font-semibold rounded-md text-xs whitespace-nowrap shrink-0 cursor-pointer"
                >
                  MosambiOS
                </button>
                <button
                  type="button"
                  onClick={handleToggleFullscreen}
                  className="px-3 py-1.5 bg-[#242428] hover:bg-[#2F2F35] border border-white/15 rounded-md text-xs text-stone-100 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {isFullscreen ? (
                    <>
                      <Minimize2 className="w-3.5 h-3.5 text-[#E95420]" />
                      Exit Fullscreen
                    </>
                  ) : (
                    <>
                      <Maximize2 className="w-3.5 h-3.5 text-[#E95420]" />
                      Fullscreen
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Direct Emulator Screen Container (Expands to Fullscreen cleanly) */}
            <div
              ref={emulatorStageRef}
              data-testid="emulator-screen-stage"
              className={
                isFullscreen
                  ? 'fixed inset-0 z-[9500] w-screen h-screen bg-[#171116] overflow-hidden'
                  : 'w-full h-[630px] rounded-xl border border-white/10 bg-[#171116] overflow-hidden shadow-2xl'
              }
            >
              {screenPhase === 'mosambios' ? (
                authenticatedUser ? (
                  <MosambiDesktop
                    cpu={cpu}
                    kernel={kernel}
                    mdisk={mdisk}
                    apu={apu}
                    apuVersion={apuVersion}
                    diskVersion={diskVersion}
                    installedAppIds={installedAppIds}
                    cursorTheme={cursorTheme}
                    wallpaperId={wallpaperId}
                    isFullscreen={isFullscreen}
                    currentUser={authenticatedUser}
                    onSignOut={() => setAuthenticatedUser(null)}
                    onToggleFullscreen={handleToggleFullscreen}
                    onRefreshDisk={() => setDiskVersion((v) => v + 1)}
                    onRefreshCpu={() => setCpuVersion((v) => v + 1)}
                    onApuChange={() => setApuVersion((v) => v + 1)}
                    onInstallApp={handleInstallApp}
                    onUninstallApp={handleUninstallApp}
                    onChangeCursor={setCursorTheme}
                    onChangeWallpaper={setWallpaperId}
                    onChangeClock={(mhz) => {
                      cpu.clockMhz = mhz;
                      setCpuVersion((v) => v + 1);
                    }}
                    onGenerateEncoded={handleGenerateEncoded}
                    onRestorePayload={handleRestorePayload}
                    onRebootBios={handleEnterBiosSetup}
                    onOpenHardwareInspector={() => {
                      setIsFullscreen(false);
                      setWorkstationView('hardware');
                      setInspectorTab('cpu');
                    }}
                  />
                ) : (
                  <MosambiLoginScreen
                    wallpaperId={wallpaperId}
                    onSignIn={(user) => {
                      apu.playMosambiChime();
                      setApuVersion((v) => v + 1);
                      setAuthenticatedUser(user);
                    }}
                    onRebootBios={handleEnterBiosSetup}
                  />
                )
              ) : (
                <BiosCanvas
                  mode={
                    screenPhase === 'post'
                      ? 'post'
                      : screenPhase === 'bios-setup'
                        ? 'bios-setup'
                        : 'baremetal'
                  }
                  cpu={cpu}
                  mdiskStats={mdiskStats}
                  wasmBytes={kernel.wasmModuleSize}
                  wasmFreePages={kernel.getFreePages()}
                  bootTarget={bootTarget}
                  vramVersion={cpuVersion}
                  onSelectBootTarget={setBootTarget}
                  onEnterSetup={handleEnterBiosSetup}
                  onCompleteBoot={handleCompleteBoot}
                  onStepCpu={handleStepCpu}
                  onRunCpu={handleRunCpu}
                  onResetCpu={handleResetCpu}
                  onClockChange={(mhz) => {
                    cpu.clockMhz = mhz;
                    setCpuVersion((v) => v + 1);
                  }}
                />
              )}
            </div>
          </div>
        )}

        {(workstationView === 'hardware' || workstationView === 'storage') && (
          <WorkstationInspector
            activeTab={inspectorTab}
            onChangeTab={setInspectorTab}
            cpu={cpu}
            kernel={kernel}
            mdisk={mdisk}
            apu={apu}
            cpuVersion={cpuVersion}
            diskVersion={diskVersion}
            apuVersion={apuVersion}
            onStepCpu={handleStepCpu}
            onRunCpu={handleRunCpu}
            onResetCpu={handleResetCpu}
            onAssembleSource={handleAssembleSource}
            onWasmRefresh={() => setCpuVersion((v) => v + 1)}
            onApuChange={() => setApuVersion((v) => v + 1)}
            onSwitchToBaremetal={() => {
              setWorkstationView('display');
              setScreenPhase('baremetal');
            }}
          />
        )}

        {workstationView === 'manduck' && (
          <div className="border border-white/10 rounded-xl overflow-hidden min-h-[580px]">
            <ManduckCloudApp
              onGenerateEncoded={handleGenerateEncoded}
              onRestorePayload={handleRestorePayload}
              vmSummary={{
                os: 'MosambiOS 2.4 LTS',
                cpu: `Kisapu ${cpu.clockMhz}MHz`,
                kernel: 'SClemel WASM',
                eip: `0x${(cpu.registers.EIP >>> 0).toString(16).toUpperCase().padStart(8, '0')}`,
                fileCount: mdiskStats.fileCount,
              }}
            />
          </div>
        )}
      </main>
    </div>
  );
}
