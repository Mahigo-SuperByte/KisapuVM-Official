// Kisapu (Kinnow Satsuma CPU) — Custom x86-KS Instruction Set Architecture,
// Virtual RAM, and Hardware-Accelerated 2D Graphics VRAM Engine.

export const KISAPU_RAM_SIZE = 65536; // 64 KB addressable window (mapped in 64 MB virtual space)
export const KISAPU_VRAM_WIDTH = 320;
export const KISAPU_VRAM_HEIGHT = 200;
export const KISAPU_STACK_BASE = 0xf000;
export const KISAPU_CODE_BASE = 0x0100;

export type KisapuRegName =
  | 'EAX'
  | 'EBX'
  | 'ECX'
  | 'EDX'
  | 'ESI'
  | 'EDI'
  | 'ESP'
  | 'EBP';

export const KISAPU_REG_NAMES: KisapuRegName[] = [
  'EAX',
  'EBX',
  'ECX',
  'EDX',
  'ESI',
  'EDI',
  'ESP',
  'EBP',
];

export enum KisapuOpcode {
  NOP = 0x00,
  MOV_RI = 0x01, // MOV reg, imm32
  MOV_RR = 0x02, // MOV reg, reg
  ADD_RI = 0x03, // ADD reg, imm32
  ADD_RR = 0x04, // ADD reg, reg
  SUB_RI = 0x05, // SUB reg, imm32
  SUB_RR = 0x06, // SUB reg, reg
  MUL_RI = 0x07, // MUL reg, imm32
  MUL_RR = 0x08, // MUL reg, reg
  INC = 0x09, // INC reg
  DEC = 0x0a, // DEC reg
  CMP_RI = 0x0b, // CMP reg, imm32
  CMP_RR = 0x0c, // CMP reg, reg
  JMP = 0x0d, // JMP addr
  JZ = 0x0e, // JZ addr
  JNZ = 0x0f, // JNZ addr
  JL = 0x10, // JL addr
  JG = 0x11, // JG addr
  PUSH_R = 0x12, // PUSH reg
  POP_R = 0x13, // POP reg
  CALL = 0x14, // CALL addr
  RET = 0x15, // RET
  INT = 0x16, // INT vector
  CLS2D = 0x17, // GPU 2D Clear Screen (imm24 RGB)
  RECT2D = 0x18, // GPU 2D Hardware Rect (X=EAX, Y=EBX, W=ECX, H=EDX, RGB=ESI)
  MOV_MR = 0x19, // MOV [addr], reg
  MOV_RM = 0x1a, // MOV reg, [addr]
  HLT = 0xff, // HLT
}

export const OPCODE_NAMES: Record<number, string> = {
  [KisapuOpcode.NOP]: 'NOP',
  [KisapuOpcode.MOV_RI]: 'MOV',
  [KisapuOpcode.MOV_RR]: 'MOV',
  [KisapuOpcode.ADD_RI]: 'ADD',
  [KisapuOpcode.ADD_RR]: 'ADD',
  [KisapuOpcode.SUB_RI]: 'SUB',
  [KisapuOpcode.SUB_RR]: 'SUB',
  [KisapuOpcode.MUL_RI]: 'MUL',
  [KisapuOpcode.MUL_RR]: 'MUL',
  [KisapuOpcode.INC]: 'INC',
  [KisapuOpcode.DEC]: 'DEC',
  [KisapuOpcode.CMP_RI]: 'CMP',
  [KisapuOpcode.CMP_RR]: 'CMP',
  [KisapuOpcode.JMP]: 'JMP',
  [KisapuOpcode.JZ]: 'JZ',
  [KisapuOpcode.JNZ]: 'JNZ',
  [KisapuOpcode.JL]: 'JL',
  [KisapuOpcode.JG]: 'JG',
  [KisapuOpcode.PUSH_R]: 'PUSH',
  [KisapuOpcode.POP_R]: 'POP',
  [KisapuOpcode.CALL]: 'CALL',
  [KisapuOpcode.RET]: 'RET',
  [KisapuOpcode.INT]: 'INT',
  [KisapuOpcode.CLS2D]: 'CLS2D',
  [KisapuOpcode.RECT2D]: 'RECT2D',
  [KisapuOpcode.MOV_MR]: 'MOV',
  [KisapuOpcode.MOV_RM]: 'MOV',
  [KisapuOpcode.HLT]: 'HLT',
};

