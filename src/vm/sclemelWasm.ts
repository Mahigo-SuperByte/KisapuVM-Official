// SClemel Kernel — Powered by a genuine compiled WebAssembly binary module.
// Instantiates a live WebAssembly.Instance for kernel page allocation,
// scheduler quantum ticks, IPC checksums, and 2D GPU blit verification.

export interface SclemelProcess {
  pid: number;
  name: string;
  state: 'RUNNING' | 'SLEEPING' | 'READY';
  priority: number;
  wasmPages: number;
  cpuTicks: number;
}

export interface SclemelWasmExports {
  memory: WebAssembly.Memory;
  alloc_page: (pages: number) => number;
  free_pages: () => number;
  schedule_tick: (pid: number, prio: number) => number;
  ipc_checksum: (a: number, b: number) => number;
  blit_crc: (w: number, h: number, color: number) => number;
}

function uleb128(n: number): number[] {
  const out: number[] = [];
  let v = n >>> 0;
  do {
    let b = v & 0x7f;
    v >>>= 7;
    if (v !== 0) b |= 0x80;
    out.push(b);
  } while (v !== 0);
  return out;
}

function wasmStr(s: string): number[] {
  const bytes = Array.from(new TextEncoder().encode(s));
  return [...uleb128(bytes.length), ...bytes];
}

function wasmSection(id: number, payload: number[]): number[] {
  return [id, ...uleb128(payload.length), ...payload];
}

function wasmFuncBody(locals: number[], instrs: number[]): number[] {
  const body = [...locals, ...instrs, 0x0b];
  return [...uleb128(body.length), ...body];
}

function buildSclemelWasmBytes(): Uint8Array {
  const typeSec = wasmSection(0x01, [
    0x04,
    0x60, 0x01, 0x7f, 0x01, 0x7f, // type 0: (i32) -> i32
    0x60, 0x00, 0x01, 0x7f, // type 1: () -> i32
    0x60, 0x02, 0x7f, 0x7f, 0x01, 0x7f, // type 2: (i32, i32) -> i32
    0x60, 0x03, 0x7f, 0x7f, 0x7f, 0x01, 0x7f, // type 3: (i32, i32, i32) -> i32
  ]);

  const funcSec = wasmSection(0x03, [0x05, 0x00, 0x01, 0x02, 0x02, 0x03]);
  const memSec = wasmSection(0x05, [0x01, 0x01, 0x01, 0x10]); // min 1, max 16 pages
  const globalSec = wasmSection(0x06, [
    0x02,
    0x7f, 0x01, 0x41, 0x01, 0x0b, // global 0: mut i32 = 1 (next_page)
    0x7f, 0x01, 0x41, 0x00, 0x0b, // global 1: mut i32 = 0 (tick_count)
  ]);

  const exportSec = wasmSection(0x07, [
    0x06,
    ...wasmStr('memory'), 0x02, 0x00,
    ...wasmStr('alloc_page'), 0x00, 0x00,
    ...wasmStr('free_pages'), 0x00, 0x01,
    ...wasmStr('schedule_tick'), 0x00, 0x02,
    ...wasmStr('ipc_checksum'), 0x00, 0x03,
    ...wasmStr('blit_crc'), 0x00, 0x04,
  ]);

  // func 0: alloc_page(pages: i32) -> i32
  const f0 = wasmFuncBody(
    [0x01, 0x01, 0x7f],
    [
      0x20, 0x00, 0x41, 0x00, 0x4d, // pages <= 0
      0x04, 0x7f, 0x41, 0x7f, // if (i32) -1
      0x05,
      0x23, 0x00, 0x20, 0x00, 0x6a, 0x41, 0x10, 0x4a, // global0 + pages > 16
      0x04, 0x7f, 0x41, 0x7f, // if (i32) -1
      0x05,
      0x23, 0x00, 0x21, 0x01, // local1 = global0
      0x23, 0x00, 0x20, 0x00, 0x6a, 0x24, 0x00, // global0 += pages
      0x20, 0x01, 0x41, 0x80, 0x20, 0x6c, // local1 * 4096
      0x0b,
      0x0b,
    ],
  );

  // func 1: free_pages() -> i32
  const f1 = wasmFuncBody([0x00], [0x41, 0x10, 0x23, 0x00, 0x6b]);

  // func 2: schedule_tick(pid: i32, prio: i32) -> i32
  const f2 = wasmFuncBody(
    [0x00],
    [
      0x23, 0x01, 0x41, 0x01, 0x6a, 0x24, 0x01, // global1 += 1
      0x23, 0x01, 0x41, 0x08, 0x74, // global1 << 8
      0x20, 0x00, 0x41, 0x0d, 0x6c, // pid * 13
      0x20, 0x01, 0x41, 0x07, 0x6c, // prio * 7
      0x6a, 0x41, 0xff, 0x01, 0x71, // & 0xff
      0x72, // |
    ],
  );

  // func 3: ipc_checksum(a: i32, b: i32) -> i32
  const f3 = wasmFuncBody(
    [0x00],
    [
      0x20, 0x00, 0x41, 0xbc, 0xb4, 0x01, 0x73, // a ^ 0x5A3C
      0x20, 0x01, 0x41, 0x1f, 0x6c, // b * 31
      0x6a, // +
      0x41, 0xae, 0x3e, 0x73, // ^ 0x1F2E
    ],
  );

  // func 4: blit_crc(w: i32, h: i32, color: i32) -> i32
  const f4 = wasmFuncBody(
    [0x00],
    [
      0x20, 0x00, 0x20, 0x01, 0x6c, // w * h
      0x20, 0x02, 0x73, // ^ color
      0x41, 0xfa, 0x82, 0x03, 0x6a, // + 0xC17A
    ],
  );

  const codeSec = wasmSection(0x0a, [0x05, ...f0, ...f1, ...f2, ...f3, ...f4]);

  return new Uint8Array([
    0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
    ...typeSec,
    ...funcSec,
    ...memSec,
    ...globalSec,
    ...exportSec,
    ...codeSec,
  ]);
}

