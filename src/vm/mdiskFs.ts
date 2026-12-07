// M-Disk Virtual Storage Device & Hierarchical VFS for MosambiOS

export interface MDiskNode {
  path: string;
  name: string;
  type: 'file' | 'dir';
  content: string;
  size: number;
  sectorStart: number;
  permissions: string;
  modifiedAt: string;
}

export interface MDiskStats {
  deviceName: string;
  capacityMb: number;
  sectorSize: number;
  totalSectors: number;
  usedSectors: number;
  fileCount: number;
  dirCount: number;
}

export const BUILTIN_CAPP_CALC = `APP "Tangerine Calc"
ICON "calculator"
CATEGORY "Utilities"
SIZE 360 440

STATE {
  display = "0"
  acc = 0
  pending = ""
  fresh = 1
}

FN digit(d) {
  IF fresh == 1 THEN SET display = d ELSE IF display == "0" THEN SET display = d ELSE SET display = display + d
  SET fresh = 0
}

FN dot() {
  IF fresh == 1 THEN SET display = "0." ELSE IF CONTAINS(display, ".") == 0 THEN SET display = display + "."
  SET fresh = 0
}

FN backspace() {
  IF fresh == 0 THEN SET display = POP(display)
}

FN toggle_sign() {
  IF display != "Error" THEN SET display = STR(0 - NUM(display))
}

FN clear_all() {
  SET display = "0"
  SET acc = 0
  SET pending = ""
  SET fresh = 1
}

FN apply_pending() {
  IF pending == "+" THEN SET display = STR(acc + NUM(display))
  IF pending == "-" THEN SET display = STR(acc - NUM(display))
  IF pending == "*" THEN SET display = STR(acc * NUM(display))
  IF pending == "/" THEN IF NUM(display) == 0 THEN SET display = "Error" ELSE SET display = STR(acc / NUM(display))
}

FN set_op(op) {
  IF fresh == 0 THEN CALL apply_pending()
  SET acc = NUM(display)
  SET pending = op
  SET fresh = 1
}

FN equals() {
  CALL apply_pending()
  SET pending = ""
  SET fresh = 1
}

UI {
  DISPLAY state.display
  ROW {
    BUTTON "C" -> clear_all()
    BUTTON "←" -> backspace()
    BUTTON "+/-" -> toggle_sign()
    BUTTON "/" -> set_op("/")
  }
  ROW {
    BUTTON "7" -> digit("7")
    BUTTON "8" -> digit("8")
    BUTTON "9" -> digit("9")
    BUTTON "*" -> set_op("*")
  }
  ROW {
    BUTTON "4" -> digit("4")
    BUTTON "5" -> digit("5")
    BUTTON "6" -> digit("6")
    BUTTON "-" -> set_op("-")
  }
  ROW {
    BUTTON "1" -> digit("1")
    BUTTON "2" -> digit("2")
    BUTTON "3" -> digit("3")
    BUTTON "+" -> set_op("+")
  }
  ROW {
    BUTTON "0" -> digit("0")
    BUTTON "." -> dot()
    BUTTON "=" -> equals()
  }
}
`;

export const BUILTIN_CAPP_PAINT = `APP "Citrus Paint 2D"
ICON "palette"
CATEGORY "Graphics"
SIZE 480 430

STATE {
  brushColor = "#F59E0B"
  brushSize = 18
  strokes = 0
}

FN init_canvas() {
  CLEAR "#0F172A"
  DRAW_RECT 20 20 110 70 "#EA580C"
  DRAW_CIRCLE 240 115 46 "#F59E0B"
  DRAW_TEXT 24 196 "Kisapu 2D GPU Accelerated Surface" "#E2E8F0"
}

FN set_color(c) {
  SET brushColor = c
}

FN stamp(x, y) {
  DRAW_CIRCLE x y brushSize brushColor
  SET strokes = strokes + 1
}

FN clear_canvas() {
  CLEAR "#0F172A"
  SET strokes = 0
}

UI {
  TEXT "Click or drag on the 2D GPU canvas to blit citrus shapes"
  ROW {
    BUTTON "Amber" -> set_color("#F59E0B")
    BUTTON "Satsuma" -> set_color("#EA580C")
    BUTTON "Mosambi" -> set_color("#10B981")
    BUTTON "Sky" -> set_color("#38BDF8")
    BUTTON "Clear" -> clear_canvas()
  }
  CANVAS 440 230 ON_CLICK stamp
  TEXT "GPU Blits Rendered: " + state.strokes
}
`;