export interface KisapuRegisters {
  EAX: number;
  EBX: number;
  ECX: number;
  EDX: number;
  ESI: number;
  EDI: number;
  ESP: number;
  EBP: number;
  EIP: number;
  EFLAGS: number; // Bit 0: ZF, Bit 1: SF, Bit 2: CF, Bit 3: IF
}

export interface Gpu2DCommand {
  id: number;
  op: 'CLS2D' | 'RECT2D';
  x: number;
  y: number;
  w: number;
  h: number;
  colorHex: string;
  cycle: number;
}

export interface KisapuCpuSnapshot {
  registers: KisapuRegisters;
  halted: boolean;
  cycles: number;
  instructionsExecuted: number;
  interruptCount: number;
  lastInterrupt: string;
  clockMhz: number;
  ramBytes: number[];
  vramBytes: number[];
  gpuCommands: Gpu2DCommand[];
  sourceCode: string;
}

export const FLAG_ZF = 1 << 0;
export const FLAG_SF = 1 << 1;
export const FLAG_CF = 1 << 2;
export const FLAG_IF = 1 << 3;

export const DEFAULT_KISAPU_DEMO_ASM = `; Kisapu x86-KS Hardware 2D GPU & Register Demo
; Draws citrus geometric bars to VRAM via RECT2D

  CLS2D 0x0F172A
  MOV EAX, 24       ; X position
  MOV EBX, 32       ; Y position
  MOV ECX, 84       ; Width
  MOV EDX, 136      ; Height
  MOV ESI, 0xF59E0B ; Kinnow Amber
  RECT2D

  MOV EAX, 118
  MOV EBX, 52
  MOV ECX, 84
  MOV EDX, 116
  MOV ESI, 0xEA580C ; Satsuma Orange
  RECT2D

  MOV EAX, 212
  MOV EBX, 72
  MOV ECX, 84
  MOV EDX, 96
  MOV ESI, 0x10B981 ; Mosambi Emerald
  RECT2D

  MOV EAX, 6
  MOV EBX, 1
  MOV ECX, 0
loop_fib:
  ADD ECX, EBX
  MOV EDX, EBX
  MOV EBX, ECX
  MOV ECX, EDX
  DEC EAX
  JNZ loop_fib

  MOV [0x2000], EBX
  INT 0x21          ; Ping SClemel WASM Kernel
  HLT
`;

export function parseNumberLiteral(token: string): number {
  const clean = token.trim();
  if (clean.startsWith('0x') || clean.startsWith('0X')) {
    return parseInt(clean.slice(2), 16) | 0;
  }
  return parseInt(clean, 10) | 0;
}

export function formatHex32(val: number): string {
  return '0x' + (val >>> 0).toString(16).toUpperCase().padStart(8, '0');
}

export function formatHex8(val: number): string {
  return (val & 0xff).toString(16).toUpperCase().padStart(2, '0');
}

export interface DisassembledLine {
  addr: number;
  hex: string;
  mnemonic: string;
}

export class KisapuCpu {
  public registers: KisapuRegisters;
  public ram: Uint8Array;
  public vram: Uint8ClampedArray;
  public halted: boolean = false;
  public cycles: number = 0;
  public instructionsExecuted: number = 0;
  public interruptCount: number = 0;
  public lastInterrupt: string = 'None';
  public clockMhz: number = 480;
  public gpuCommands: Gpu2DCommand[] = [];
  public sourceCode: string = DEFAULT_KISAPU_DEMO_ASM;
  private gpuCmdSeq: number = 1;
  private onInterrupt?: (vector: number, regs: KisapuRegisters) => string | void;

