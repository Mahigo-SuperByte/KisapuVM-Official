// CitriLang (.capp) — Custom App Data Programming Language Format & Runtime
// Plus the Pomelonia App Store Catalog

export type CitriValue = string | number;

export type CitriUiNode =
  | { type: 'TEXT'; expr: string }
  | { type: 'DISPLAY'; expr: string }
  | { type: 'INPUT'; stateVar: string; placeholder?: string }
  | { type: 'BUTTON'; label: string; fnCall: string }
  | { type: 'CANVAS'; width: number; height: number; onClickFn?: string }
  | { type: 'ROW'; children: CitriUiNode[] };

export interface CitriFnDef {
  name: string;
  params: string[];
  body: string[];
}

export interface CitriAppProgram {
  title: string;
  icon: string;
  category: string;
  width: number;
  height: number;
  initialState: Record<string, CitriValue>;
  functions: Record<string, CitriFnDef>;
  ui: CitriUiNode[];
}

export type CanvasDrawOp =
  | { op: 'CLEAR'; color: string }
  | { op: 'RECT'; x: number; y: number; w: number; h: number; color: string }
  | { op: 'CIRCLE'; x: number; y: number; r: number; color: string }
  | { op: 'TEXT'; x: number; y: number; text: string; color: string };

export interface PomeloniaCatalogItem {
  id: string;
  fileName: string;
  title: string;
  category: 'Utilities' | 'Graphics' | 'System' | 'Games' | 'Productivity';
  author: string;
  version: string;
  description: string;
  sizeKb: number;
  source: string;
}

function stripQuotes(s: string): string {
  const t = s.trim();
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) {
    return t.slice(1, -1);
  }
  return t;
}

export function parseCitriApp(source: string): CitriAppProgram {
  const lines = source.split(/\r?\n/);
  let title = 'Untitled CitriApp';
  let icon = 'box';
  let category = 'Utilities';
  let width = 380;
  let height = 400;
  const initialState: Record<string, CitriValue> = {};
  const functions: Record<string, CitriFnDef> = {};
  const ui: CitriUiNode[] = [];

  let i = 0;
  while (i < lines.length) {
    const raw = lines[i].trim();
    i++;
    if (!raw || raw.startsWith('#') || raw.startsWith('//')) continue;

    if (raw.startsWith('APP ')) {
      title = stripQuotes(raw.slice(4));
    } else if (raw.startsWith('ICON ')) {
      icon = stripQuotes(raw.slice(5));
    } else if (raw.startsWith('CATEGORY ')) {
      category = stripQuotes(raw.slice(9));
    } else if (raw.startsWith('SIZE ')) {
      const parts = raw.slice(5).trim().split(/\s+/);
      width = parseInt(parts[0], 10) || 380;
      height = parseInt(parts[1], 10) || 400;
    } else if (raw.startsWith('STATE {')) {
      while (i < lines.length) {
        const sLine = lines[i].trim();
        i++;
        if (sLine === '}') break;
        if (!sLine || sLine.startsWith('#')) continue;
        const eqIdx = sLine.indexOf('=');
        if (eqIdx > 0) {
          const k = sLine.slice(0, eqIdx).trim();
          const vRaw = sLine.slice(eqIdx + 1).trim();
          if (vRaw.startsWith('"') || vRaw.startsWith("'")) {
            initialState[k] = stripQuotes(vRaw);
          } else if (!Number.isNaN(Number(vRaw))) {
            initialState[k] = Number(vRaw);
          } else {
            initialState[k] = vRaw;
          }
        }
      }
    } else if (raw.startsWith('FN ')) {
      const fnMatch = raw.match(/^FN\s+([a-zA-Z0-9_]+)\(([^)]*)\)\s*\{$/);
      if (fnMatch) {
        const name = fnMatch[1];
        const params = fnMatch[2]
          .split(',')
          .map((p) => p.trim())
          .filter(Boolean);
        const body: string[] = [];
        while (i < lines.length) {
          const fLine = lines[i].trim();
          i++;
          if (fLine === '}') break;
          if (!fLine || fLine.startsWith('#')) continue;
          body.push(fLine);
        }
        functions[name] = { name, params, body };
      }
    } else if (raw.startsWith('UI {')) {
      const parseUiBlock = (): CitriUiNode[] => {
        const nodes: CitriUiNode[] = [];
        while (i < lines.length) {
          const uLine = lines[i].trim();
          i++;
          if (uLine === '}') break;
          if (!uLine || uLine.startsWith('#')) continue;
          if (uLine === 'ROW {') {
            nodes.push({ type: 'ROW', children: parseUiBlock() });
          } else if (uLine.startsWith('TEXT ')) {
            nodes.push({ type: 'TEXT', expr: uLine.slice(5).trim() });
          } else if (uLine.startsWith('DISPLAY ')) {
            nodes.push({ type: 'DISPLAY', expr: uLine.slice(8).trim() });
          } else if (uLine.startsWith('INPUT ')) {
            const m = uLine.match(/^INPUT\s+([a-zA-Z0-9_]+)(?:\s+"([^"]*)")?$/);
            if (m) {
              nodes.push({ type: 'INPUT', stateVar: m[1], placeholder: m[2] });
            }
          } else if (uLine.startsWith('BUTTON ')) {
            const m = uLine.match(/^BUTTON\s+"([^"]+)"\s*->\s*(.+)$/);
            if (m) {
              nodes.push({ type: 'BUTTON', label: m[1], fnCall: m[2].trim() });
            }
          } else if (uLine.startsWith('CANVAS ')) {
            const m = uLine.match(/^CANVAS\s+(\d+)\s+(\d+)(?:\s+ON_CLICK\s+([a-zA-Z0-9_]+))?$/);
            if (m) {
              nodes.push({
                type: 'CANVAS',
                width: parseInt(m[1], 10),
                height: parseInt(m[2], 10),
                onClickFn: m[3],
              });
            }
          }
        }
        return nodes;
      };
      ui.push(...parseUiBlock());
    }
  }

  return { title, icon, category, width, height, initialState, functions, ui };
}