export const BUILTIN_CAPP_BENCH = `APP "Kisapu Benchmark"
ICON "cpu"
CATEGORY "System"
SIZE 420 380

STATE {
  score = 0
  status = "Ready to benchmark Kisapu x86-KS + SClemel WASM"
}

FN run_bench() {
  SET score = SYS_BENCH()
  SET status = "Completed Kisapu ALU + SClemel WASM IPC pass"
  CLEAR "#0B1120"
  DRAW_RECT 18 28 320 28 "#1E293B"
  DRAW_RECT 18 28 260 28 "#F59E0B"
  DRAW_TEXT 22 46 "ALU + WASM Throughput Index" "#0B1120"
  DRAW_TEXT 18 96 status "#94A3B8"
}

UI {
  TEXT state.status
  DISPLAY state.score
  CANVAS 380 130 ON_CLICK run_bench
  ROW {
    BUTTON "Run Kisapu Benchmark" -> run_bench()
  }
}
`;

export class MDiskDevice {
  private nodes: Map<string, MDiskNode> = new Map();
  private nextSector = 64;

  constructor() {
    this.formatAndSeed();
  }

  public formatAndSeed(): void {
    this.nodes.clear();
    this.nextSector = 64;

    const dirs = [
      '/',
      '/boot',
      '/etc',
      '/bin',
      '/apps',
      '/home',
      '/home/citruser',
      '/home/citruser/Downloads',
      '/home/citrus',
      '/snapshots',
    ];
    for (const d of dirs) {
      this.ensureDir(d);
    }

    this.writeFile(
      '/boot/segmential-clementios.rom',
      'SEGMENTIAL_CLEMENTIOS_BIOS_REV_2.40\nFONT=GNU_UNIFONT_16x16\nCPU_TARGET=KISAPU_X86_KS\nBOOT_ORDER=MDISK0,WASM_RAM,MANDUCK_NET',
    );
    this.writeFile(
      '/boot/sclemel.wasm',
      '[WASM BINARY MODULE: SClemel 3.8-wasm | Exports: alloc_page, free_pages, schedule_tick, ipc_checksum, blit_crc]',
    );
    this.writeFile(
      '/etc/mosambi-release',
      'NAME="MosambiOS Linux"\nVERSION="2.4 (Kinnow)"\nID=mosambi\nKERNEL="SClemel 3.8-wasm"\nCPU="Kisapu (Kinnow Satsuma x86-KS)"\nSHELL="/bin/csh (Citrish)"\nMAIN_USER="Citruser (citruser)"\n',
    );
    this.writeFile(
      '/etc/fstab',
      '/dev/mdisk0p1   /           mdiskfs   defaults,noatime   0 1\nsclemel-wasm    /sys/wasm   wasmfs    rw,nosuid          0 0\nmanduck-cloud   /mnt/manduck tottorial user,noauto      0 0\n',
    );
    this.writeFile(
      '/etc/hostname',
      'mosambi-kisapu-workstation\n',
    );
    this.writeFile(
      '/bin/csh',
      '#!/usr/bin/sclemel-elf\n# Calamansish / Citrish (csh) v2.4 interactive shell binary\n',
    );
    this.writeFile('/apps/tangerine-calc.capp', BUILTIN_CAPP_CALC);
    this.writeFile('/apps/citrus-paint.capp', BUILTIN_CAPP_PAINT);
    this.writeFile('/apps/kisapu-bench.capp', BUILTIN_CAPP_BENCH);
    const welcomeText =
      'Welcome Citruser to MosambiOS 2.4 running on the Kisapu x86-KS CPU and SClemel WebAssembly Kernel!\n\nTry opening Citrish (csh), browsing Pomelonia App Store, editing .capp apps in CitriApp Studio,\nor saving Hexitra/Citral VM snapshots directly to Manduck (Tottorial) Cloud.\n';
    const helloKasm =
      '; Hello Kisapu 2D Framebuffer\n  CLS2D 0x0F172A\n  MOV EAX, 40\n  MOV EBX, 40\n  MOV ECX, 240\n  MOV EDX, 120\n  MOV ESI, 0xF59E0B\n  RECT2D\n  HLT\n';
    this.writeFile('/home/citruser/welcome.txt', welcomeText);
    this.writeFile('/home/citruser/hello.kasm', helloKasm);
    this.writeFile('/home/citrus/welcome.txt', welcomeText);
    this.writeFile('/home/citrus/hello.kasm', helloKasm);
  }