  constructor(onInterrupt?: (vector: number, regs: KisapuRegisters) => string | void) {
    this.ram = new Uint8Array(KISAPU_RAM_SIZE);
    this.vram = new Uint8ClampedArray(KISAPU_VRAM_WIDTH * KISAPU_VRAM_HEIGHT * 4);
    this.onInterrupt = onInterrupt;
    this.registers = this.createInitialRegisters();
    this.clearVram(0x0b0e14);
    this.assembleAndLoad(DEFAULT_KISAPU_DEMO_ASM);
  }

  private createInitialRegisters(): KisapuRegisters {
    return {
      EAX: 0,
      EBX: 0,
      ECX: 0,
      EDX: 0,
      ESI: 0,
      EDI: 0,
      ESP: KISAPU_STACK_BASE,
      EBP: KISAPU_STACK_BASE,
      EIP: KISAPU_CODE_BASE,
      EFLAGS: FLAG_IF,
    };
  }

  public setInterruptHandler(
    handler: (vector: number, regs: KisapuRegisters) => string | void,
  ): void {
    this.onInterrupt = handler;
  }

  public reset(keepProgram = true): void {
    this.registers = this.createInitialRegisters();
    this.halted = false;
    this.cycles = 0;
    this.instructionsExecuted = 0;
    this.interruptCount = 0;
    this.lastInterrupt = 'None';
    this.gpuCommands = [];
    this.clearVram(0x0b0e14);
    if (!keepProgram) {
      this.ram.fill(0);
    } else {
      this.assembleAndLoad(this.sourceCode);
    }
  }

  public clearVram(rgb24: number): void {
    const r = (rgb24 >> 16) & 0xff;
    const g = (rgb24 >> 8) & 0xff;
    const b = rgb24 & 0xff;
    for (let i = 0; i < this.vram.length; i += 4) {
      this.vram[i] = r;
      this.vram[i + 1] = g;
      this.vram[i + 2] = b;
      this.vram[i + 3] = 255;
    }
    this.recordGpuCmd('CLS2D', 0, 0, KISAPU_VRAM_WIDTH, KISAPU_VRAM_HEIGHT, rgb24);
  }

  public drawRectVram(x: number, y: number, w: number, h: number, rgb24: number): void {
    const r = (rgb24 >> 16) & 0xff;
    const g = (rgb24 >> 8) & 0xff;
    const b = rgb24 & 0xff;
    const x0 = Math.max(0, Math.min(KISAPU_VRAM_WIDTH, x | 0));
    const y0 = Math.max(0, Math.min(KISAPU_VRAM_HEIGHT, y | 0));
    const x1 = Math.max(0, Math.min(KISAPU_VRAM_WIDTH, (x + w) | 0));
    const y1 = Math.max(0, Math.min(KISAPU_VRAM_HEIGHT, (y + h) | 0));

    for (let py = y0; py < y1; py++) {
      for (let px = x0; px < x1; px++) {
        const idx = (py * KISAPU_VRAM_WIDTH + px) * 4;
        this.vram[idx] = r;
        this.vram[idx + 1] = g;
        this.vram[idx + 2] = b;
        this.vram[idx + 3] = 255;
      }
    }
    this.recordGpuCmd('RECT2D', x0, y0, x1 - x0, y1 - y0, rgb24);
  }

  private recordGpuCmd(
    op: 'CLS2D' | 'RECT2D',
    x: number,
    y: number,
    w: number,
    h: number,
    rgb24: number,
  ): void {
    const hex = '#' + (rgb24 & 0xffffff).toString(16).toUpperCase().padStart(6, '0');
    this.gpuCommands = [
      {
        id: this.gpuCmdSeq++,
        op,
        x,
        y,
        w,
        h,
        colorHex: hex,
        cycle: this.cycles,
      },
      ...this.gpuCommands,
    ].slice(0, 32);
  }

