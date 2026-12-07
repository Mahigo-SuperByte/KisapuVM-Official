import React, { useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX, Play, Radio } from 'lucide-react';
import type { YuzAudApu } from '../../vm/yuzAudApu';

interface YuzAudMixerAppProps {
  apu: YuzAudApu;
  apuVersion: number;
  onApuChange: () => void;
}

export const YuzAudMixerApp: React.FC<YuzAudMixerAppProps> = ({
  apu,
  apuVersion: _apuVersion,
  onApuChange,
}) => {
  const scopeRef = useRef<HTMLCanvasElement | null>(null);
  const [phase, setPhase] = useState(0);

  useEffect(() => {
    const id = window.setInterval(() => {
      setPhase((p) => p + 0.35);
    }, 80);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const canvas = scopeRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.fillStyle = '#141416';
    ctx.fillRect(0, 0, w, h);

    // Center axis
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, h / 2);
    ctx.stroke();

    const samples = apu.sampleWaveform(96, phase);
    ctx.strokeStyle = apu.muted ? '#71717A' : '#E95420';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < samples.length; i++) {
      const x = (i / (samples.length - 1)) * w;
      const y = h / 2 - samples[i] * (h * 0.4);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }, [apu, phase, _apuVersion]);

  const playArpeggio = () => {
    const notes = [440, 554.37, 659.25, 880];
    notes.forEach((hz, idx) => {
      window.setTimeout(() => {
        apu.playTone(2, hz, 130, `YuzAUD Arpeggio ${Math.round(hz)} Hz`);
        onApuChange();
      }, idx * 95);
    });
  };

  return (
    <div className="flex flex-col h-full bg-[#202024] text-stone-100 p-3 space-y-2.5 overflow-y-auto">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2">
        <div>
          <h3 className="text-sm font-semibold text-white flex items-center gap-2">
            <Radio className="w-4 h-4 text-[#E95420]" />
            YuzAUD (UzAud) 4-Channel APU
          </h3>
          <p className="text-[11px] text-stone-400 font-mono tabular-nums">
            {apu.sampleRate} Hz · {apu.notesPlayed} events · {apu.lastEvent}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              apu.muted = !apu.muted;
              onApuChange();
            }}
            className={`px-3 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 border cursor-pointer ${
              apu.muted
                ? 'bg-red-950/50 border-red-700/60 text-red-200'
                : 'bg-[#2C2C32] hover:bg-[#383840] border-white/15 text-stone-200'
            }`}
          >
            {apu.muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
            {apu.muted ? 'Muted' : 'Audio On'}
          </button>
        </div>
      </div>

      {/* Oscilloscope */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-xs text-stone-400">
          <span>Live YuzAUD PCM Waveform</span>
          <label className="flex items-center gap-2 font-mono tabular-nums">
            <span>Master: {Math.round(apu.masterVolume * 100)}%</span>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(apu.masterVolume * 100)}
              aria-label="YuzAUD master volume"
              onChange={(e) => {
                apu.masterVolume = Number(e.target.value) / 100;
                onApuChange();
              }}
              className="w-24 accent-[#E95420] cursor-pointer"
            />
          </label>
        </div>
        <canvas
          ref={scopeRef}
          width={560}
          height={68}
          data-testid="yuzaud-scope-canvas"
          className="w-full h-16 rounded-md border border-white/10 bg-[#141416]"
        />
      </div>

      {/* Quick Sound Presets */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => {
            apu.playBiosBeep();
            onApuChange();
          }}
          className="px-2.5 py-1.5 bg-[#E95420] hover:bg-[#F26D3D] text-white font-semibold rounded-md text-xs cursor-pointer"
        >
          BIOS POST Beep
        </button>
        <button
          type="button"
          onClick={() => {
            apu.playMosambiChime();
            onApuChange();
          }}
          className="px-2.5 py-1.5 bg-[#2C2C32] hover:bg-[#383840] border border-white/10 rounded-md text-xs cursor-pointer"
        >
          Mosambi Boot Chime
        </button>
        <button
          type="button"
          onClick={playArpeggio}
          className="px-2.5 py-1.5 bg-[#2C2C32] hover:bg-[#383840] border border-white/10 rounded-md text-xs cursor-pointer"
        >
          Yuzu Arpeggio
        </button>
        <button
          type="button"
          onClick={() => {
            apu.playDiskSeek();
            onApuChange();
          }}
          className="px-2.5 py-1.5 bg-[#2C2C32] hover:bg-[#383840] border border-white/10 rounded-md text-xs cursor-pointer"
        >
          M-Disk Seek Burst
        </button>
      </div>

      {/* 4 Hardware Channels */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {apu.channels.map((ch) => (
          <div
            key={ch.id}
            className="p-2.5 bg-[#28282D] border border-white/10 rounded-lg space-y-2 text-xs"
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="font-semibold text-white">{ch.name}</div>
                <div className="text-[11px] font-mono text-slate-400">
                  {ch.waveform.toUpperCase()} · {Math.round(ch.freqHz)} Hz
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    apu.toggleChannelMute(ch.id);
                    onApuChange();
                  }}
                  className={`px-2 py-1 rounded text-[11px] border cursor-pointer ${
                    ch.muted
                      ? 'bg-red-950/50 border-red-800 text-red-300'
                      : 'bg-slate-800 border-slate-700 text-slate-300'
                  }`}
                >
                  {ch.muted ? 'Muted' : 'Mute'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    apu.playTone(ch.id, ch.freqHz, 180);
                    onApuChange();
                  }}
                  aria-label={`Play ${ch.name}`}
                  className="px-2 py-1 bg-[#E95420] hover:bg-[#F26D3D] text-white font-semibold rounded text-[11px] inline-flex items-center gap-1 cursor-pointer"
                >
                  <Play className="w-3 h-3" />
                  Test
                </button>
              </div>
            </div>

            <div className="space-y-1">
              <label className="flex items-center justify-between text-[11px] text-stone-400 font-mono tabular-nums">
                <span>Freq</span>
                <input
                  type="range"
                  min={80}
                  max={2000}
                  value={Math.round(ch.freqHz)}
                  aria-label={`${ch.name} frequency`}
                  onChange={(e) => {
                    apu.setChannelFreq(ch.id, Number(e.target.value));
                    onApuChange();
                  }}
                  className="w-32 accent-[#E95420] cursor-pointer"
                />
              </label>
              <label className="flex items-center justify-between text-[11px] text-stone-400 font-mono tabular-nums">
                <span>Gain</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(ch.gain * 100)}
                  aria-label={`${ch.name} gain`}
                  onChange={(e) => {
                    apu.setChannelGain(ch.id, Number(e.target.value) / 100);
                    onApuChange();
                  }}
                  className="w-32 accent-[#E95420] cursor-pointer"
                />
              </label>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
