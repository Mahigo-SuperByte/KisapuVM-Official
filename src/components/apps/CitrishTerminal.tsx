import React, { useEffect, useRef, useState } from 'react';

export interface TerminalLine {
  id: number;
  kind: 'prompt' | 'output';
  text: string;
}

interface CitrishTerminalProps {
  cwd: string;
  username?: string;
  onExecute: (cmd: string) => Promise<{ output: string; clearScreen?: boolean }>;
}

export const CitrishTerminal: React.FC<CitrishTerminalProps> = ({
  cwd,
  username = 'citruser',
  onExecute,
}) => {
  const [lines, setLines] = useState<TerminalLine[]>([
    {
      id: 1,
      kind: 'output',
      text: 'Calamansish / Citrish (csh) v2.4 — MosambiOS Linux on Kisapu x86-KS\nType "help" for commands, or try "lscpu", "uname -a", "pomelonia list".',
    },
  ]);
  const [input, setInput] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const [histIdx, setHistIdx] = useState(-1);
  const [useUnifont, setUseUnifont] = useState(true);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const seqRef = useRef(2);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [lines]);

  const runCmd = async (raw: string) => {
    const cmd = raw.trim();
    const promptLine: TerminalLine = {
      id: seqRef.current++,
      kind: 'prompt',
      text: `${username}@mosambi:${cwd}$ ${cmd}`,
    };

    if (!cmd) {
      setLines((prev) => [...prev, promptLine]);
      return;
    }

    setHistory((prev) => [cmd, ...prev].slice(0, 50));
    setHistIdx(-1);

    const res = await onExecute(cmd);
    if (res.clearScreen) {
      setLines([]);
      return;
    }

    const nextLines: TerminalLine[] = [promptLine];
    if (res.output) {
      nextLines.push({
        id: seqRef.current++,
        kind: 'output',
        text: res.output,
      });
    }
    setLines((prev) => [...prev, ...nextLines]);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const current = input;
    setInput('');
    await runCmd(current);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      const nextIdx = Math.min(history.length - 1, histIdx + 1);
      if (history[nextIdx] !== undefined) {
        setHistIdx(nextIdx);
        setInput(history[nextIdx]);
      }
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      const nextIdx = histIdx - 1;
      if (nextIdx < 0) {
        setHistIdx(-1);
        setInput('');
      } else if (history[nextIdx] !== undefined) {
        setHistIdx(nextIdx);
        setInput(history[nextIdx]);
      }
    }
  };

  const quickCmds = ['lscpu', 'uname -a', 'ls /apps', 'ps', 'pomelonia list'];

  return (
    <div className="flex flex-col h-full bg-[#300A24] text-stone-100">
      <div className="flex items-center justify-between gap-2 px-3 py-1.5 bg-[#23081A] border-b border-white/10 text-xs">
        <div className="flex items-center gap-1.5 overflow-x-auto">
          {quickCmds.map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => runCmd(q)}
              className="px-2 py-0.5 bg-white/10 hover:bg-white/20 text-stone-200 rounded text-[11px] whitespace-nowrap shrink-0 cursor-pointer"
            >
              {q}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => setUseUnifont((v) => !v)}
          className="px-2 py-0.5 text-[11px] text-[#F68E68] hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
        >
          Font: {useUnifont ? 'GNU Unifont' : 'IBM Plex Mono'}
        </button>
      </div>

      <div
        className={`flex-1 overflow-y-auto p-3 space-y-1.5 text-xs leading-relaxed ${
          useUnifont ? 'font-unifont' : 'font-mono'
        }`}
      >
        {lines.map((line) => (
          <pre
            key={line.id}
            className={`whitespace-pre-wrap break-words ${
              line.kind === 'prompt' ? 'text-[#8AE234]' : 'text-stone-100'
            }`}
          >
            {line.text}
          </pre>
        ))}
        <div ref={bottomRef} />
      </div>

      <form
        onSubmit={handleSubmit}
        className={`flex items-center gap-2 px-3 py-2 bg-[#25071B] border-t border-white/10 text-xs ${
          useUnifont ? 'font-unifont' : 'font-mono'
        }`}
      >
        <span className="text-[#8AE234] whitespace-nowrap shrink-0 font-semibold">
          {username}@mosambi:{cwd}$
        </span>
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Enter csh command..."
          aria-label="Citrish shell command"
          autoFocus
          className="flex-1 bg-transparent text-white focus:outline-none"
        />
        <button
          type="submit"
          className="px-2.5 py-1 bg-[#E95420] hover:bg-[#F26D3D] text-white font-semibold rounded text-[11px] whitespace-nowrap shrink-0 cursor-pointer"
        >
          Run
        </button>
      </form>
    </div>
  );
};
