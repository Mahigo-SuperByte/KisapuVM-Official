import React, { useEffect, useRef, useState } from 'react';
import { KISAPU_VRAM_HEIGHT, KISAPU_VRAM_WIDTH } from '../vm/kisapuCpu';
import { getUbuntuYaruUniformPalette } from '../vm/emulatorDisplay';

interface WebGLEmulatorScreenProps {
  mode: 'desktop' | 'vram';
  wallpaperId: string;
  vram?: Uint8Array | Uint8ClampedArray;
  vramVersion?: number;
  pointerNormX?: number;
  pointerNormY?: number;
  hoverIntensity?: number;
  clickPulseAt?: number;
  className?: string;
}

const VERTEX_SHADER_SRC = `
  attribute vec2 a_pos;
  varying vec2 v_uv;
  void main() {
    v_uv = a_pos * 0.5 + 0.5;
    gl_Position = vec4(a_pos, 0.0, 1.0);
  }
`;

const FRAGMENT_SHADER_SRC = `
  precision mediump float;
  varying vec2 v_uv;

  uniform float u_time;
  uniform vec2 u_res;
  uniform vec2 u_mouse;
  uniform float u_hover;
  uniform float u_pulse;
  uniform float u_mode; // 0.0 = desktop shader, 1.0 = vram texture
  uniform float u_grid;
  uniform vec3 u_baseColor;
  uniform vec3 u_midColor;
  uniform vec3 u_accentColor;
  uniform sampler2D u_vramTex;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  void main() {
    if (u_mode > 0.5) {
      vec2 texUv = vec2(v_uv.x, 1.0 - v_uv.y);
      vec4 texel = texture2D(u_vramTex, texUv);
      // Subtle phosphor scanline over 320x200 hardware framebuffer
      float scan = 0.94 + 0.06 * sin(v_uv.y * 400.0 + u_time * 2.0);
      gl_FragColor = vec4(texel.rgb * scan, 1.0);
      return;
    }

    vec2 aspect = vec2(u_res.x / max(1.0, u_res.y), 1.0);
    vec2 p = v_uv * aspect;
    vec2 m = vec2(u_mouse.x, 1.0 - u_mouse.y) * aspect;

    // Ubuntu Yaru layered aubergine -> plum -> warm horizon gradient
    float diag = clamp(v_uv.x * 0.55 + (1.0 - v_uv.y) * 0.65, 0.0, 1.0);
    vec3 col = mix(u_baseColor, u_midColor, smoothstep(0.08, 0.88, diag));

    // Smooth organic geometric contour ribbons
    float n1 = noise(p * 2.4 + vec2(u_time * 0.09, -u_time * 0.06));
    float n2 = noise(p * 4.8 - vec2(u_time * 0.07, u_time * 0.05));
    float ribbon = sin((p.x * 2.2 + p.y * 1.4 + n1 * 1.35) * 3.14159);
    float contour = smoothstep(0.86, 0.99, abs(ribbon));
    col = mix(col, u_accentColor, contour * 0.22);
    col += u_midColor * (n2 * 0.11);

    // Warm Yaru horizon arc
    float horizon = exp(-length(p - vec2(aspect.x * 0.78, 0.28)) * 1.75);
    col += u_accentColor * horizon * 0.32;

    // Subtle precision grid for developer/workstation theme
    if (u_grid > 0.01) {
      vec2 g = abs(fract(v_uv * vec2(24.0, 14.0) - 0.5) - 0.5) / 0.03;
      float line = 1.0 - min(min(g.x, g.y), 1.0);
      col += u_accentColor * line * u_grid * 0.35;
    }

    // Interactive 2D WebGL cursor aura & click ripple
    float dMouse = length(p - m);
    float aura = exp(-dMouse * 7.5) * (0.20 + u_hover * 0.28);
    col += u_accentColor * aura;

    if (u_pulse > 0.001) {
      float ringRadius = (1.0 - u_pulse) * 0.28;
      float ring = exp(-abs(dMouse - ringRadius) * 65.0) * u_pulse;
      col += vec3(1.0, 0.65, 0.42) * ring * 0.65;
    }

    // Gentle vignette for window depth
    float vig = smoothstep(1.3, 0.25, length(v_uv - 0.5));
    col *= 0.78 + 0.22 * vig;

    gl_FragColor = vec4(col, 1.0);
  }
`;

