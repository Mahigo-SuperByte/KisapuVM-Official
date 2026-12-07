import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  evalCitriExpr,
  executeCitriFnCall,
  parseCitriApp,
  type CanvasDrawOp,
  type CitriUiNode,
  type CitriValue,
} from '../../vm/citriLang';

interface CitriAppRunnerProps {
  source: string;
  onSysBench: () => number;
  onFsRead: (path: string) => string;
  onFsWrite: (path: string, content: string) => void;
}

export const CitriAppRunner: React.FC<CitriAppRunnerProps> = ({
  source,
  onSysBench,
  onFsRead,
  onFsWrite,
}) => {
  const program = useMemo(() => parseCitriApp(source), [source]);
  const [state, setState] = useState<Record<string, CitriValue>>(() => ({
    ...program.initialState,
  }));
  const [drawHistory, setDrawHistory] = useState<CanvasDrawOp[]>([]);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const sysBridgeRef = useRef({
    sysBench: onSysBench,
    fsRead: onFsRead,
    fsWrite: onFsWrite,
  });
  sysBridgeRef.current = {
    sysBench: onSysBench,
    fsRead: onFsRead,
    fsWrite: onFsWrite,
  };

  // Reset state and invoke init_canvas ONLY when the parsed program changes
  useEffect(() => {
    let next = { ...program.initialState };
    let ops: CanvasDrawOp[] = [];
    if (program.functions.init_canvas) {
      const res = executeCitriFnCall(program, 'init_canvas()', next, [], sysBridgeRef.current);
      next = res.nextState;
      ops = res.drawOps;
    }
    setState(next);
    setDrawHistory(ops);
  }, [program]);

  // Replay hardware-accelerated 2D canvas draw ops
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (drawHistory.length === 0) {
      ctx.fillStyle = '#0F172A';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }

    for (const op of drawHistory) {
      if (op.op === 'CLEAR') {
        ctx.fillStyle = op.color || '#0F172A';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      } else if (op.op === 'RECT') {
        ctx.fillStyle = op.color || '#F59E0B';
        ctx.fillRect(op.x, op.y, op.w, op.h);
      } else if (op.op === 'CIRCLE') {
        ctx.fillStyle = op.color || '#F59E0B';
        ctx.beginPath();
        ctx.arc(op.x, op.y, Math.max(2, op.r), 0, Math.PI * 2);
        ctx.fill();
      } else if (op.op === 'TEXT') {
        ctx.fillStyle = op.color || '#F8FAFC';
        ctx.font = '13px "IBM Plex Mono", monospace';
        ctx.fillText(op.text, op.x, op.y);
      }
    }
  }, [drawHistory]);

  const invoke = (fnCall: string, extraArgs: CitriValue[] = []) => {
    const res = executeCitriFnCall(program, fnCall, state, extraArgs, sysBridgeRef.current);
    setState(res.nextState);
    if (res.drawOps.length > 0) {
      const hasClear = res.drawOps.some((d) => d.op === 'CLEAR');
      setDrawHistory((prev) => (hasClear ? res.drawOps : [...prev, ...res.drawOps]));
    }
  };

  const handleContainerKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
      return;
    }
    if (!program.functions.digit) return;

    if (/^[0-9]$/.test(e.key)) {
      e.preventDefault();
      invoke(`digit("${e.key}")`);
    } else if (e.key === '.' && program.functions.dot) {
      e.preventDefault();
      invoke('dot()');
    } else if ((e.key === '+' || e.key === '-' || e.key === '*' || e.key === '/') && program.functions.set_op) {
      e.preventDefault();
      invoke(`set_op("${e.key}")`);
    } else if ((e.key === 'Enter' || e.key === '=') && program.functions.equals) {
      e.preventDefault();
      invoke('equals()');
    } else if (e.key === 'Backspace' && program.functions.backspace) {
      e.preventDefault();
      invoke('backspace()');
    } else if ((e.key === 'Escape' || e.key === 'c' || e.key === 'C') && program.functions.clear_all) {
      e.preventDefault();
      invoke('clear_all()');
    }
  };

  const renderNode = (node: CitriUiNode, idx: number): React.ReactNode => {
    switch (node.type) {
      case 'TEXT':
        return (
          <p key={idx} className="text-xs text-stone-300 leading-relaxed">
            {String(evalCitriExpr(node.expr, state, {}, sysBridgeRef.current))}
          </p>
        );
      case 'DISPLAY':
        return (
          <div
            key={idx}
            data-testid="capp-display"
            className="w-full px-3 py-2.5 bg-[#161618] border border-white/15 rounded-md text-right font-mono text-xl text-[#F68E68] tabular-nums"
          >
            {String(evalCitriExpr(node.expr, state, {}, sysBridgeRef.current))}
          </div>
        );
      case 'INPUT':
        return (
          <input
            key={idx}
            type="text"
            value={String(state[node.stateVar] ?? '')}
            placeholder={node.placeholder ?? ''}
            aria-label={node.stateVar}
            onChange={(e) =>
              setState((prev) => ({
                ...prev,
                [node.stateVar]: e.target.value,
              }))
            }
            className="w-full px-3 py-2 bg-[#161618] border border-white/15 rounded-md text-xs text-stone-100 focus:outline-none focus:border-[#E95420]"
          />
        );
      case 'BUTTON':
        return (
          <button
            key={idx}
            type="button"
            onClick={() => invoke(node.fnCall)}
            className="flex-1 px-3 py-2 bg-[#2C2C32] hover:bg-[#383840] active:bg-[#E95420] active:text-white border border-white/10 rounded-md text-xs font-medium text-stone-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {node.label}
          </button>
        );
      case 'ROW':
        return (
          <div key={idx} className="flex items-center gap-2 w-full">
            {node.children.map((c, ci) => renderNode(c, ci))}
          </div>
        );
      case 'CANVAS':
        return (
          <canvas
            key={idx}
            ref={canvasRef}
            width={node.width}
            height={node.height}
            onClick={(e) => {
              if (!node.onClickFn) return;
              const rect = e.currentTarget.getBoundingClientRect();
              const x = Math.round(((e.clientX - rect.left) / rect.width) * node.width);
              const y = Math.round(((e.clientY - rect.top) / rect.height) * node.height);
              invoke(node.onClickFn, [x, y]);
            }}
            className="w-full rounded-md border border-white/15 bg-[#141416] cursor-crosshair"
            style={{ maxHeight: `${node.height}px` }}
          />
        );
      default:
        return null;
    }
  };

  return (
    <div
      tabIndex={0}
      onKeyDown={handleContainerKeyDown}
      data-testid="citri-app-runner"
      className="p-4 space-y-3 bg-[#202024] text-stone-100 h-full overflow-y-auto focus:outline-none"
    >
      <div className="flex items-center justify-between text-[11px] text-stone-400 border-b border-white/10 pb-2">
        <span>{program.title}</span>
        <span>
          {program.category} · CitriLang (.capp)
        </span>
      </div>
      <div className="space-y-2.5">{program.ui.map((n, i) => renderNode(n, i))}</div>
    </div>
  );
};