export function evalCitriExpr(
  expr: string,
  state: Record<string, CitriValue>,
  locals: Record<string, CitriValue> = {},
  sysBridge?: { sysBench?: () => number; fsRead?: (p: string) => string },
): CitriValue {
  const trimmed = expr.trim();
  if (!trimmed) return '';

  // Handle + concatenation / arithmetic split outside quotes
  const parts: string[] = [];
  const ops: string[] = [];
  let buf = '';
  let inQuote = false;
  let parenDepth = 0;

  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (ch === '"') inQuote = !inQuote;
    if (!inQuote) {
      if (ch === '(') parenDepth++;
      if (ch === ')') parenDepth--;
      if (parenDepth === 0 && (ch === '+' || ch === '-' || ch === '*' || ch === '/') && buf.trim().length > 0) {
        parts.push(buf.trim());
        ops.push(ch);
        buf = '';
        continue;
      }
    }
    buf += ch;
  }
  if (buf.trim()) parts.push(buf.trim());

  const evalAtom = (atom: string): CitriValue => {
    const a = atom.trim();
    if ((a.startsWith('"') && a.endsWith('"')) || (a.startsWith("'") && a.endsWith("'"))) {
      return a.slice(1, -1);
    }
    if (a.startsWith('NUM(') && a.endsWith(')')) {
      return Number(evalCitriExpr(a.slice(4, -1), state, locals, sysBridge)) || 0;
    }
    if (a.startsWith('STR(') && a.endsWith(')')) {
      return String(evalCitriExpr(a.slice(4, -1), state, locals, sysBridge));
    }
    if (a.startsWith('LEN(') && a.endsWith(')')) {
      return String(evalCitriExpr(a.slice(4, -1), state, locals, sysBridge)).length;
    }
    if (a.startsWith('POP(') && a.endsWith(')')) {
      const s = String(evalCitriExpr(a.slice(4, -1), state, locals, sysBridge));
      if (s.length <= 1 || (s.length === 2 && s.startsWith('-'))) return '0';
      return s.slice(0, -1);
    }
    if (a.startsWith('CONTAINS(') && a.endsWith(')')) {
      const inner = a.slice(9, -1);
      const commaIdx = inner.indexOf(',');
      if (commaIdx === -1) return 0;
      const hay = String(evalCitriExpr(inner.slice(0, commaIdx), state, locals, sysBridge));
      const needle = String(evalCitriExpr(inner.slice(commaIdx + 1), state, locals, sysBridge));
      return hay.includes(needle) ? 1 : 0;
    }
    if (a === 'SYS_BENCH()') {
      return sysBridge?.sysBench ? sysBridge.sysBench() : 4820;
    }
    if (a.startsWith('FS_READ(') && a.endsWith(')')) {
      const p = String(evalCitriExpr(a.slice(8, -1), state, locals, sysBridge));
      return sysBridge?.fsRead ? sysBridge.fsRead(p) : '';
    }
    if (a.startsWith('state.')) {
      const key = a.slice(6);
      return state[key] ?? '';
    }
    if (a in locals) return locals[a];
    if (a in state) return state[a];
    if (!Number.isNaN(Number(a))) return Number(a);
    return a;
  };

  let acc = evalAtom(parts[0] ?? '');
  for (let i = 0; i < ops.length; i++) {
    const op = ops[i];
    const rhs = evalAtom(parts[i + 1] ?? '');
    if (op === '+') {
      if (typeof acc === 'string' || typeof rhs === 'string') {
        acc = String(acc) + String(rhs);
      } else {
        acc = acc + rhs;
      }
    } else if (op === '-') {
      acc = Number(acc) - Number(rhs);
    } else if (op === '*') {
      acc = Number(acc) * Number(rhs);
    } else if (op === '/') {
      const d = Number(rhs);
      acc = d === 0 ? 0 : Number((Number(acc) / d).toFixed(6));
    }
  }
  return acc;
}