  public readU32(addr: number): number {
    const a = addr & 0xffff;
    if (a + 3 >= this.ram.length) return 0;
    return (
      this.ram[a] |
      (this.ram[a + 1] << 8) |
      (this.ram[a + 2] << 16) |
      (this.ram[a + 3] << 24)
    );
  }

  public writeU32(addr: number, value: number): void {
    const a = addr & 0xffff;
    if (a + 3 >= this.ram.length) return;
    this.ram[a] = value & 0xff;
    this.ram[a + 1] = (value >>> 8) & 0xff;
    this.ram[a + 2] = (value >>> 16) & 0xff;
    this.ram[a + 3] = (value >>> 24) & 0xff;
  }

  private encodeInstruction(
    addr: number,
    opcode: KisapuOpcode,
    dst: number,
    src: number,
    imm: number,
  ): void {
    this.ram[addr] = opcode & 0xff;
    this.ram[addr + 1] = 0;
    this.ram[addr + 2] = dst & 0xff;
    this.ram[addr + 3] = src & 0xff;
    this.writeU32(addr + 4, imm | 0);
  }

  public assembleAndLoad(source: string): { ok: boolean; bytesWritten: number; error?: string } {
    this.sourceCode = source;
    const lines = source.split(/\r?\n/);
    const labels = new Map<string, number>();
    const parsed: { lineNum: number; text: string }[] = [];

    // Pass 1: collect labels and clean instructions
    let cursor = KISAPU_CODE_BASE;
    for (let i = 0; i < lines.length; i++) {
      const noComment = lines[i].split(';')[0].trim();
      if (!noComment) continue;
      if (noComment.endsWith(':')) {
        const label = noComment.slice(0, -1).trim();
        if (!label) {
          return { ok: false, bytesWritten: 0, error: `Line ${i + 1}: empty label` };
        }
        labels.set(label, cursor);
        continue;
      }
      // Handle inline label: "loop: ADD EAX, 1"
      const colonIdx = noComment.indexOf(':');
      let instText = noComment;
      if (colonIdx > 0) {
        const label = noComment.slice(0, colonIdx).trim();
        labels.set(label, cursor);
        instText = noComment.slice(colonIdx + 1).trim();
        if (!instText) continue;
      }
      parsed.push({ lineNum: i + 1, text: instText });
      cursor += 8;
    }

    // Clear code region before loading
    this.ram.fill(0, KISAPU_CODE_BASE, Math.max(KISAPU_CODE_BASE + 2048, cursor + 64));

    const resolveReg = (tok: string): number => {
      const idx = KISAPU_REG_NAMES.indexOf(tok.trim().toUpperCase() as KisapuRegName);
      return idx;
    };

    const resolveTarget = (tok: string): number => {
      const clean = tok.trim();
      if (labels.has(clean)) return labels.get(clean)!;
      return parseNumberLiteral(clean);
    };

    // Pass 2: encode 8-byte Kisapu x86-KS instructions
    let addr = KISAPU_CODE_BASE;
    for (const item of parsed) {
      const spaceIdx = item.text.search(/\s/);
      const mnemonic = (spaceIdx === -1 ? item.text : item.text.slice(0, spaceIdx)).toUpperCase();
      const argStr = spaceIdx === -1 ? '' : item.text.slice(spaceIdx + 1).trim();
      const args = argStr ? argStr.split(',').map((s) => s.trim()) : [];

      try {
        switch (mnemonic) {
          case 'NOP':
            this.encodeInstruction(addr, KisapuOpcode.NOP, 0, 0, 0);
            break;
          case 'HLT':
            this.encodeInstruction(addr, KisapuOpcode.HLT, 0, 0, 0);
            break;
          case 'RET':
            this.encodeInstruction(addr, KisapuOpcode.RET, 0, 0, 0);
            break;
          case 'RECT2D':
            this.encodeInstruction(addr, KisapuOpcode.RECT2D, 0, 0, 0);
            break;
          case 'CLS2D':
            this.encodeInstruction(addr, KisapuOpcode.CLS2D, 0, 0, parseNumberLiteral(args[0] ?? '0'));
            break;
          case 'INT':
            this.encodeInstruction(addr, KisapuOpcode.INT, 0, 0, parseNumberLiteral(args[0] ?? '0'));
            break;
          case 'INC':
          case 'DEC':
          case 'PUSH':
          case 'POP': {
            const r = resolveReg(args[0] ?? '');
            if (r < 0) throw new Error(`Unknown register '${args[0]}'`);
            const op =
              mnemonic === 'INC'
                ? KisapuOpcode.INC
                : mnemonic === 'DEC'
                  ? KisapuOpcode.DEC
                  : mnemonic === 'PUSH'
                    ? KisapuOpcode.PUSH_R
                    : KisapuOpcode.POP_R;
            this.encodeInstruction(addr, op, r, 0, 0);
            break;
          }
          case 'JMP':
          case 'JZ':
          case 'JNZ':
          case 'JL':
          case 'JG':
          case 'CALL': {
            const target = resolveTarget(args[0] ?? '0');
            const opMap: Record<string, KisapuOpcode> = {
              JMP: KisapuOpcode.JMP,
              JZ: KisapuOpcode.JZ,
              JNZ: KisapuOpcode.JNZ,
              JL: KisapuOpcode.JL,
              JG: KisapuOpcode.JG,
              CALL: KisapuOpcode.CALL,
            };
            this.encodeInstruction(addr, opMap[mnemonic], 0, 0, target);
            break;
          }
          case 'MOV': {
            if (args.length !== 2) throw new Error('MOV requires 2 operands');
            const [a0, a1] = args;
            if (a0.startsWith('[') && a0.endsWith(']')) {
              const memAddr = resolveTarget(a0.slice(1, -1));
              const srcR = resolveReg(a1);
              if (srcR < 0) throw new Error(`Unknown register '${a1}'`);
              this.encodeInstruction(addr, KisapuOpcode.MOV_MR, 0, srcR, memAddr);
            } else if (a1.startsWith('[') && a1.endsWith(']')) {
              const dstR = resolveReg(a0);
              const memAddr = resolveTarget(a1.slice(1, -1));
              if (dstR < 0) throw new Error(`Unknown register '${a0}'`);
              this.encodeInstruction(addr, KisapuOpcode.MOV_RM, dstR, 0, memAddr);
            } else {
              const dstR = resolveReg(a0);
              const srcR = resolveReg(a1);
              if (dstR < 0) throw new Error(`Unknown register '${a0}'`);
              if (srcR >= 0) {
                this.encodeInstruction(addr, KisapuOpcode.MOV_RR, dstR, srcR, 0);
              } else {
                this.encodeInstruction(addr, KisapuOpcode.MOV_RI, dstR, 0, resolveTarget(a1));
              }
            }
            break;
          }
          case 'ADD':
          case 'SUB':
          case 'MUL':
          case 'CMP': {
            if (args.length !== 2) throw new Error(`${mnemonic} requires 2 operands`);
            const dstR = resolveReg(args[0]);
            const srcR = resolveReg(args[1]);
            if (dstR < 0) throw new Error(`Unknown register '${args[0]}'`);
            if (srcR >= 0) {
              const op =
                mnemonic === 'ADD'
                  ? KisapuOpcode.ADD_RR
                  : mnemonic === 'SUB'
                    ? KisapuOpcode.SUB_RR
                    : mnemonic === 'MUL'
                      ? KisapuOpcode.MUL_RR
                      : KisapuOpcode.CMP_RR;
              this.encodeInstruction(addr, op, dstR, srcR, 0);
            } else {
              const op =
                mnemonic === 'ADD'
                  ? KisapuOpcode.ADD_RI
                  : mnemonic === 'SUB'
                    ? KisapuOpcode.SUB_RI
                    : mnemonic === 'MUL'
                      ? KisapuOpcode.MUL_RI
                      : KisapuOpcode.CMP_RI;
              this.encodeInstruction(addr, op, dstR, 0, parseNumberLiteral(args[1]));
            }
            break;
          }
          default:
            throw new Error(`Unknown instruction '${mnemonic}'`);
        }
      } catch (err) {
        return {
          ok: false,
          bytesWritten: 0,
          error: `Line ${item.lineNum}: ${err instanceof Error ? err.message : 'Syntax error'}`,
        };
      }
      addr += 8;
    }

    this.registers.EIP = KISAPU_CODE_BASE;
    this.halted = false;
    return { ok: true, bytesWritten: addr - KISAPU_CODE_BASE };
  }