function compileShader(gl: WebGLRenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

export const WebGLEmulatorScreen: React.FC<WebGLEmulatorScreenProps> = ({
  mode,
  wallpaperId,
  vram,
  vramVersion = 0,
  pointerNormX = 0.5,
  pointerNormY = 0.5,
  hoverIntensity = 0,
  clickPulseAt = 0,
  className = '',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [webglReady, setWebglReady] = useState(false);

  const propsRef = useRef({
    mode,
    wallpaperId,
    vram,
    vramVersion,
    pointerNormX,
    pointerNormY,
    hoverIntensity,
    clickPulseAt,
  });
  propsRef.current = {
    mode,
    wallpaperId,
    vram,
    vramVersion,
    pointerNormX,
    pointerNormY,
    hoverIntensity,
    clickPulseAt,
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setWebglReady(false);
    };
    const handleContextRestored = () => {
      setWebglReady(true);
    };
    canvas.addEventListener('webglcontextlost', handleContextLost);
    canvas.addEventListener('webglcontextrestored', handleContextRestored);

    const gl =
      (canvas.getContext('webgl2', { antialias: true, powerPreference: 'default' }) as WebGLRenderingContext | null) ||
      (canvas.getContext('webgl', { antialias: true, powerPreference: 'default' }) as WebGLRenderingContext | null);

    if (!gl) {
      setWebglReady(false);
      return () => {
        canvas.removeEventListener('webglcontextlost', handleContextLost);
        canvas.removeEventListener('webglcontextrestored', handleContextRestored);
      };
    }

    const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SRC);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SRC);
    if (!vs || !fs) {
      setWebglReady(false);
      return;
    }

    const program = gl.createProgram();
    if (!program) return;
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      setWebglReady(false);
      return;
    }

    gl.useProgram(program);

    const quadBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW,
    );

    const aPos = gl.getAttribLocation(program, 'a_pos');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    // Hardware VRAM texture for 320x200 2D framebuffer blits
    const vramTexture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, vramTexture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    const emptyVram = new Uint8Array(KISAPU_VRAM_WIDTH * KISAPU_VRAM_HEIGHT * 4);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      KISAPU_VRAM_WIDTH,
      KISAPU_VRAM_HEIGHT,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      emptyVram,
    );

    const uTime = gl.getUniformLocation(program, 'u_time');
    const uRes = gl.getUniformLocation(program, 'u_res');
    const uMouse = gl.getUniformLocation(program, 'u_mouse');
    const uHover = gl.getUniformLocation(program, 'u_hover');
    const uPulse = gl.getUniformLocation(program, 'u_pulse');
    const uMode = gl.getUniformLocation(program, 'u_mode');
    const uGrid = gl.getUniformLocation(program, 'u_grid');
    const uBaseColor = gl.getUniformLocation(program, 'u_baseColor');
    const uMidColor = gl.getUniformLocation(program, 'u_midColor');
    const uAccentColor = gl.getUniformLocation(program, 'u_accentColor');
    const uVramTex = gl.getUniformLocation(program, 'u_vramTex');

    setWebglReady(true);

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let lastVramVer = -1;
    let rafId = 0;
    let lastDraw = 0;
    let disposed = false;
    const startTs = performance.now();

    const renderFrame = (now: number) => {
      if (disposed || gl.isContextLost()) return;
      if (now - lastDraw < 48 && lastDraw !== 0) {
        if (!prefersReduced) rafId = requestAnimationFrame(renderFrame);
        return;
      }
      lastDraw = now;

      const cur = propsRef.current;
      const palette = getUbuntuYaruUniformPalette(cur.wallpaperId);

      // Sync canvas backing size conservatively (capped 1280x720 for SwiftShader friendliness)
      const rect = canvas.getBoundingClientRect();
      const targetW = Math.max(320, Math.min(1280, Math.round(rect.width || 960)));
      const targetH = Math.max(200, Math.min(720, Math.round(rect.height || 540)));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      gl.viewport(0, 0, canvas.width, canvas.height);

      if (cur.mode === 'vram' && cur.vram && cur.vramVersion !== lastVramVer) {
        lastVramVer = cur.vramVersion;
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, vramTexture);
        gl.texSubImage2D(
          gl.TEXTURE_2D,
          0,
          0,
          0,
          KISAPU_VRAM_WIDTH,
          KISAPU_VRAM_HEIGHT,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          cur.vram,
        );
      }

      const elapsedSec = (now - startTs) / 1000;
      const pulseAge = cur.clickPulseAt > 0 ? Math.max(0, 1 - (now - cur.clickPulseAt) / 420) : 0;

      gl.uniform1f(uTime, elapsedSec);
      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.uniform2f(uMouse, cur.pointerNormX, cur.pointerNormY);
      gl.uniform1f(uHover, cur.hoverIntensity);
      gl.uniform1f(uPulse, pulseAge);
      gl.uniform1f(uMode, cur.mode === 'vram' ? 1.0 : 0.0);
      gl.uniform1f(uGrid, palette.gridStrength);
      gl.uniform3fv(uBaseColor, palette.baseColor);
      gl.uniform3fv(uMidColor, palette.midColor);
      gl.uniform3fv(uAccentColor, palette.accentColor);
      gl.uniform1i(uVramTex, 0);

      gl.useProgram(program);
      gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 6);

      if (!prefersReduced && !disposed) {
        rafId = requestAnimationFrame(renderFrame);
      }
    };

    renderFrame(performance.now());

    return () => {
      disposed = true;
      if (rafId) cancelAnimationFrame(rafId);
      canvas.removeEventListener('webglcontextlost', handleContextLost);
      canvas.removeEventListener('webglcontextrestored', handleContextRestored);
      gl.deleteTexture(vramTexture);
      gl.deleteBuffer(quadBuffer);
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
    };
  }, []);

  return (
    <div
      data-testid="webgl-emulator-screen"
      data-webgl-ready={webglReady ? 'true' : 'false'}
      data-webgl-mode={mode}
      className={`${
        /\b(absolute|fixed)\b/.test(className) ? '' : 'relative'
      } overflow-hidden ${className}`}
      style={{
        background:
          wallpaperId === 'obsidian-grid'
            ? 'radial-gradient(circle at 75% 25%, rgba(233,84,32,0.18), transparent 55%), #17181C'
            : 'radial-gradient(circle at 75% 25%, rgba(233,84,32,0.32), transparent 58%), linear-gradient(135deg, #2C001E 0%, #5E1B4B 52%, #1D0B18 100%)',
      }}
    >
      <canvas
        ref={canvasRef}
        data-testid="mosambios-webgl-canvas"
        className="w-full h-full block pointer-events-none"
      />
    </div>
  );
};