  public normalizePath(p: string, cwd = '/'): string {
    if (!p) return cwd;
    const raw = p.startsWith('/') ? p : `${cwd === '/' ? '' : cwd}/${p}`;
    const parts = raw.split('/').filter(Boolean);
    const stack: string[] = [];
    for (const part of parts) {
      if (part === '.') continue;
      if (part === '..') {
        stack.pop();
      } else {
        stack.push(part);
      }
    }
    return '/' + stack.join('/');
  }

  public ensureDir(dirPath: string): MDiskNode {
    const norm = this.normalizePath(dirPath);
    if (this.nodes.has(norm)) {
      return this.nodes.get(norm)!;
    }
    const parent = norm === '/' ? '/' : norm.slice(0, norm.lastIndexOf('/')) || '/';
    if (norm !== '/' && !this.nodes.has(parent)) {
      this.ensureDir(parent);
    }
    const name = norm === '/' ? '/' : norm.slice(norm.lastIndexOf('/') + 1);
    const node: MDiskNode = {
      path: norm,
      name,
      type: 'dir',
      content: '',
      size: 0,
      sectorStart: this.nextSector++,
      permissions: 'drwxr-xr-x',
      modifiedAt: new Date().toISOString(),
    };
    this.nodes.set(norm, node);
    return node;
  }

  public writeFile(filePath: string, content: string): MDiskNode {
    const norm = this.normalizePath(filePath);
    const parent = norm.slice(0, norm.lastIndexOf('/')) || '/';
    this.ensureDir(parent);
    const existing = this.nodes.get(norm);
    const name = norm.slice(norm.lastIndexOf('/') + 1);
    const sectorStart = existing ? existing.sectorStart : this.nextSector;
    if (!existing) {
      this.nextSector += Math.max(1, Math.ceil(content.length / 512));
    }
    const node: MDiskNode = {
      path: norm,
      name,
      type: 'file',
      content,
      size: content.length,
      sectorStart,
      permissions: norm.startsWith('/bin/') ? '-rwxr-xr-x' : '-rw-r--r--',
      modifiedAt: new Date().toISOString(),
    };
    this.nodes.set(norm, node);
    return node;
  }

  public readFile(filePath: string): string | null {
    const norm = this.normalizePath(filePath);
    const node = this.nodes.get(norm);
    if (!node || node.type !== 'file') return null;
    return node.content;
  }

  public stat(pathStr: string): MDiskNode | null {
    return this.nodes.get(this.normalizePath(pathStr)) ?? null;
  }