function evalCondition(
  cond: string,
  state: Record<string, CitriValue>,
  locals: Record<string, CitriValue>,
  sysBridge?: { sysBench?: () => number; fsRead?: (p: string) => string },
): boolean {
  const eqMatch = cond.match(/^(.+?)\s*(==|!=|>|<)\s*(.+)$/);
  if (!eqMatch) return Boolean(evalCitriExpr(cond, state, locals, sysBridge));
  const lhs = evalCitriExpr(eqMatch[1], state, locals, sysBridge);
  const op = eqMatch[2];
  const rhs = evalCitriExpr(eqMatch[3], state, locals, sysBridge);
  if (op === '==') return lhs == rhs;
  if (op === '!=') return lhs != rhs;
  if (op === '>') return Number(lhs) > Number(rhs);
  if (op === '<') return Number(lhs) < Number(rhs);
  return false;
}

function tokenizeArgs(line: string): string[] {
  const tokens: string[] = [];
  let cur = '';
  let inQuote = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      inQuote = !inQuote;
      cur += ch;
    } else if (!inQuote && /\s/.test(ch)) {
      if (cur) {
        tokens.push(cur);
        cur = '';
      }
    } else {
      cur += ch;
    }
  }
  if (cur) tokens.push(cur);
  return tokens;
}

function splitIfThenElse(stmt: string): { cond: string; thenBranch: string; elseBranch?: string } | null {
  if (!stmt.startsWith('IF ')) return null;
  let inQuote = false;
  let thenIdx = -1;
  for (let i = 3; i < stmt.length; i++) {
    if (stmt[i] === '"') inQuote = !inQuote;
    if (!inQuote && stmt.slice(i, i + 6) === ' THEN ') {
      thenIdx = i;
      break;
    }
  }
  if (thenIdx === -1) return null;

  const cond = stmt.slice(3, thenIdx).trim();
  const restStart = thenIdx + 6;
  let depth = 0;
  let elseIdx = -1;
  inQuote = false;

  for (let i = restStart; i < stmt.length; i++) {
    if (stmt[i] === '"') {
      inQuote = !inQuote;
      continue;
    }
    if (inQuote) continue;

    // Match whole-word IF or ELSE outside quotes
    const prevOk = i === restStart || /\s/.test(stmt[i - 1]);
    if (prevOk && stmt.slice(i, i + 3) === 'IF ') {
      depth++;
      i += 2;
    } else if (prevOk && stmt.slice(i, i + 5) === 'ELSE ') {
      if (depth === 0) {
        elseIdx = i;
        break;
      }
      depth = Math.max(0, depth - 1);
      i += 4;
    }
  }

  if (elseIdx === -1) {
    return { cond, thenBranch: stmt.slice(restStart).trim() };
  }
  return {
    cond,
    thenBranch: stmt.slice(restStart, elseIdx).trim(),
    elseBranch: stmt.slice(elseIdx + 5).trim(),
  };
}

