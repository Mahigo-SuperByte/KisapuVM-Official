// Calamansish / Citrish (csh) — Interactive Shell for MosambiOS

import type { KisapuCpu } from './kisapuCpu';
import type { MDiskDevice } from './mdiskFs';
import type { SClemelKernel } from './sclemelWasm';
import type { YuzAudApu } from './yuzAudApu';
import { POMELONIA_CATALOG } from './citriLang';

export interface CitrishContext {
  cwd: string;
  user?: string;
  homeDir?: string;
  cpu: KisapuCpu;
  kernel: SClemelKernel;
  mdisk: MDiskDevice;
  apu?: YuzAudApu;
  installedAppIds: string[];
  onInstallApp?: (appId: string) => void;
  onLaunchApp?: (appKey: string) => void;
  onSaveSnapshot?: (format: 'hexitra' | 'citral', name: string) => Promise<string>;
  onRebootBios?: () => void;
  onRunAsm?: () => void;
}

export interface CitrishResult {
  output: string;
  nextCwd: string;
  clearScreen?: boolean;
}

function splitShellArgs(line: string): string[] {
  const args: string[] = [];
  let cur = '';
  let inQuotes = false;
  let quoteChar = '"';
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (!inQuotes && (ch === '"' || ch === "'")) {
      inQuotes = true;
      quoteChar = ch;
    } else if (inQuotes && ch === quoteChar) {
      inQuotes = false;
    } else if (!inQuotes && /\s/.test(ch)) {
      if (cur.length > 0) {
        args.push(cur);
        cur = '';
      }
    } else {
      cur += ch;
    }
  }
  if (cur.length > 0) args.push(cur);
  return args;
}

