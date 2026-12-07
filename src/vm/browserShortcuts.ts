// Pure keyboard shortcut classifier for Mandarin Browser

export type BrowserShortcutCommand = 'selectAll' | 'copy' | 'cut' | 'undo' | 'redo';

export type BrowserShortcutAction =
  | { kind: 'focus-address' }
  | { kind: 'reload' }
  | { kind: 'back' }
  | { kind: 'forward' }
  | { kind: 'paste' }
  | { kind: 'puppeteer-shortcut'; shortcut: BrowserShortcutCommand }
  | { kind: 'puppeteer-key'; key: string }
  | { kind: 'ignore' };

export interface BrowserKeyLike {
  key: string;
  code?: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
}

export function classifyBrowserKeyEvent(e: BrowserKeyLike): BrowserShortcutAction {
  const mod = Boolean(e.ctrlKey || e.metaKey);
  const alt = Boolean(e.altKey);
  const shift = Boolean(e.shiftKey);
  const lower = (e.key || '').toLowerCase();

  // Alt navigation shortcuts
  if (alt && !mod) {
    if (e.key === 'ArrowLeft') return { kind: 'back' };
    if (e.key === 'ArrowRight') return { kind: 'forward' };
  }

  // F5 reload
  if (e.key === 'F5' && !mod && !alt) {
    return { kind: 'reload' };
  }

  // Ignore bare modifier presses so chords aren't polluted
  if (['Control', 'Meta', 'Alt', 'Shift'].includes(e.key)) {
    return { kind: 'ignore' };
  }

  if (mod && !alt) {
    if (lower === 'l') return { kind: 'focus-address' };
    if (lower === 'r') return { kind: 'reload' };
    if (lower === 'a') return { kind: 'puppeteer-shortcut', shortcut: 'selectAll' };
    if (lower === 'c') return { kind: 'puppeteer-shortcut', shortcut: 'copy' };
    if (lower === 'x') return { kind: 'puppeteer-shortcut', shortcut: 'cut' };
    if (lower === 'v') return { kind: 'paste' };
    if (lower === 'z') {
      return { kind: 'puppeteer-shortcut', shortcut: shift ? 'redo' : 'undo' };
    }
    if (lower === 'y') {
      return { kind: 'puppeteer-shortcut', shortcut: 'redo' };
    }
  }

  const mappedKey = e.key === ' ' ? 'Space' : e.key;
  if (!mappedKey) return { kind: 'ignore' };
  return { kind: 'puppeteer-key', key: mappedKey };
}