  private getReg(index: number): number {
    const name = KISAPU_REG_NAMES[index] ?? 'EAX';
    return this.registers[name];
  }

  private setReg(index: number, value: number): void {
    const name = KISAPU_REG_NAMES[index] ?? 'EAX';
    this.registers[name] = value | 0;
  }

  private updateFlags(result: number): void {
    let flags = this.registers.EFLAGS & ~(FLAG_ZF | FLAG_SF);
    if ((result | 0) === 0) flags |= FLAG_ZF;
    if ((result | 0) < 0) flags |= FLAG_SF;
    this.registers.EFLAGS = flags;
  }

  public step(): boolean {
    if (this.halted) return false;
    const pc = this.registers.EIP & 0xffff;
    if (pc + 7 >= KISAPU_RAM_SIZE) {
      this.halted = true;
      return false;
    }

    const opcode = this.ram[pc] as KisapuOpcode;
    const dst = this.ram[pc + 2];
    const src = this.ram[pc + 3];
    const imm = this.readU32(pc + 4);

    let nextEip = pc + 8;
    this.cycles += opcode === KisapuOpcode.RECT2D || opcode === KisapuOpcode.CLS2D ? 4 : 1;
    this.instructionsExecuted += 1;

    switch (opcode) {
      case KisapuOpcode.NOP:
        break;
      case KisapuOpcode.HLT:
        this.halted = true;
        break;
      case KisapuOpcode.MOV_RI:
        this.setReg(dst, imm);
        break;
      case KisapuOpcode.MOV_RR:
        this.setReg(dst, this.getReg(src));
        break;
      case KisapuOpcode.MOV_MR:
        this.writeU32(imm, this.getReg(src));
        break;
      case KisapuOpcode.MOV_RM:
        this.setReg(dst, this.readU32(imm));
        break;
      case KisapuOpcode.ADD_RI: {
        const res = (this.getReg(dst) + imm) | 0;
        this.setReg(dst, res);
        this.updateFlags(res);
        break;
      }
      case KisapuOpcode.ADD_RR: {
        const res = (this.getReg(dst) + this.getReg(src)) | 0;
        this.setReg(dst, res);
        this.updateFlags(res);
        break;
      }
      case KisapuOpcode.SUB_RI: {
        const res = (this.getReg(dst) - imm) | 0;
        this.setReg(dst, res);
        this.updateFlags(res);
        break;
      }
      case KisapuOpcode.SUB_RR: {
        const res = (this.getReg(dst) - this.getReg(src)) | 0;
        this.setReg(dst, res);
        this.updateFlags(res);
        break;
      }
      case KisapuOpcode.MUL_RI: {
        const res = Math.imul(this.getReg(dst), imm);
        this.setReg(dst, res);
        this.updateFlags(res);
        break;
      }
      case KisapuOpcode.MUL_RR: {
        const res = Math.imul(this.getReg(dst), this.getReg(src));
        this.setReg(dst, res);
        this.updateFlags(res);
        break;
      }
      case KisapuOpcode.INC: {
        const res = (this.getReg(dst) + 1) | 0;
        this.setReg(dst, res);
        this.updateFlags(res);
        break;
      }
      case KisapuOpcode.DEC: {
        const res = (this.getReg(dst) - 1) | 0;
        this.setReg(dst, res);
        this.updateFlags(res);
        break;
      }
      case KisapuOpcode.CMP_RI: {
        const res = (this.getReg(dst) - imm) | 0;
        this.updateFlags(res);
        break;
      }
      case KisapuOpcode.CMP_RR: {
        const res = (this.getReg(dst) - this.getReg(src)) | 0;
        this.updateFlags(res);
        break;
      }
      case KisapuOpcode.JMP:
        nextEip = imm & 0xffff;
        break;
      case KisapuOpcode.JZ:
        if ((this.registers.EFLAGS & FLAG_ZF) !== 0) nextEip = imm & 0xffff;
        break;
      case KisapuOpcode.JNZ:
        if ((this.registers.EFLAGS & FLAG_ZF) === 0) nextEip = imm & 0xffff;
        break;
      case KisapuOpcode.JL:
        if ((this.registers.EFLAGS & FLAG_SF) !== 0) nextEip = imm & 0xffff;
        break;
      case KisapuOpcode.JG:
        if ((this.registers.EFLAGS & (FLAG_ZF | FLAG_SF)) === 0) nextEip = imm & 0xffff;
        break;
      case KisapuOpcode.PUSH_R: {
        this.registers.ESP = (this.registers.ESP - 4) & 0xffff;
        this.writeU32(this.registers.ESP, this.getReg(dst));
        break;
      }
      case KisapuOpcode.POP_R: {
        this.setReg(dst, this.readU32(this.registers.ESP));
        this.registers.ESP = (this.registers.ESP + 4) & 0xffff;
        break;
      }
      case KisapuOpcode.CALL: {
        this.registers.ESP = (this.registers.ESP - 4) & 0xffff;
        this.writeU32(this.registers.ESP, nextEip);
        nextEip = imm & 0xffff;
        break;
      }
      case KisapuOpcode.RET: {
        nextEip = this.readU32(this.registers.ESP) & 0xffff;
        this.registers.ESP = (this.registers.ESP + 4) & 0xffff;
        break;
      }
      case KisapuOpcode.CLS2D:
        this.clearVram(imm);
        break;
      case KisapuOpcode.RECT2D:
        this.drawRectVram(
          this.registers.EAX,
          this.registers.EBX,
          this.registers.ECX,
          this.registers.EDX,
          this.registers.ESI,
        );
        break;
      case KisapuOpcode.INT: {
        this.interruptCount += 1;
        const result = this.onInterrupt?.(imm & 0xff, { ...this.registers });
        this.lastInterrupt =
          typeof result === 'string'
            ? result
            : `INT 0x${(imm & 0xff).toString(16).toUpperCase().padStart(2, '0')}`;
        break;
      }
      default:
        this.halted = true;
        break;
    }

    if (!this.halted) {
      this.registers.EIP = nextEip;
    }
    return !this.halted;
  }