export function executeCitriFnCall(
  program: CitriAppProgram,
  callExpr: string,
  state: Record<string, CitriValue>,
  extraArgs: CitriValue[] = [],
  sysBridge?: {
    sysBench?: () => number;
    fsRead?: (p: string) => string;
    fsWrite?: (p: string, content: string) => void;
  },
): { nextState: Record<string, CitriValue>; drawOps: CanvasDrawOp[] } {
  const nextState = { ...state };
  const drawOps: CanvasDrawOp[] = [];

  const runFunction = (expr: string, passedExtra: CitriValue[], depth: number) => {
    if (depth > 8) return;
    const callMatch = expr.trim().match(/^([a-zA-Z0-9_]+)(?:\(([^)]*)\))?$/);
    if (!callMatch) return;
    const fnName = callMatch[1];
    const fnDef = program.functions[fnName];
    if (!fnDef) return;

    const rawArgs = callMatch[2]
      ? callMatch[2].split(',').map((a) => evalCitriExpr(a, nextState, {}, sysBridge))
      : passedExtra;

    const locals: Record<string, CitriValue> = {};
    fnDef.params.forEach((p, idx) => {
      locals[p] = rawArgs[idx] ?? 0;
    });

    const execStatement = (stmt: string) => {
      const s = stmt.trim();
      if (s.startsWith('IF ')) {
        const parsed = splitIfThenElse(s);
        if (parsed) {
          const passed = evalCondition(parsed.cond, nextState, locals, sysBridge);
          if (passed) execStatement(parsed.thenBranch);
          else if (parsed.elseBranch) execStatement(parsed.elseBranch);
        }
        return;
      }
      if (s.startsWith('CALL ')) {
        runFunction(s.slice(5).trim(), [], depth + 1);
        return;
      }
      if (s.startsWith('SET ')) {
        const m = s.slice(4).match(/^([a-zA-Z0-9_]+)\s*=\s*(.+)$/);
        if (m) {
          nextState[m[1]] = evalCitriExpr(m[2], nextState, locals, sysBridge);
        }
        return;
      }
      if (s.startsWith('CLEAR ')) {
        const color = String(evalCitriExpr(s.slice(6), nextState, locals, sysBridge));
        drawOps.push({ op: 'CLEAR', color });
        return;
      }
      if (s.startsWith('DRAW_RECT ')) {
        const tok = tokenizeArgs(s.slice(10));
        drawOps.push({
          op: 'RECT',
          x: Number(evalCitriExpr(tok[0], nextState, locals, sysBridge)),
          y: Number(evalCitriExpr(tok[1], nextState, locals, sysBridge)),
          w: Number(evalCitriExpr(tok[2], nextState, locals, sysBridge)),
          h: Number(evalCitriExpr(tok[3], nextState, locals, sysBridge)),
          color: String(evalCitriExpr(tok[4], nextState, locals, sysBridge)),
        });
        return;
      }
      if (s.startsWith('DRAW_CIRCLE ')) {
        const tok = tokenizeArgs(s.slice(12));
        drawOps.push({
          op: 'CIRCLE',
          x: Number(evalCitriExpr(tok[0], nextState, locals, sysBridge)),
          y: Number(evalCitriExpr(tok[1], nextState, locals, sysBridge)),
          r: Number(evalCitriExpr(tok[2], nextState, locals, sysBridge)),
          color: String(evalCitriExpr(tok[3], nextState, locals, sysBridge)),
        });
        return;
      }
      if (s.startsWith('DRAW_TEXT ')) {
        const tok = tokenizeArgs(s.slice(10));
        drawOps.push({
          op: 'TEXT',
          x: Number(evalCitriExpr(tok[0], nextState, locals, sysBridge)),
          y: Number(evalCitriExpr(tok[1], nextState, locals, sysBridge)),
          text: String(evalCitriExpr(tok[2], nextState, locals, sysBridge)),
          color: String(evalCitriExpr(tok[3] ?? '"#F8FAFC"', nextState, locals, sysBridge)),
        });
        return;
      }
      if (s.startsWith('FS_WRITE ')) {
        const tok = tokenizeArgs(s.slice(9));
        const p = String(evalCitriExpr(tok[0], nextState, locals, sysBridge));
        const content = String(evalCitriExpr(tok[1], nextState, locals, sysBridge));
        sysBridge?.fsWrite?.(p, content);
      }
    };

    for (const line of fnDef.body) {
      execStatement(line);
    }
  };

  runFunction(callExpr, extraArgs, 0);
  return { nextState, drawOps };
}

