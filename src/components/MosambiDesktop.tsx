import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Terminal,
  ShoppingBag,
  FolderOpen,
  Code2,
  Cloud,
  Settings,
  Calculator,
  Palette,
  Cpu,
  X,
  Minus,
  Square,
  Copy,
  LayoutGrid,
  Gamepad2,
  FileText,
  Clock,
  Activity,
  Volume2,
  VolumeX,
  Maximize2,
  Minimize2,
  Power,
  Globe,
  LogOut,
  User,
} from 'lucide-react';
import type { KisapuCpu } from '../vm/kisapuCpu';
import type { MDiskDevice } from '../vm/mdiskFs';
import type { SClemelKernel } from '../vm/sclemelWasm';
import type { YuzAudApu } from '../vm/yuzAudApu';
import type { CursorTheme, HexSnapshotFormat } from '../vm/hexitraCodec';
import type { MosambiUserAccount } from '../vm/mosambiAuth';
import type { BrowserDownloadRecord } from '../vm/browserCapabilities';
import { buildDownloadDiskPath } from '../vm/browserCapabilities';
import { safeFetchJson, saveLocalManduckSnapshot } from '../vm/staticRuntime';
import { classifyCursorHoverTarget, type CursorHoverKind } from '../vm/emulatorDisplay';
import { POMELONIA_CATALOG, parseCitriApp, type PomeloniaCatalogItem } from '../vm/citriLang';
import { executeCitrishCommand } from '../vm/citrishShell';
import { WebGLEmulatorScreen } from './WebGLEmulatorScreen';
import { CitrishTerminal } from './apps/CitrishTerminal';
import { PomeloniaStore } from './apps/PomeloniaStore';
import { MDiskFilesApp } from './apps/MDiskFilesApp';
import { CitriAppStudio } from './apps/CitriAppStudio';
import { ManduckCloudApp } from './apps/ManduckCloudApp';
import { CitriAppRunner } from './apps/CitriAppRunner';
import { SettingsApp } from './apps/SettingsApp';
import { YuzAudMixerApp } from './apps/YuzAudMixerApp';
import { ChromiumBrowserApp } from './apps/ChromiumBrowserApp';

export interface DesktopWindow {
  id: string;
  appType:
    | 'csh'
    | 'browser'
    | 'pomelonia'
    | 'files'
    | 'studio'
    | 'manduck'
    | 'settings'
    | 'yuzaud'
    | 'capp';
  title: string;
  cappPath?: string;
  cappSource?: string;
  browserUrl?: string;
  filesInitialPath?: string;
  filesPathNonce?: number;
  x: number;
  y: number;
  w: number;
  h: number;
  z: number;
  minimized: boolean;
  maximized?: boolean;
}

interface MosambiDesktopProps {
  cpu: KisapuCpu;
  kernel: SClemelKernel;
  mdisk: MDiskDevice;
  apu: YuzAudApu;
  apuVersion: number;
  diskVersion: number;
  installedAppIds: string[];
  cursorTheme: CursorTheme;
  wallpaperId: string;
  isFullscreen: boolean;
  currentUser: MosambiUserAccount;
  onSignOut: () => void;
  onToggleFullscreen: () => void;
  onRefreshDisk: () => void;
  onRefreshCpu: () => void;
  onApuChange: () => void;
  onInstallApp: (item: PomeloniaCatalogItem) => void;
  onUninstallApp: (item: PomeloniaCatalogItem) => void;
  onChangeCursor: (theme: CursorTheme) => void;
  onChangeWallpaper: (id: string) => void;
  onChangeClock: (mhz: number) => void;
  onGenerateEncoded: (format: HexSnapshotFormat) => {
    format: HexSnapshotFormat;
    checksum: string;
    byteSize: number;
    payload: string;
  };
  onRestorePayload: (payload: string) => { ok: boolean; message: string };
  onRebootBios: () => void;
  onOpenHardwareInspector: () => void;
}

function detectElementHoverKind(target: EventTarget | null): CursorHoverKind {
  if (!(target instanceof Element)) return 'default';
  const dragEl = target.closest('[data-drag-handle="true"]');
  if (dragEl) return 'grab';

  const inputEl = target.closest('input, textarea, select');
  if (inputEl instanceof HTMLInputElement) {
    return classifyCursorHoverTarget({
      tagName: 'input',
      inputType: inputEl.type,
    });
  }
  if (inputEl instanceof HTMLTextAreaElement) {
    return classifyCursorHoverTarget({ tagName: 'textarea' });
  }
  if (inputEl instanceof HTMLSelectElement) {
    return classifyCursorHoverTarget({ tagName: 'select' });
  }

  const canvasEl = target.closest('canvas');
  if (canvasEl) {
    return classifyCursorHoverTarget({ tagName: 'canvas', isCanvas: true });
  }

  const clickableEl = target.closest('button, a, [role="button"], label');
  if (clickableEl) {
    return classifyCursorHoverTarget({
      tagName: clickableEl.tagName,
      role: clickableEl.getAttribute('role'),
      isClickable: true,
    });
  }

  return 'default';
}