  public run(maxSteps = 2000): number {
    let executed = 0;
    while (!this.halted && executed < maxSteps) {
      this.step();
      executed++;
    }
    return executed;
  }

  public disassemble(startAddr = KISAPU_CODE_BASE, count = 24): DisassembledLine[] {
    const out: DisassembledLine[] = [];
    for (let i = 0; i < count; i++) {
      const addr = startAddr + i * 8;
      if (addr + 7 >= KISAPU_RAM_SIZE) break;
      const op = this.ram[addr] as KisapuOpcode;
      const dst = this.ram[addr + 2];
      const src = this.ram[addr + 3];
      const imm = this.readU32(addr + 4);
      const hexBytes = Array.from(this.ram.slice(addr, addr + 8))
        .map(formatHex8)
        .join(' ');
      const dstName = KISAPU_REG_NAMES[dst] ?? 'EAX';
      const srcName = KISAPU_REG_NAMES[src] ?? 'EAX';
      let mnemonic = OPCODE_NAMES[op] ?? `DB 0x${formatHex8(op)}`;

      switch (op) {
        case KisapuOpcode.MOV_RI:
        case KisapuOpcode.ADD_RI:
        case KisapuOpcode.SUB_RI:
        case KisapuOpcode.MUL_RI:
        case KisapuOpcode.CMP_RI:
          mnemonic = `${mnemonic} ${dstName}, ${formatHex32(imm)}`;
          break;
        case KisapuOpcode.MOV_RR:
        case KisapuOpcode.ADD_RR:
        case KisapuOpcode.SUB_RR:
        case KisapuOpcode.MUL_RR:
        case KisapuOpcode.CMP_RR:
          mnemonic = `${mnemonic} ${dstName}, ${srcName}`;
          break;
        case KisapuOpcode.MOV_MR:
          mnemonic = `MOV [${formatHex32(imm)}], ${srcName}`;
          break;
        case KisapuOpcode.MOV_RM:
          mnemonic = `MOV ${dstName}, [${formatHex32(imm)}]`;
          break;
        case KisapuOpcode.INC:
        case KisapuOpcode.DEC:
        case KisapuOpcode.PUSH_R:
        case KisapuOpcode.POP_R:
          mnemonic = `${mnemonic} ${dstName}`;
          break;
        case KisapuOpcode.JMP:
        case KisapuOpcode.JZ:
        case KisapuOpcode.JNZ:
        case KisapuOpcode.JL:
        case KisapuOpcode.JG:
        case KisapuOpcode.CALL:
          mnemonic = `${mnemonic} ${formatHex32(imm)}`;
          break;
        case KisapuOpcode.INT:
        case KisapuOpcode.CLS2D:
          mnemonic = `${mnemonic} ${formatHex32(imm)}`;
          break;
        default:
          break;
      }

      // Stop listing trailing empty NOPs after HLT
      if (i > 0 && op === KisapuOpcode.NOP && imm === 0 && dst === 0 && src === 0) {
        const prevOp = this.ram[addr - 8];
        if (prevOp === KisapuOpcode.HLT || prevOp === KisapuOpcode.NOP) {
          break;
        }
      }

      out.push({ addr, hex: hexBytes, mnemonic });
    }
    return out;
  }

