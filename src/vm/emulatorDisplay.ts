export type CursorHoverKind = 'default' | 'pointer' | 'text' | 'grab' | 'crosshair';

export interface CursorTargetSignals {
  tagName: string;
  inputType?: string;
  role?: string | null;
  isDragHandle?: boolean;
  isClickable?: boolean;
  isCanvas?: boolean;
}

export function classifyCursorHoverTarget(signals: CursorTargetSignals): CursorHoverKind {
  const tag = signals.tagName.toLowerCase();
  if (signals.isDragHandle) {
    return 'grab';
  }
  if (
    tag === 'textarea' ||
    (tag === 'input' &&
      !['range', 'button', 'submit', 'checkbox', 'radio', 'reset'].includes(
        (signals.inputType || 'text').toLowerCase(),
      ))
  ) {
    return 'text';
  }
  if (signals.isCanvas || tag === 'canvas') {
    return 'crosshair';
  }
  if (
    tag === 'button' ||
    tag === 'a' ||
    tag === 'select' ||
    tag === 'input' ||
    signals.role === 'button' ||
    signals.role === 'menuitem' ||
    signals.role === 'tab' ||
    signals.isClickable
  ) {
    return 'pointer';
  }
  return 'default';
}

export interface WebGlPaletteUniforms {
  baseColor: [number, number, number];
  midColor: [number, number, number];
  accentColor: [number, number, number];
  gridStrength: number;
}

export function getUbuntuYaruUniformPalette(wallpaperId: string): WebGlPaletteUniforms {
  if (wallpaperId === 'obsidian-grid') {
    return {
      baseColor: [0.09, 0.095, 0.11],
      midColor: [0.16, 0.17, 0.2],
      accentColor: [0.914, 0.329, 0.125], // Ubuntu Yaru Orange #E95420
      gridStrength: 0.24,
    };
  }
  if (wallpaperId === 'satsuma-gradient') {
    return {
      baseColor: [0.14, 0.03, 0.11],
      midColor: [0.35, 0.09, 0.25],
      accentColor: [0.95, 0.43, 0.24],
      gridStrength: 0.08,
    };
  }
  // Default: Canonical Ubuntu Aubergine + Yaru Orange
  return {
    baseColor: [0.173, 0.0, 0.118], // #2C001E
    midColor: [0.467, 0.129, 0.435], // #77216F
    accentColor: [0.914, 0.329, 0.125], // #E95420
    gridStrength: 0.1,
  };
}