export const MosambiDesktop: React.FC<MosambiDesktopProps> = ({
  cpu,
  kernel,
  mdisk,
  apu,
  apuVersion,
  diskVersion,
  installedAppIds,
  cursorTheme,
  wallpaperId,
  isFullscreen,
  currentUser,
  onSignOut,
  onToggleFullscreen,
  onRefreshDisk,
  onRefreshCpu,
  onApuChange,
  onInstallApp,
  onUninstallApp,
  onChangeCursor,
  onChangeWallpaper,
  onChangeClock,
  onGenerateEncoded,
  onRestorePayload,
  onRebootBios,
  onOpenHardwareInspector,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [windows, setWindows] = useState<DesktopWindow[]>([
    {
      id: 'win-csh-init',
      appType: 'csh',
      title: 'Citrish Terminal (csh)',
      x: 278,
      y: 44,
      w: 590,
      h: 365,
      z: 10,
      minimized: false,
      maximized: false,
    },
  ]);
  const [topZ, setTopZ] = useState(11);
  const [launcherOpen, setLauncherOpen] = useState(false);
  const [cshCwd, setCshCwd] = useState(currentUser.homeDir || '/home/citruser');
  const [clockText, setClockText] = useState(() =>
    new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
  );
  const [dateLabel] = useState(() =>
    new Date().toLocaleDateString([], { month: 'short', day: 'numeric' }),
  );
  const [cursorPos, setCursorPos] = useState<{
    x: number;
    y: number;
    normX: number;
    normY: number;
    visible: boolean;
  }>({
    x: 280,
    y: 200,
    normX: 0.35,
    normY: 0.35,
    visible: false,
  });
  const [hoverKind, setHoverKind] = useState<CursorHoverKind>('default');
  const [isPointerPressed, setIsPointerPressed] = useState(false);
  const [clickPulseId, setClickPulseId] = useState(0);
  const [clickPulseAt, setClickPulseAt] = useState(0);

  const dragRef = useRef<{
    id: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  useEffect(() => {
    const id = window.setInterval(() => {
      setClockText(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    }, 15000);
    return () => clearInterval(id);
  }, []);

  const focusWindow = useCallback(
    (id: string) => {
      setWindows((ws) => {
        const target = ws.find((w) => w.id === id);
        if (!target || (!target.minimized && target.z >= topZ)) return ws;
        const nextZ = topZ + 1;
        setTopZ(nextZ);
        return ws.map((w) => (w.id === id ? { ...w, z: nextZ, minimized: false } : w));
      });
    },
    [topZ],
  );

  const openOrFocusApp = useCallback(
    (
      appType: DesktopWindow['appType'],
      title: string,
      opts?: {
        cappPath?: string;
        cappSource?: string;
        browserUrl?: string;
        filesInitialPath?: string;
        w?: number;
        h?: number;
      },
    ) => {
      setLauncherOpen(false);
      setWindows((prev) => {
        const existing = prev.find((w) =>
          appType === 'capp'
            ? w.appType === 'capp' && w.cappPath === opts?.cappPath
            : w.appType === appType,
        );
        if (existing) {
          const nextZ = topZ + 1;
          setTopZ(nextZ);
          return prev.map((w) =>
            w.id === existing.id
              ? {
                  ...w,
                  minimized: false,
                  z: nextZ,
                  cappSource: opts?.cappSource ?? w.cappSource,
                  browserUrl: opts?.browserUrl ?? w.browserUrl,
                  filesInitialPath: opts?.filesInitialPath ?? w.filesInitialPath,
                  filesPathNonce: opts?.filesInitialPath ? (w.filesPathNonce ?? 0) + 1 : w.filesPathNonce,
                }
              : w,
          );
        }
        const nextZ = topZ + 1;
        setTopZ(nextZ);
        const offset = (prev.length % 5) * 24;
        const defaultW =
          appType === 'browser'
            ? 944
            : appType === 'studio' || appType === 'manduck'
              ? 680
              : appType === 'yuzaud'
                ? 580
                : 550;
        const defaultH =
          appType === 'browser'
            ? 562
            : appType === 'studio' || appType === 'manduck'
              ? 430
              : appType === 'yuzaud'
                ? 460
                : 385;
        const newWin: DesktopWindow = {
          id: `win-${appType}-${Date.now().toString(36)}`,
          appType,
          title,
          cappPath: opts?.cappPath,
          cappSource: opts?.cappSource,
          browserUrl: opts?.browserUrl,
          filesInitialPath: opts?.filesInitialPath,
          filesPathNonce: opts?.filesInitialPath ? 1 : 0,
          x: appType === 'browser' ? 110 : Math.min(360, 278 + offset),
          y: appType === 'browser' ? 36 : Math.min(appType === 'yuzaud' ? 42 : 90, 40 + offset),
          w: opts?.w ?? defaultW,
          h: opts?.h ?? defaultH,
          z: nextZ,
          minimized: false,
          maximized: false,
        };
        return [...prev, newWin];
      });
    },
    [topZ],
  );

  const handleSaveBrowserDownload = useCallback(
    (dl: BrowserDownloadRecord): string => {
      const homeDir = currentUser.homeDir || '/home/citruser';
      const diskPath = buildDownloadDiskPath(dl.filename, homeDir);
      mdisk.ensureDir(`${homeDir}/Downloads`);
      mdisk.writeFile(diskPath, dl.content);
      apu.playDiskSeek();
      onRefreshDisk();
      return diskPath;
    },
    [apu, currentUser.homeDir, mdisk, onRefreshDisk],
  );

  const handleOpenDownloadsFolder = useCallback(() => {
    const downloadsPath = `${currentUser.homeDir || '/home/citruser'}/Downloads`;
    mdisk.ensureDir(downloadsPath);
    openOrFocusApp('files', 'M-Disk Files', { filesInitialPath: downloadsPath });
  }, [currentUser.homeDir, mdisk, openOrFocusApp]);

  const launchCappByPathOrId = useCallback(
    (pathOrId: string) => {
      const normalized = pathOrId.endsWith('.capp')
        ? pathOrId.startsWith('/')
          ? pathOrId
          : `/apps/${pathOrId}`
        : `/apps/${pathOrId}.capp`;
      const source = mdisk.readFile(normalized);
      if (source) {
        const parsed = parseCitriApp(source);
        openOrFocusApp('capp', parsed.title || normalized, {
          cappPath: normalized,
          cappSource: source,
          w: Math.max(360, parsed.width),
          h: Math.max(410, parsed.height),
        });
        return;
      }
      const catalog = POMELONIA_CATALOG.find((c) => c.id === pathOrId);
      if (catalog) {
        onInstallApp(catalog);
        const parsed = parseCitriApp(catalog.source);
        openOrFocusApp('capp', catalog.title, {
          cappPath: `/apps/${catalog.fileName}`,
          cappSource: catalog.source,
          w: Math.max(360, parsed.width),
          h: Math.max(410, parsed.height),
        });
      }
    },
    [mdisk, onInstallApp, openOrFocusApp],
  );

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (rect && rect.width > 0 && rect.height > 0) {
      const lx = e.clientX - rect.left;
      const ly = e.clientY - rect.top;
      setCursorPos({
        x: lx,
        y: ly,
        normX: Math.max(0, Math.min(1, lx / rect.width)),
        normY: Math.max(0, Math.min(1, ly / rect.height)),
        visible: true,
      });
    }
    setHoverKind(dragRef.current ? 'grab' : detectElementHoverKind(e.target));

    if (dragRef.current) {
      const dx = e.clientX - dragRef.current.startX;
      const dy = e.clientY - dragRef.current.startY;
      const winId = dragRef.current.id;
      const nx = Math.max(60, dragRef.current.origX + dx);
      const ny = Math.max(32, dragRef.current.origY + dy);
      setWindows((prev) =>
        prev.map((w) => (w.id === winId ? { ...w, x: nx, y: ny } : w)),
      );
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    setIsPointerPressed(true);
    setClickPulseId((id) => id + 1);
    setClickPulseAt(performance.now());
    setHoverKind(detectElementHoverKind(e.target));
  };

  const handlePointerUp = () => {
    setIsPointerPressed(false);
    dragRef.current = null;
  };

  const runSysBench = useCallback(() => {
    const tick = kernel.scheduleTick(2, 1);
    const ipc = kernel.ipcChecksum(cpu.cycles + 17, 42);
    const blit = kernel.blitCrc(320, 200, 0xe95420);
    return ((tick.result ^ ipc.result ^ blit.result) & 0x1fff) + 3400;
  }, [kernel, cpu.cycles]);

  const handleExecuteCsh = useCallback(
    async (cmd: string) => {
      const res = await executeCitrishCommand(cmd, {
        cwd: cshCwd,
        user: currentUser.username,
        homeDir: currentUser.homeDir,
        cpu,
        kernel,
        mdisk,
        apu,
        installedAppIds,
        onInstallApp: (id) => {
          const item = POMELONIA_CATALOG.find((c) => c.id === id);
          if (item) onInstallApp(item);
        },
        onLaunchApp: (target) => {
          if (target.startsWith('browser:')) {
            openOrFocusApp('browser', 'Mandarin Browser', {
              browserUrl: target.slice('browser:'.length),
            });
          } else if (target === 'browser') {
            openOrFocusApp('browser', 'Mandarin Browser');
          } else if (target === 'pomelonia') openOrFocusApp('pomelonia', 'Pomelonia App Store');
          else if (target === 'files') openOrFocusApp('files', 'M-Disk Files');
          else if (target === 'manduck') openOrFocusApp('manduck', 'Manduck Cloud');
          else if (target === 'studio') openOrFocusApp('studio', 'CitriApp Studio');
          else if (target === 'yuzaud') openOrFocusApp('yuzaud', 'YuzAUD Mixer');
          else launchCappByPathOrId(target);
        },
        onSaveSnapshot: async (fmt, name) => {
          const encoded = onGenerateEncoded(fmt);
          const vmSummary = {
            os: 'MosambiOS 2.4 LTS',
            cpu: 'Kisapu x86-KS',
            kernel: 'SClemel WASM',
            eip: `0x${(cpu.registers.EIP >>> 0).toString(16).toUpperCase().padStart(8, '0')}`,
            fileCount: mdisk.getStats().fileCount,
          };
          const resp = await safeFetchJson('/api/manduck/snapshots', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              name,
              format: encoded.format,
              checksum: encoded.checksum,
              byteSize: encoded.byteSize,
              vmSummary,
              payload: encoded.payload,
            }),
          });
          if (resp.ok) {
            return `Saved & exported "${name}" (${fmt.toUpperCase()}, CRC ${encoded.checksum}) to Manduck Cloud.`;
          }
          if (resp.isStaticFallback) {
            saveLocalManduckSnapshot({
              name,
              format: encoded.format,
              checksum: encoded.checksum,
              byteSize: encoded.byteSize,
              vmSummary,
              payload: encoded.payload,
            });
            return `Saved "${name}" (${fmt.toUpperCase()}, CRC ${encoded.checksum}) to Manduck Browser Vault.`;
          }
          return `Failed to push ${fmt} snapshot to Manduck Cloud`;
        },
        onRebootBios: onRebootBios,
        onRunAsm: () => {
          onRefreshCpu();
          onOpenHardwareInspector();
        },
      });
      setCshCwd(res.nextCwd);
      onRefreshDisk();
      return { output: res.output, clearScreen: res.clearScreen };
    },
    [
      cshCwd,
      currentUser.username,
      currentUser.homeDir,
      cpu,
      kernel,
      mdisk,
      apu,
      installedAppIds,
      onInstallApp,
      openOrFocusApp,
      launchCappByPathOrId,
      onGenerateEncoded,
      onRebootBios,
      onRefreshCpu,
      onOpenHardwareInspector,
      onRefreshDisk,
    ],
  );

  const handleCappFsRead = useCallback((p: string) => mdisk.readFile(p) ?? '', [mdisk]);
  const handleCappFsWrite = useCallback(
    (p: string, c: string) => {
      mdisk.writeFile(p, c);
      onRefreshDisk();
    },
    [mdisk, onRefreshDisk],
  );

  const dockApps: {
    id: string;
    appType: DesktopWindow['appType'];
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    action: () => void;
  }[] = [
    {
      id: 'dock-csh',
      appType: 'csh',
      label: 'Citrish Terminal (csh)',
      icon: Terminal,
      action: () => openOrFocusApp('csh', 'Citrish Terminal (csh)'),
    },
    {
      id: 'dock-browser',
      appType: 'browser',
      label: 'Mandarin Browser',
      icon: Globe,
      action: () => openOrFocusApp('browser', 'Mandarin Browser'),
    },
    {
      id: 'dock-files',
      appType: 'files',
      label: 'M-Disk Files',
      icon: FolderOpen,
      action: () => openOrFocusApp('files', 'M-Disk Files'),
    },
    {
      id: 'dock-pomelonia',
      appType: 'pomelonia',
      label: 'Pomelonia Software',
      icon: ShoppingBag,
      action: () => openOrFocusApp('pomelonia', 'Pomelonia App Store'),
    },
    {
      id: 'dock-studio',
      appType: 'studio',
      label: 'CitriApp Studio',
      icon: Code2,
      action: () => openOrFocusApp('studio', 'CitriApp Studio'),
    },
    {
      id: 'dock-manduck',
      appType: 'manduck',
      label: 'Manduck Cloud',
      icon: Cloud,
      action: () => openOrFocusApp('manduck', 'Manduck Cloud & Hexitra'),
    },
    {
      id: 'dock-yuzaud',
      appType: 'yuzaud',
      label: 'YuzAUD Audio Mixer',
      icon: Volume2,
      action: () => openOrFocusApp('yuzaud', 'YuzAUD (UzAud) Mixer', { w: 580, h: 460 }),
    },
    {
      id: 'dock-settings',
      appType: 'settings',
      label: 'Ubuntu Settings',
      icon: Settings,
      action: () => openOrFocusApp('settings', 'MosambiOS Settings'),
    },
  ];

  const desktopShortcuts = [
    {
      id: 'shortcut-calc',
      label: 'Tangerine Calc',
      icon: Calculator,
      action: () => launchCappByPathOrId('/apps/tangerine-calc.capp'),
    },
    {
      id: 'shortcut-paint',
      label: 'Citrus Paint 2D',
      icon: Palette,
      action: () => launchCappByPathOrId('/apps/citrus-paint.capp'),
    },
    {
      id: 'shortcut-bench',
      label: 'Kisapu Bench',
      icon: Cpu,
      action: () => launchCappByPathOrId('/apps/kisapu-bench.capp'),
    },
    {
      id: 'shortcut-yuzaud',
      label: 'YuzAUD Mixer',
      icon: Volume2,
      action: () => openOrFocusApp('yuzaud', 'YuzAUD (UzAud) Mixer', { w: 580, h: 460 }),
    },
    {
      id: 'shortcut-pomelonia',
      label: 'Pomelonia Store',
      icon: ShoppingBag,
      action: () => openOrFocusApp('pomelonia', 'Pomelonia App Store'),
    },
    {
      id: 'shortcut-browser',
      label: 'Mandarin Browser',
      icon: Globe,
      action: () => openOrFocusApp('browser', 'Mandarin Browser'),
    },
    {
      id: 'shortcut-manduck',
      label: 'Manduck Cloud',
      icon: Cloud,
      action: () => openOrFocusApp('manduck', 'Manduck Cloud & Hexitra'),
    },
    ...installedAppIds
      .map((id) => POMELONIA_CATALOG.find((c) => c.id === id))
      .filter((c): c is PomeloniaCatalogItem => Boolean(c))
      .map((item) => ({
        id: `shortcut-${item.id}`,
        label: item.title,
        icon:
          item.category === 'Games'
            ? Gamepad2
            : item.category === 'Productivity'
              ? FileText
              : item.category === 'Utilities'
                ? Clock
                : Activity,
        action: () => launchCappByPathOrId(`/apps/${item.fileName}`),
      })),
  ];

  const renderAnimated2DCursor = () => {
    if (!cursorPos.visible) return null;

    const scale = isPointerPressed
      ? 0.84
      : hoverKind === 'pointer'
        ? 1.15
        : hoverKind === 'grab'
          ? 1.1
          : 1;
    const tiltDeg = hoverKind === 'pointer' ? -8 : hoverKind === 'grab' ? 6 : 0;

    return (
      <div
        data-testid="mosambios-custom-cursor"
        data-cursor-state={isPointerPressed ? 'pressed' : hoverKind}
        data-cursor-theme={cursorTheme}
        className="pointer-events-none absolute z-[9999]"
        style={{
          left: cursorPos.x,
          top: cursorPos.y,
          transform: 'translate(-2px, -2px)',
        }}
        aria-hidden="true"
      >
        {/* Expanding 2D click ripple ring */}
        {clickPulseId > 0 && (
          <svg
            key={clickPulseId}
            width="36"
            height="36"
            viewBox="0 0 36 36"
            className="absolute -left-[16px] -top-[16px] mosambi-cursor-ripple"
          >
            <circle cx="18" cy="18" r="14" fill="none" stroke="#E95420" strokeWidth="2" />
          </svg>
        )}

        {/* Hover aura / animated 2D badge ring */}
        {(hoverKind === 'pointer' || hoverKind === 'grab') && (
          <svg
            width="34"
            height="34"
            viewBox="0 0 34 34"
            className="absolute -left-[14px] -top-[14px] mosambi-cursor-pulse"
          >
            <circle
              cx="17"
              cy="17"
              r="12"
              fill="rgba(233, 84, 32, 0.14)"
              stroke="#E95420"
              strokeWidth="1.5"
              strokeDasharray={hoverKind === 'grab' ? '4 3' : undefined}
            />
          </svg>
        )}

        {/* 2D Animated Pointer Geometry per Hover State & Theme */}
        <div
          style={{
            transform: `scale(${scale}) rotate(${tiltDeg}deg)`,
            transition: 'transform 140ms cubic-bezier(0.16, 1, 0.3, 1)',
            transformOrigin: '2px 2px',
          }}
        >
          {hoverKind === 'text' ? (
            <svg width="20" height="26" viewBox="0 0 20 26" className="-translate-x-2 -translate-y-3">
              <path
                d="M5 3H15M10 3V23M5 23H15"
                stroke="#18181B"
                strokeWidth="3.8"
                strokeLinecap="round"
              />
              <path
                d="M5 3H15M10 3V23M5 23H15"
                stroke="#E95420"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
            </svg>
          ) : hoverKind === 'grab' ? (
            <svg width="26" height="26" viewBox="0 0 24 24" className="-translate-x-2.5 -translate-y-2.5">
              <path
                d="M12 2L15 5H13V11H19V9L22 12L19 15V13H13V19H15L12 22L9 19H11V13H5V15L2 12L5 9V11H11V5H9L12 2Z"
                fill="#E95420"
                stroke="#141416"
                strokeWidth="1.4"
                strokeLinejoin="round"
              />
            </svg>
          ) : hoverKind === 'crosshair' || cursorTheme === 'precision-cross' ? (
            <svg width="26" height="26" viewBox="0 0 26 26" className="-translate-x-3 -translate-y-3">
              <circle cx="13" cy="13" r="8" fill="none" stroke="#E95420" strokeWidth="1.7" />
              <line x1="13" y1="2" x2="13" y2="24" stroke="#F8FAFC" strokeWidth="1.3" />
              <line x1="2" y1="13" x2="24" y2="13" stroke="#F8FAFC" strokeWidth="1.3" />
              <circle cx="13" cy="13" r="2" fill="#E95420" />
            </svg>
          ) : cursorTheme === 'clementine-pixel' ? (
            <svg
              width="22"
              height="22"
              viewBox="0 0 16 16"
              style={{ imageRendering: 'pixelated' }}
            >
              <path
                d="M1 1h2v10H1zM3 3h2v8H3zM5 5h2v6H5zM7 7h2v4H7zM9 9h2v2H9z"
                fill="#141416"
              />
              <path
                d="M2 2h1v8H2zM3 4h2v6H3zM5 6h2v4H5zM7 8h2v2H7z"
                fill={hoverKind === 'pointer' ? '#FF7A45' : '#E95420'}
              />
            </svg>
          ) : (
            <svg width="24" height="24" viewBox="0 0 24 24" className="drop-shadow-md">
              <path
                d="M4 3L20 12L12.5 14.5L9.5 21L4 3Z"
                fill={hoverKind === 'pointer' ? '#FF7A45' : '#E95420'}
                stroke="#F8FAFC"
                strokeWidth="1.6"
                strokeLinejoin="round"
              />
            </svg>
          )}
        </div>
      </div>
    );
  };

  return (
    <div
      ref={containerRef}
      data-testid="mosambios-desktop"
      data-fullscreen={isFullscreen ? 'true' : 'false'}
      onPointerMove={handlePointerMove}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      onPointerLeave={() => {
        setCursorPos((p) => ({ ...p, visible: false }));
        setHoverKind('default');
        setIsPointerPressed(false);
      }}
      className="relative w-full h-full overflow-hidden select-none bg-[#2C001E] mosambi-hide-cursor"
    >
      {/* Hardware-Accelerated WebGL Emulator Display Surface */}
      <WebGLEmulatorScreen
        mode="desktop"
        wallpaperId={wallpaperId}
        pointerNormX={cursorPos.normX}
        pointerNormY={cursorPos.normY}
        hoverIntensity={hoverKind === 'default' ? 0.15 : 0.9}
        clickPulseAt={clickPulseAt}
        className="absolute inset-0 w-full h-full pointer-events-none"
      />

      {/* Ubuntu GNOME Top Bar */}
      <header className="absolute top-0 inset-x-0 h-8 bg-[#161618]/90 backdrop-blur-md border-b border-white/10 px-3 flex items-center justify-between text-xs text-stone-100 z-[8500]">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setLauncherOpen((o) => !o)}
            className={`px-2 py-0.5 rounded font-medium transition-colors whitespace-nowrap shrink-0 ${
              launcherOpen ? 'bg-[#E95420] text-white' : 'hover:bg-white/10 text-stone-100'
            }`}
          >
            Activities
          </button>
          <span className="text-stone-400 hidden sm:inline whitespace-nowrap">
            MosambiOS 2.4 LTS
          </span>
        </div>

        <div className="font-medium tabular-nums text-stone-100 whitespace-nowrap">
          {dateLabel} · {clockText}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              apu.muted = !apu.muted;
              if (!apu.muted) apu.playBiosBeep();
              onApuChange();
            }}
            aria-label={apu.muted ? 'Unmute YuzAUD' : 'Mute YuzAUD'}
            className="px-2 py-0.5 rounded hover:bg-white/10 inline-flex items-center gap-1 text-stone-200 whitespace-nowrap shrink-0"
          >
            {apu.muted ? (
              <VolumeX className="w-3.5 h-3.5 text-stone-400" />
            ) : (
              <Volume2 className="w-3.5 h-3.5 text-[#E95420]" />
            )}
            <span className="hidden md:inline">YuzAUD</span>
          </button>

          <button
            type="button"
            onClick={() => openOrFocusApp('settings', 'MosambiOS Settings')}
            className="px-2 py-0.5 rounded hover:bg-white/10 text-stone-300 hidden sm:inline-flex items-center whitespace-nowrap shrink-0"
          >
            Cursor: {cursorTheme.replace('-', ' ')}
          </button>

          <button
            type="button"
            onClick={onToggleFullscreen}
            aria-label={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen MosambiOS'}
            className="px-2 py-0.5 rounded bg-white/10 hover:bg-[#E95420] text-stone-100 inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors"
          >
            {isFullscreen ? (
              <>
                <Minimize2 className="w-3.5 h-3.5" />
                <span>Exit Fullscreen</span>
              </>
            ) : (
              <>
                <Maximize2 className="w-3.5 h-3.5" />
                <span>Fullscreen</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => openOrFocusApp('settings', 'MosambiOS Settings')}
            aria-label={`Signed in as ${currentUser.displayName}`}
            className="px-2 py-0.5 rounded hover:bg-white/10 text-stone-200 inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <User className="w-3.5 h-3.5 text-[#E95420]" />
            <span>{currentUser.displayName}</span>
          </button>

          <button
            type="button"
            onClick={onSignOut}
            aria-label="Sign out of Citruser"
            title="Sign out"
            className="px-2 py-0.5 rounded hover:bg-white/10 text-stone-300 hover:text-white inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">Sign Out</span>
          </button>

          <button
            type="button"
            onClick={onRebootBios}
            aria-label="Reboot to Segmential Clementios BIOS"
            className="p-1 rounded hover:bg-white/10 text-stone-300 hover:text-white cursor-pointer"
          >
            <Power className="w-3.5 h-3.5" />
          </button>
        </div>
      </header>

      {/* Ubuntu Left Dock */}
      <aside
        aria-label="Ubuntu Dock"
        className="absolute top-8 bottom-0 left-0 w-14 bg-[#18181B]/82 backdrop-blur-md border-r border-white/10 py-2.5 flex flex-col items-center justify-between z-[8400]"
      >
        <div className="flex flex-col items-center gap-2">
          {dockApps.map((app) => {
            const IconComp = app.icon;
            const isRunning = windows.some((w) => w.appType === app.appType && !w.minimized);
            const hasWindow = windows.some((w) => w.appType === app.appType);
            return (
              <button
                key={app.id}
                type="button"
                onClick={app.action}
                aria-label={app.label}
                title={app.label}
                className={`relative w-10 h-10 rounded-xl flex items-center justify-center transition-all ${
                  isRunning
                    ? 'bg-white/15 text-white shadow-sm'
                    : 'text-stone-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                {hasWindow && (
                  <span
                    aria-hidden="true"
                    className={`absolute -left-2 w-1 rounded-r-full bg-[#E95420] ${
                      isRunning ? 'h-5' : 'h-2 opacity-65'
                    }`}
                  />
                )}
                <IconComp className="w-5 h-5" />
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => setLauncherOpen((o) => !o)}
          aria-label="Show Applications"
          className="w-10 h-10 rounded-xl flex items-center justify-center text-stone-300 hover:bg-white/10 hover:text-white transition-colors"
        >
          <LayoutGrid className="w-5 h-5" />
        </button>
      </aside>

      {/* Desktop Shortcuts Grid */}
      <div className="absolute top-11 left-16 z-10 p-3 grid grid-flow-col grid-rows-4 gap-2.5 w-fit max-h-[calc(100%-56px)]">
        {desktopShortcuts.map((sc) => {
          const IconComp = sc.icon;
          return (
            <button
              key={sc.id}
              type="button"
              onClick={sc.action}
              className="w-24 p-2 rounded-xl hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E95420] flex flex-col items-center gap-1.5 text-center transition-colors"
            >
              <div className="w-10 h-10 rounded-xl bg-[#242428]/85 border border-white/15 flex items-center justify-center text-[#F68E68] shadow">
                <IconComp className="w-5 h-5" />
              </div>
              <span className="text-[11px] font-medium text-stone-100 leading-tight drop-shadow">
                {sc.label}
              </span>
            </button>
          );
        })}
      </div>

      {/* Ubuntu GNOME / GTK4 Windows */}
      {windows.map((win) => {
        if (win.minimized) return null;
        const isMax = Boolean(win.maximized);
        return (
          <div
            key={win.id}
            onPointerDown={() => focusWindow(win.id)}
            style={
              isMax
                ? {
                    left: 60,
                    top: 36,
                    width: 'calc(100% - 64px)',
                    height: 'calc(100% - 40px)',
                    zIndex: win.z,
                  }
                : {
                    left: win.x,
                    top: win.y,
                    width: win.w,
                    height: win.h,
                    zIndex: win.z,
                    maxWidth: 'calc(100% - 72px)',
                    maxHeight: 'calc(100% - 48px)',
                  }
            }
            className="absolute flex flex-col rounded-xl border border-white/15 bg-[#242426]/95 backdrop-blur-md shadow-2xl overflow-hidden"
          >
            {/* GNOME Headerbar */}
            <div
              data-drag-handle="true"
              onPointerDown={(e) => {
                focusWindow(win.id);
                if (!win.maximized) {
                  dragRef.current = {
                    id: win.id,
                    startX: e.clientX,
                    startY: e.clientY,
                    origX: win.x,
                    origY: win.y,
                  };
                }
              }}
              className="px-3 py-2 bg-[#2C2C30] border-b border-white/10 flex items-center justify-between gap-2"
            >
              <span className="text-xs font-semibold text-stone-100 truncate">{win.title}</span>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setWindows((ws) =>
                      ws.map((w) => (w.id === win.id ? { ...w, minimized: true } : w)),
                    );
                  }}
                  aria-label={`Minimize ${win.title}`}
                  className="w-5 h-5 rounded-full bg-white/10 hover:bg-white/20 text-stone-200 flex items-center justify-center"
                >
                  <Minus className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setWindows((ws) =>
                      ws.map((w) => (w.id === win.id ? { ...w, maximized: !w.maximized } : w)),
                    );
                  }}
                  aria-label={isMax ? `Restore ${win.title}` : `Maximize ${win.title}`}
                  className="w-5 h-5 rounded-full bg-white/10 hover:bg-white/20 text-stone-200 flex items-center justify-center"
                >
                  {isMax ? <Copy className="w-2.5 h-2.5" /> : <Square className="w-2.5 h-2.5" />}
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setWindows((ws) => ws.filter((w) => w.id !== win.id));
                  }}
                  aria-label={`Close ${win.title}`}
                  className="w-5 h-5 rounded-full bg-white/10 hover:bg-[#E95420] text-stone-200 hover:text-white flex items-center justify-center transition-colors"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            </div>

            {/* Window Body */}
            <div className="flex-1 min-h-0 overflow-hidden">
              {win.appType === 'csh' && (
                <CitrishTerminal
                  cwd={cshCwd}
                  username={currentUser.username}
                  onExecute={handleExecuteCsh}
                />
              )}
              {win.appType === 'browser' && (
                <ChromiumBrowserApp
                  apu={apu}
                  mdisk={mdisk}
                  diskVersion={diskVersion}
                  initialUrl={win.browserUrl}
                  onRefreshDisk={onRefreshDisk}
                  onSaveDownload={handleSaveBrowserDownload}
                  onOpenDownloadsFolder={handleOpenDownloadsFolder}
                />
              )}
              {win.appType === 'pomelonia' && (
                <PomeloniaStore
                  installedIds={installedAppIds}
                  onInstall={onInstallApp}
                  onUninstall={onUninstallApp}
                  onLaunch={(item) => launchCappByPathOrId(`/apps/${item.fileName}`)}
                />
              )}
              {win.appType === 'files' && (
                <MDiskFilesApp
                  mdisk={mdisk}
                  diskVersion={diskVersion}
                  initialPath={win.filesInitialPath}
                  pathRequestNonce={win.filesPathNonce}
                  onRefreshDisk={onRefreshDisk}
                  onRunCappFile={(p, src) => {
                    const parsed = parseCitriApp(src);
                    openOrFocusApp('capp', parsed.title || p.split('/').pop() || 'CitriApp', {
                      cappPath: p,
                      cappSource: src,
                      w: Math.max(360, parsed.width),
                      h: Math.max(410, parsed.height),
                    });
                  }}
                  onLoadKasmFile={(_p, src) => {
                    cpu.assembleAndLoad(src);
                    cpu.run(1000);
                    onRefreshCpu();
                    onOpenHardwareInspector();
                  }}
                />
              )}
              {win.appType === 'studio' && (
                <CitriAppStudio
                  mdisk={mdisk}
                  onSaveToDisk={(p, src) => {
                    mdisk.writeFile(p, src);
                    onRefreshDisk();
                  }}
                  onSysBench={runSysBench}
                />
              )}
              {win.appType === 'manduck' && (
                <ManduckCloudApp
                  onGenerateEncoded={onGenerateEncoded}
                  onRestorePayload={onRestorePayload}
                  vmSummary={{
                    os: 'MosambiOS 2.4 LTS',
                    cpu: `Kisapu ${cpu.clockMhz}MHz`,
                    kernel: 'SClemel WASM',
                    eip: `0x${(cpu.registers.EIP >>> 0).toString(16).toUpperCase().padStart(8, '0')}`,
                    fileCount: mdisk.getStats().fileCount,
                  }}
                />
              )}
              {win.appType === 'settings' && (
                <SettingsApp
                  cursorTheme={cursorTheme}
                  wallpaperId={wallpaperId}
                  clockMhz={cpu.clockMhz}
                  currentUser={currentUser}
                  onChangeCursor={onChangeCursor}
                  onChangeWallpaper={onChangeWallpaper}
                  onChangeClock={onChangeClock}
                  onSignOut={onSignOut}
                />
              )}
              {win.appType === 'yuzaud' && (
                <YuzAudMixerApp apu={apu} apuVersion={apuVersion} onApuChange={onApuChange} />
              )}
              {win.appType === 'capp' && win.cappSource && (
                <CitriAppRunner
                  source={win.cappSource}
                  onSysBench={runSysBench}
                  onFsRead={handleCappFsRead}
                  onFsWrite={handleCappFsWrite}
                />
              )}
            </div>
          </div>
        );
      })}

      {/* Ubuntu GNOME Activities / App Launcher Popover */}
      {launcherOpen && (
        <div className="absolute top-10 left-16 z-[9000] w-68 bg-[#242426]/95 backdrop-blur-md border border-white/15 rounded-xl shadow-2xl p-2 space-y-1">
          <div className="px-2.5 py-1.5 text-[11px] font-semibold text-[#F68E68] border-b border-white/10">
            MosambiOS Applications
          </div>
          {dockApps.map((app) => {
            const Icon = app.icon;
            return (
              <button
                key={app.id}
                type="button"
                onClick={app.action}
                className="w-full px-2.5 py-2 rounded-lg hover:bg-white/10 text-left text-xs text-stone-100 flex items-center gap-2.5"
              >
                <Icon className="w-4 h-4 text-[#E95420]" />
                {app.label}
              </button>
            );
          })}
        </div>
      )}

      {/* Animated 2D Custom Desktop Cursor Overlay */}
      {renderAnimated2DCursor()}
    </div>
  );
};