  public exportSnapshot(): KisapuCpuSnapshot {
    // Store first 16KB of RAM (code + data) + stack page for compact deterministic snapshots
    const ramSlice = Array.from(this.ram.slice(0, 16384));
    // Downsample VRAM or store key 320x200 bytes (64KB raw -> store RLE or compact RGB)
    const vramSlice = Array.from(this.vram);
    return {
      registers: { ...this.registers },
      halted: this.halted,
      cycles: this.cycles,
      instructionsExecuted: this.instructionsExecuted,
      interruptCount: this.interruptCount,
      lastInterrupt: this.lastInterrupt,
      clockMhz: this.clockMhz,
      ramBytes: ramSlice,
      vramBytes: vramSlice,
      gpuCommands: [...this.gpuCommands],
      sourceCode: this.sourceCode,
    };
  }

  public importSnapshot(snap: KisapuCpuSnapshot): void {
    this.registers = { ...snap.registers };
    this.halted = Boolean(snap.halted);
    this.cycles = Number(snap.cycles) || 0;
    this.instructionsExecuted = Number(snap.instructionsExecuted) || 0;
    this.interruptCount = Number(snap.interruptCount) || 0;
    this.lastInterrupt = snap.lastInterrupt || 'Restored';
    this.clockMhz = Number(snap.clockMhz) || 480;
    this.sourceCode = snap.sourceCode || DEFAULT_KISAPU_DEMO_ASM;
    this.gpuCommands = Array.isArray(snap.gpuCommands) ? [...snap.gpuCommands] : [];
    this.ram.fill(0);
    if (Array.isArray(snap.ramBytes)) {
      for (let i = 0; i < Math.min(snap.ramBytes.length, this.ram.length); i++) {
        this.ram[i] = snap.ramBytes[i] & 0xff;
      }
    }
    if (Array.isArray(snap.vramBytes) && snap.vramBytes.length === this.vram.length) {
      for (let i = 0; i < this.vram.length; i++) {
        this.vram[i] = snap.vramBytes[i] & 0xff;
      }
    }
  }
}