export const POMELONIA_CATALOG: PomeloniaCatalogItem[] = [
  {
    id: 'satsuma-pong',
    fileName: 'satsuma-pong.capp',
    title: 'Satsuma Target 2D',
    category: 'Games',
    author: 'Pomelo Interactive',
    version: '1.2',
    description: 'Hardware-accelerated 2D canvas target game written in CitriLang (.capp).',
    sizeKb: 2.1,
    source: `APP "Satsuma Target 2D"
ICON "gamepad"
CATEGORY "Games"
SIZE 420 410

STATE {
  score = 0
  targetX = 180
  targetY = 100
}

FN init_canvas() {
  CLEAR "#0B1120"
  DRAW_CIRCLE targetX targetY 22 "#F59E0B"
  DRAW_TEXT 16 24 "Click inside the arena to score 2D blits" "#94A3B8"
}

FN hit(x, y) {
  SET score = score + 10
  SET targetX = x
  SET targetY = y
  CLEAR "#0B1120"
  DRAW_CIRCLE targetX targetY 22 "#EA580C"
  DRAW_CIRCLE targetX targetY 10 "#FDE68A"
  DRAW_TEXT 16 24 "Target Hit! Score updated." "#10B981"
}

FN reset_game() {
  SET score = 0
  CLEAR "#0B1120"
  DRAW_CIRCLE 180 100 22 "#F59E0B"
}

UI {
  DISPLAY state.score
  CANVAS 380 210 ON_CLICK hit
  ROW {
    BUTTON "Reset Score" -> reset_game()
  }
}
`,
  },
  {
    id: 'manduck-notes',
    fileName: 'manduck-notes.capp',
    title: 'Manduck Scratchpad',
    category: 'Productivity',
    author: 'Tottorial Labs',
    version: '1.0',
    description: 'Persistent M-Disk note pad saving directly to /home/citrus/scratchpad.txt.',
    sizeKb: 1.4,
    source: `APP "Manduck Scratchpad"
ICON "file-text"
CATEGORY "Productivity"
SIZE 400 340

STATE {
  note = "Notes saved straight to M-Disk"
  status = "Ready"
}

FN save_note() {
  FS_WRITE "/home/citrus/scratchpad.txt" note
  SET status = "Saved to /home/citrus/scratchpad.txt"
}

FN load_note() {
  SET note = FS_READ("/home/citrus/scratchpad.txt")
  SET status = "Loaded from M-Disk"
}

UI {
  TEXT "Write a quick note to M-Disk storage:"
  INPUT note "Enter note text..."
  ROW {
    BUTTON "Save to M-Disk" -> save_note()
    BUTTON "Reload" -> load_note()
  }
  TEXT state.status
}
`,
  },
  {
    id: 'calamansi-timer',
    fileName: 'calamansi-timer.capp',
    title: 'Calamansi Focus Counter',
    category: 'Utilities',
    author: 'Citrus Foundry',
    version: '2.0',
    description: 'Clean interval & cycle counter app compiled to CitriLang bytecode.',
    sizeKb: 1.1,
    source: `APP "Calamansi Focus Counter"
ICON "clock"
CATEGORY "Utilities"
SIZE 340 310

STATE {
  minutes = 25
  sessions = 0
}

FN add_five() {
  SET minutes = minutes + 5
}

FN sub_five() {
  IF minutes > 5 THEN SET minutes = minutes - 5
}

FN complete_session() {
  SET sessions = sessions + 1
}

UI {
  TEXT "Focus Duration (minutes)"
  DISPLAY state.minutes
  ROW {
    BUTTON "-5 min" -> sub_five()
    BUTTON "+5 min" -> add_five()
    BUTTON "Log Session" -> complete_session()
  }
  TEXT "Completed Sessions: " + state.sessions
}
`,
  },
  {
    id: 'sclemel-probe',
    fileName: 'sclemel-probe.capp',
    title: 'SClemel Syscall Lab',
    category: 'System',
    author: 'SClemel Core Team',
    version: '3.8',
    description: 'Interactive WebAssembly kernel benchmark and 2D VRAM diagnostic utility.',
    sizeKb: 1.8,
    source: `APP "SClemel Syscall Lab"
ICON "activity"
CATEGORY "System"
SIZE 400 360

STATE {
  lastBench = 0
  note = "Tap Run Diagnostic to invoke SClemel WASM"
}

FN run_diag() {
  SET lastBench = SYS_BENCH()
  SET note = "WASM Linear Memory & Kisapu ALU nominal"
  CLEAR "#090D16"
  DRAW_RECT 20 20 320 40 "#1E293B"
  DRAW_RECT 20 20 245 40 "#10B981"
  DRAW_TEXT 28 45 "SClemel WASM Syscall Verified" "#090D16"
}

UI {
  TEXT state.note
  DISPLAY state.lastBench
  CANVAS 360 110 ON_CLICK run_diag
  ROW {
    BUTTON "Run Diagnostic" -> run_diag()
  }
}
`,
  },
];