  public listDir(dirPath: string): MDiskNode[] {
    const norm = this.normalizePath(dirPath);
    const prefix = norm === '/' ? '/' : norm + '/';
    const items: MDiskNode[] = [];
    for (const node of this.nodes.values()) {
      if (node.path === norm) continue;
      if (!node.path.startsWith(prefix)) continue;
      const rest = node.path.slice(prefix.length);
      if (!rest.includes('/')) {
        items.push(node);
      }
    }
    return items.sort((a, b) => {
      if (a.type !== b.type) return a.type === 'dir' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  }

  public remove(targetPath: string): boolean {
    const norm = this.normalizePath(targetPath);
    if (norm === '/') return false;
    const node = this.nodes.get(norm);
    if (!node) return false;
    if (node.type === 'dir') {
      const prefix = norm + '/';
      for (const k of Array.from(this.nodes.keys())) {
        if (k === norm || k.startsWith(prefix)) {
          this.nodes.delete(k);
        }
      }
      return true;
    }
    return this.nodes.delete(norm);
  }

  public getAllNodes(): MDiskNode[] {
    return Array.from(this.nodes.values()).sort((a, b) => a.path.localeCompare(b.path));
  }

  public getStats(): MDiskStats {
    let fileCount = 0;
    let dirCount = 0;
    let usedBytes = 0;
    for (const n of this.nodes.values()) {
      if (n.type === 'file') {
        fileCount++;
        usedBytes += n.size;
      } else {
        dirCount++;
      }
    }
    return {
      deviceName: '/dev/mdisk0 (M-Disk NVMe-Virtual)',
      capacityMb: 64,
      sectorSize: 512,
      totalSectors: 131072,
      usedSectors: Math.max(128, Math.ceil(usedBytes / 512) + 64),
      fileCount,
      dirCount,
    };
  }

  public readSectorHex(sectorIndex: number): { offsetHex: string; hex: string; ascii: string }[] {
    const bytes = new Uint8Array(512);
    // Sector 0 = M-Disk Master Boot Record signature
    if (sectorIndex === 0) {
      const hdr = 'MDISK-GPT-CLEMENTIOS-KISAPU-SCLEMEL';
      for (let i = 0; i < hdr.length; i++) bytes[i] = hdr.charCodeAt(i);
      bytes[510] = 0x55;
      bytes[511] = 0xaa;
    } else {
      // Find a file mapped near this sector
      const match = Array.from(this.nodes.values()).find(
        (n) => n.type === 'file' && sectorIndex >= n.sectorStart && sectorIndex < n.sectorStart + Math.max(1, Math.ceil(n.size / 512)),
      );
      if (match) {
        const offset = (sectorIndex - match.sectorStart) * 512;
        for (let i = 0; i < 512 && offset + i < match.content.length; i++) {
          bytes[i] = match.content.charCodeAt(offset + i) & 0xff;
        }
      }
    }

    const rows: { offsetHex: string; hex: string; ascii: string }[] = [];
    for (let row = 0; row < 16; row++) {
      const base = row * 16;
      const slice = bytes.slice(base, base + 16);
      rows.push({
        offsetHex: (sectorIndex * 512 + base).toString(16).toUpperCase().padStart(6, '0'),
        hex: Array.from(slice)
          .map((b) => b.toString(16).toUpperCase().padStart(2, '0'))
          .join(' '),
        ascii: Array.from(slice)
          .map((b) => (b >= 32 && b <= 126 ? String.fromCharCode(b) : '.'))
          .join(''),
      });
    }
    return rows;
  }

  public exportNodes(): MDiskNode[] {
    return this.getAllNodes().map((n) => ({ ...n }));
  }

  public importNodes(nodes: MDiskNode[]): void {
    this.nodes.clear();
    let maxSector = 64;
    for (const n of nodes) {
      this.nodes.set(n.path, { ...n });
      if (n.sectorStart >= maxSector) maxSector = n.sectorStart + 1;
    }
    this.nextSector = maxSector;
  }
}