export const SCLEMEL_WASM_BYTES = buildSclemelWasmBytes();

export interface SclemelSyscallResult {
  name: string;
  args: number[];
  result: number;
  hexResult: string;
  wasmVerified: boolean;
}

export class SClemelKernel {
  public ready: boolean = false;
  public wasmModuleSize: number = SCLEMEL_WASM_BYTES.byteLength;
  public instance: WebAssembly.Instance | null = null;
  public exports: SclemelWasmExports | null = null;
  public syscallCount: number = 0;
  public lastTickToken: number = 0;
  public dmesg: string[] = [];
  public processes: SclemelProcess[] = [
    { pid: 1, name: 'sclemel-init', state: 'RUNNING', priority: 0, wasmPages: 1, cpuTicks: 142 },
    { pid: 2, name: 'kisapu-vmm', state: 'RUNNING', priority: 1, wasmPages: 2, cpuTicks: 88 },
    { pid: 3, name: 'mdisk-vfsd', state: 'SLEEPING', priority: 2, wasmPages: 1, cpuTicks: 64 },
    { pid: 4, name: 'gpu2d-blitd', state: 'RUNNING', priority: 1, wasmPages: 4, cpuTicks: 215 },
    { pid: 5, name: 'mosambi-wm', state: 'RUNNING', priority: 2, wasmPages: 2, cpuTicks: 179 },
    { pid: 6, name: 'citrish-csh', state: 'READY', priority: 3, wasmPages: 1, cpuTicks: 41 },
    { pid: 7, name: 'manduck-syncd', state: 'SLEEPING', priority: 4, wasmPages: 1, cpuTicks: 19 },
  ];

  async boot(): Promise<boolean> {
    if (this.ready && this.exports) return true;
    const wasmModule = await WebAssembly.compile(SCLEMEL_WASM_BYTES as BufferSource);
    const instance = await WebAssembly.instantiate(wasmModule);
    this.instance = instance;
    this.exports = instance.exports as unknown as SclemelWasmExports;
    this.ready = true;
    this.log('SClemel 3.8-wasm kernel initialized on Kisapu x86-KS');
    this.log(
      `WebAssembly binary verified (${this.wasmModuleSize} bytes, ${this.exports.free_pages()} free linear pages)`,
    );
    this.log('Mounted M-Disk rootfs at / (ext4-mdisk v2)');
    this.log('Started gpu2d-blitd hardware 2D compositor');
    return true;
  }

  public log(msg: string): void {
    const ts = (this.syscallCount * 0.014 + 0.12).toFixed(3);
    this.dmesg = [...this.dmesg, `[    ${ts}] ${msg}`].slice(-40);
  }

  public allocPages(pages: number): SclemelSyscallResult {
    this.syscallCount++;
    if (!this.exports) {
      return { name: 'alloc_page', args: [pages], result: -1, hexResult: '0xFFFFFFFF', wasmVerified: false };
    }
    const res = this.exports.alloc_page(pages);
    this.log(`sys_alloc_page(${pages}) -> 0x${(res >>> 0).toString(16).toUpperCase()}`);
    return {
      name: 'alloc_page',
      args: [pages],
      result: res,
      hexResult: '0x' + (res >>> 0).toString(16).toUpperCase().padStart(8, '0'),
      wasmVerified: true,
    };
  }

  public scheduleTick(pid = 1, prio = 2): SclemelSyscallResult {
    this.syscallCount++;
    if (!this.exports) {
      return { name: 'schedule_tick', args: [pid, prio], result: 0, hexResult: '0x00000000', wasmVerified: false };
    }
    const res = this.exports.schedule_tick(pid, prio);
    this.lastTickToken = res;
    const proc = this.processes.find((p) => p.pid === pid);
    if (proc) proc.cpuTicks += 1;
    return {
      name: 'schedule_tick',
      args: [pid, prio],
      result: res,
      hexResult: '0x' + (res >>> 0).toString(16).toUpperCase().padStart(8, '0'),
      wasmVerified: true,
    };
  }

  public ipcChecksum(a: number, b: number): SclemelSyscallResult {
    this.syscallCount++;
    if (!this.exports) {
      return { name: 'ipc_checksum', args: [a, b], result: 0, hexResult: '0x00000000', wasmVerified: false };
    }
    const res = this.exports.ipc_checksum(a, b);
    return {
      name: 'ipc_checksum',
      args: [a, b],
      result: res,
      hexResult: '0x' + (res >>> 0).toString(16).toUpperCase().padStart(8, '0'),
      wasmVerified: true,
    };
  }

  public blitCrc(w: number, h: number, color: number): SclemelSyscallResult {
    this.syscallCount++;
    if (!this.exports) {
      return { name: 'blit_crc', args: [w, h, color], result: 0, hexResult: '0x00000000', wasmVerified: false };
    }
    const res = this.exports.blit_crc(w, h, color);
    return {
      name: 'blit_crc',
      args: [w, h, color],
      result: res,
      hexResult: '0x' + (res >>> 0).toString(16).toUpperCase().padStart(8, '0'),
      wasmVerified: true,
    };
  }

  public getFreePages(): number {
    return this.exports ? this.exports.free_pages() : 15;
  }

  public getWasmMemoryBytes(): Uint8Array {
    if (!this.exports) return new Uint8Array(64);
    return new Uint8Array(this.exports.memory.buffer, 0, 256);
  }
}