export async function executeCitrishCommand(
  rawLine: string,
  ctx: CitrishContext,
): Promise<CitrishResult> {
  const trimmed = rawLine.trim();
  if (!trimmed) return { output: '', nextCwd: ctx.cwd };

  // Check simple output redirection '>'
  let redirectPath: string | null = null;
  let cmdSegment = trimmed;
  const gtIdx = trimmed.indexOf('>');
  if (gtIdx > 0) {
    cmdSegment = trimmed.slice(0, gtIdx).trim();
    redirectPath = trimmed.slice(gtIdx + 1).trim();
  }

  const tokens = splitShellArgs(cmdSegment);
  const cmd = tokens[0]?.toLowerCase() ?? '';
  const args = tokens.slice(1);
  let nextCwd = ctx.cwd;
  let out = '';

  const activeUser = ctx.user || 'citruser';
  const activeHome = ctx.homeDir || '/home/citruser';

  const envVars: Record<string, string> = {
    $USER: activeUser,
    $HOME: activeHome,
    $OS: 'MosambiOS 2.4 (Kinnow)',
    $KERNEL: 'SClemel 3.8-wasm',
    $CPU: 'Kisapu x86-KS',
    $SHELL: '/bin/csh',
    $PWD: ctx.cwd,
  };

  const expandVars = (s: string) =>
    s.replace(/\$[A-Z_]+/g, (m) => envVars[m] ?? m);

  switch (cmd) {
    case 'help':
      out = [
        'Calamansish / Citrish (csh) v2.4 — MosambiOS Command Interpreter',
        '  User & Files:    whoami, id, ls, cd, pwd, cat, touch, mkdir, rm, echo ... > file, df',
        '  Hardware/WASM:   lscpu, free, ps, dmesg, uname, wasm <alloc|tick|ipc>, asm <file.kasm>',
        '  Audio (YuzAUD):  yuzaud <status|beep|chime|play <hz>>',
        '  Web & Apps:      mandarin [url], browser [url], cef [url], pomelonia <list|install|run> [id], run <app>',
        '  Cloud & Hex:     hexitra save <name>, citral save <name>, bios, clear',
      ].join('\n');
      break;

    case 'whoami':
      out = activeUser;
      break;

    case 'id':
      out = `uid=1000(${activeUser}) gid=1000(${activeUser}) groups=1000(${activeUser}),27(sudo),29(audio),44(video)`;
      break;

    case 'mandarin':
    case 'browser':
    case 'chromium':
    case 'cef': {
      const targetUrl = args[0] ?? 'portal://home';
      ctx.onLaunchApp?.(`browser:${targetUrl}`);
      out = `Launching Mandarin Browser (Chromium Embedded Framework CEF) -> ${targetUrl}`;
      break;
    }

    case 'clear':
      return { output: '', nextCwd, clearScreen: true };

    case 'pwd':
      out = ctx.cwd;
      break;

    case 'cd': {
      const target = args[0] ?? activeHome;
      const resolved = ctx.mdisk.normalizePath(target, ctx.cwd);
      const st = ctx.mdisk.stat(resolved);
      if (!st || st.type !== 'dir') {
        out = `csh: cd: ${target}: No such directory on M-Disk`;
      } else {
        nextCwd = resolved;
      }
      break;
    }

    case 'ls': {
      const target = args[0] ? ctx.mdisk.normalizePath(args[0], ctx.cwd) : ctx.cwd;
      const st = ctx.mdisk.stat(target);
      if (!st) {
        out = `csh: ls: cannot access '${args[0] ?? target}': No such file or directory`;
        break;
      }
      if (st.type === 'file') {
        out = `${st.permissions}  ${String(st.size).padStart(6)}  S${st.sectorStart}  ${st.name}`;
        break;
      }
      const entries = ctx.mdisk.listDir(target);
      if (entries.length === 0) {
        out = '(empty directory)';
      } else {
        out = entries
          .map(
            (e) =>
              `${e.permissions}  ${String(e.size).padStart(6)}  S${String(e.sectorStart).padStart(3)}  ${
                e.type === 'dir' ? e.name + '/' : e.name
              }`,
          )
          .join('\n');
      }
      break;
    }

    case 'cat': {
      if (!args[0]) {
        out = 'Usage: cat <file>';
        break;
      }
      const p = ctx.mdisk.normalizePath(args[0], ctx.cwd);
      const data = ctx.mdisk.readFile(p);
      out = data === null ? `csh: cat: ${args[0]}: No such file` : data;
      break;
    }

    case 'touch': {
      if (!args[0]) {
        out = 'Usage: touch <file>';
        break;
      }
      const p = ctx.mdisk.normalizePath(args[0], ctx.cwd);
      if (!ctx.mdisk.stat(p)) {
        ctx.mdisk.writeFile(p, '');
      }
      out = `Updated ${p} on M-Disk`;
      break;
    }

    case 'mkdir': {
      if (!args[0]) {
        out = 'Usage: mkdir <dir>';
        break;
      }
      const p = ctx.mdisk.normalizePath(args[0], ctx.cwd);
      ctx.mdisk.ensureDir(p);
      out = `Created directory ${p}`;
      break;
    }

    case 'rm': {
      if (!args[0]) {
        out = 'Usage: rm <path>';
        break;
      }
      const p = ctx.mdisk.normalizePath(args[0], ctx.cwd);
      const ok = ctx.mdisk.remove(p);
      out = ok ? `Removed ${p}` : `csh: rm: cannot remove '${args[0]}'`;
      break;
    }

    case 'echo': {
      out = args.map(expandVars).join(' ');
      break;
    }

    case 'uname':
      out =
        args[0] === '-a'
          ? 'SClemel mosambi-kisapu-workstation 3.8.0-wasm #1 SMP Kisapu x86-KS GNU/MosambiOS'
          : 'SClemel';
      break;

    case 'lscpu':
      out = [
        'Architecture:          Kisapu (Kinnow Satsuma x86-KS)',
        'Byte Order:            Little Endian',
        `CPU Clock (Target):    ${ctx.cpu.clockMhz} MHz`,
        '2D Hardware Engine:    Kisapu GPU2D Blitter (320x200x32 VRAM)',
        `Cycles Executed:       ${ctx.cpu.cycles}`,
        `Current EIP:           0x${(ctx.cpu.registers.EIP >>> 0).toString(16).toUpperCase().padStart(8, '0')}`,
      ].join('\n');
      break;

    case 'free': {
      const freePages = ctx.kernel.getFreePages();
      out = [
        '               total        used        free      shared',
        `RAM (KB):      65536        4096       61440         512`,
        `WASM Pages:       16     ${String(16 - freePages).padStart(7)}     ${String(freePages).padStart(7)}           0`,
        `VRAM (KB):       256         256           0           0`,
      ].join('\n');
      break;
    }

    case 'df': {
      const stats = ctx.mdisk.getStats();
      out = [
        'Filesystem           Size    Used   Avail  Use%  Mounted on',
        `${stats.deviceName.padEnd(18)}  ${stats.capacityMb}M   ${Math.max(1, Math.round(stats.usedSectors / 2048))}M     63M    2%  /`,
        'sclemel-wasm         64K     16K     48K   25%  /sys/wasm',
      ].join('\n');
      break;
    }

    case 'ps':
      out = [
        '  PID  STATE      PRIO  PAGES  TICKS  CMD',
        ...ctx.kernel.processes.map(
          (p) =>
            `${String(p.pid).padStart(5)}  ${p.state.padEnd(9)}  ${String(p.priority).padStart(4)}  ${String(p.wasmPages).padStart(5)}  ${String(p.cpuTicks).padStart(5)}  ${p.name}`,
        ),
      ].join('\n');
      break;

    case 'dmesg':
      out = ctx.kernel.dmesg.join('\n') || '[SClemel WASM ring buffer empty]';
      break;

    case 'wasm': {
      const sub = args[0]?.toLowerCase() ?? 'tick';
      if (sub === 'alloc') {
        const res = ctx.kernel.allocPages(1);
        out = `SClemel WASM alloc_page(1) -> ${res.hexResult} (free pages: ${ctx.kernel.getFreePages()})`;
      } else if (sub === 'ipc') {
        const res = ctx.kernel.ipcChecksum(0x1024, 0x0042);
        out = `SClemel WASM ipc_checksum(0x1024, 0x0042) -> ${res.hexResult}`;
      } else {
        const res = ctx.kernel.scheduleTick(1, 2);
        out = `SClemel WASM schedule_tick(1, 2) -> ${res.hexResult}`;
      }
      break;
    }

    case 'asm': {
      const file = args[0] ?? `${activeHome}/hello.kasm`;
      const resolved = ctx.mdisk.normalizePath(file, ctx.cwd);
      const code = ctx.mdisk.readFile(resolved);
      if (!code) {
        out = `csh: asm: ${file}: file not found`;
        break;
      }
      const res = ctx.cpu.assembleAndLoad(code);
      if (!res.ok) {
        out = `Assembly error: ${res.error}`;
      } else {
        const steps = ctx.cpu.run(1000);
        ctx.onRunAsm?.();
        out = `Assembled ${res.bytesWritten} bytes from ${resolved} and executed ${steps} instructions on Kisapu CPU.`;
      }
      break;
    }

    case 'pomelonia': {
      const sub = args[0]?.toLowerCase() ?? 'list';
      if (sub === 'list') {
        out = POMELONIA_CATALOG.map(
          (item) =>
            `${item.id.padEnd(18)} ${item.category.padEnd(13)} ${
              ctx.installedAppIds.includes(item.id) ? '[installed]' : '[available]'
            }  ${item.title}`,
        ).join('\n');
      } else if (sub === 'install') {
        const id = args[1];
        const found = POMELONIA_CATALOG.find((c) => c.id === id);
        if (!found) {
          out = `Pomelonia: package '${id ?? ''}' not found. Run 'pomelonia list'.`;
        } else {
          ctx.mdisk.writeFile(`/apps/${found.fileName}`, found.source);
          ctx.onInstallApp?.(found.id);
          out = `Installed ${found.title} (${found.fileName}) to /apps/${found.fileName}`;
        }
      } else {
        out = 'Usage: pomelonia <list|install> [package-id]';
      }
      break;
    }

    case 'run': {
      const target = args[0];
      if (!target) {
        out = 'Usage: run <app-id or /apps/name.capp>';
        break;
      }
      ctx.onLaunchApp?.(target);
      out = `Launching '${target}' via MosambiOS CitriLang runtime...`;
      break;
    }

    case 'hexitra':
    case 'citral': {
      if (args[0] === 'save') {
        const name = args[1] ?? `${cmd}-snap-${Date.now().toString().slice(-4)}`;
        if (ctx.onSaveSnapshot) {
          out = await ctx.onSaveSnapshot(cmd, name);
        } else {
          out = `Snapshot handler unavailable`;
        }
      } else {
        out = `Usage: ${cmd} save <snapshot-name>`;
      }
      break;
    }

    case 'bios':
      ctx.onRebootBios?.();
      out = 'Rebooting into Segmential Clementios BIOS Setup...';
      break;

    case 'yuzaud': {
      const sub = args[0]?.toLowerCase() ?? 'status';
      if (!ctx.apu) {
        out = 'YuzAUD (UzAud) APU: offline';
        break;
      }
      if (sub === 'beep') {
        ctx.apu.playBiosBeep();
        out = 'YuzAUD (UzAud): emitted BIOS POST square beep (880 Hz)';
      } else if (sub === 'chime') {
        ctx.apu.playMosambiChime();
        out = 'YuzAUD (UzAud): played MosambiOS Yuzu startup chime';
      } else if (sub === 'play') {
        const hz = Number(args[1]) || 440;
        ctx.apu.playTone(2, hz, 220, `csh yuzaud play ${hz} Hz`);
        out = `YuzAUD (UzAud): synthesized ${hz} Hz on CH2 Yuzu Synth`;
      } else {
        out = [
          `YuzAUD (UzAud) APU · ${ctx.apu.sampleRate} Hz · ${ctx.apu.muted ? 'MUTED' : 'ACTIVE'} · Notes: ${ctx.apu.notesPlayed}`,
          ...ctx.apu.channels.map(
            (c) => `  CH${c.id} ${c.name.padEnd(20)} ${c.waveform.padEnd(9)} ${Math.round(c.freqHz)} Hz  gain=${c.gain.toFixed(2)}`,
          ),
        ].join('\n');
      }
      break;
    }

    default:
      out = `csh: ${cmd}: command not found. Type 'help' for available commands.`;
      break;
  }

  if (redirectPath) {
    const resolved = ctx.mdisk.normalizePath(redirectPath, ctx.cwd);
    ctx.mdisk.writeFile(resolved, out + '\n');
    return { output: '', nextCwd };
  }

  return { output: out, nextCwd };
}
