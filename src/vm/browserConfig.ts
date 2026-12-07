import {
  DEFAULT_BROWSER_PERMISSIONS,
  type BrowserPermissionsMap,
} from './browserCapabilities';

export type BrowserNetworkProfileId = 'fast-4g' | 'unthrottled' | 'slow-3g' | 'offline';

export interface BrowserNetworkProfile {
  id: BrowserNetworkProfileId;
  label: string;
  offline: boolean;
  downloadThroughput: number;
  uploadThroughput: number;
  latency: number;
}

export interface BrowserEngineConfig {
  networkProfile: BrowserNetworkProfileId;
  hardwareAcceleration: boolean;
  graphicsAcceleration: boolean;
  audioEnabled: boolean;
  permissions: BrowserPermissionsMap;
}

export interface BrowserBookmark {
  id: string;
  label: string;
  url: string;
  kind: 'portal' | 'game' | 'web';
}

export const DEFAULT_BROWSER_CONFIG: BrowserEngineConfig = {
  networkProfile: 'fast-4g',
  hardwareAcceleration: true,
  graphicsAcceleration: true,
  audioEnabled: true,
  permissions: { ...DEFAULT_BROWSER_PERMISSIONS },
};

export const BROWSER_NETWORK_PROFILES: Record<BrowserNetworkProfileId, BrowserNetworkProfile> = {
  'fast-4g': {
    id: 'fast-4g',
    label: 'Fast 4G',
    offline: false,
    downloadThroughput: (4 * 1024 * 1024) / 8, // 4 Mbps
    uploadThroughput: (3 * 1024 * 1024) / 8, // 3 Mbps
    latency: 20,
  },
  unthrottled: {
    id: 'unthrottled',
    label: 'Unthrottled',
    offline: false,
    downloadThroughput: -1,
    uploadThroughput: -1,
    latency: 0,
  },
  'slow-3g': {
    id: 'slow-3g',
    label: 'Slow 3G',
    offline: false,
    downloadThroughput: (500 * 1024) / 8,
    uploadThroughput: (250 * 1024) / 8,
    latency: 400,
  },
  offline: {
    id: 'offline',
    label: 'Offline',
    offline: true,
    downloadThroughput: 0,
    uploadThroughput: 0,
    latency: 0,
  },
};

export const BROWSER_BOOKMARKS: BrowserBookmark[] = [
  { id: 'portal', label: 'Mosambi Portal', url: 'portal://home', kind: 'portal' },
  { id: 'bing', label: 'Bing Search', url: 'https://www.bing.com', kind: 'web' },
  { id: 'citrus-runner', label: 'Citrus Runner', url: 'portal://games/citrus-runner', kind: 'game' },
  { id: 'webgl-orbit', label: 'WebGL Orbit', url: 'portal://games/webgl-orbit', kind: 'game' },
  { id: 'wikipedia', label: 'Wikipedia', url: 'https://en.wikipedia.org/wiki/Ubuntu', kind: 'web' },
  { id: 'example', label: 'Example.com', url: 'https://example.com', kind: 'web' },
  { id: 'hn', label: 'Hacker News', url: 'https://news.ycombinator.com', kind: 'web' },
];

export function buildChromiumLaunchArgs(
  config: Pick<BrowserEngineConfig, 'hardwareAcceleration' | 'graphicsAcceleration' | 'audioEnabled'> & {
    permissions?: BrowserPermissionsMap;
  },
): string[] {
  const args = [
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--disable-dev-shm-usage',
    '--no-first-run',
    '--no-default-browser-check',
    '--use-fake-device-for-media-stream',
  ];

  const perms = config.permissions ?? DEFAULT_BROWSER_PERMISSIONS;
  if (perms.microphone === 'allow' || perms.camera === 'allow') {
    args.push('--use-fake-ui-for-media-stream');
  }

  if (config.audioEnabled) {
    args.push('--autoplay-policy=no-user-gesture-required');
  } else {
    args.push('--mute-audio');
  }

  if (config.hardwareAcceleration) {
    args.push('--ignore-gpu-blocklist', '--enable-gpu-rasterization', '--enable-zero-copy');
  } else {
    args.push('--disable-gpu', '--disable-gpu-compositing');
  }

  if (config.graphicsAcceleration) {
    args.push(
      '--enable-webgl',
      '--enable-accelerated-2d-canvas',
      '--use-gl=angle',
      '--use-angle=swiftshader-webgl',
      '--enable-unsafe-swiftshader',
      '--disable-gpu-vsync',
    );
  }

  return args;
}

export function normalizeBrowserUrl(
  rawUrl: string,
  portalOrigin: string,
): { ok: true; url: string; displayUrl: string } | { ok: false; error: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { ok: false, error: 'Please enter a URL or choose a bookmark.' };
  }

  if (trimmed === 'portal://home' || trimmed === 'portal://') {
    return {
      ok: true,
      url: `${portalOrigin}/portal`,
      displayUrl: 'portal://home',
    };
  }
  if (trimmed.startsWith('portal://')) {
    const sub = trimmed.slice('portal://'.length).replace(/^\/+/, '');
    if (sub === 'games/citrus-runner' || sub === 'games/webgl-orbit') {
      return {
        ok: true,
        url: `${portalOrigin}/portal/${sub}`,
        displayUrl: trimmed,
      };
    }
    return {
      ok: true,
      url: `${portalOrigin}/portal`,
      displayUrl: 'portal://home',
    };
  }

  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('file:') ||
    lower.startsWith('javascript:') ||
    lower.startsWith('data:') ||
    lower.startsWith('chrome:') ||
    lower.startsWith('about:')
  ) {
    return { ok: false, error: 'Unsupported URL scheme. Use http://, https://, or portal://.' };
  }

  const looksLikeSearchQuery =
    !/^https?:\/\//i.test(trimmed) &&
    (/\s/.test(trimmed) || (!trimmed.includes('.') && !trimmed.startsWith('localhost')));

  if (looksLikeSearchQuery) {
    const searchUrl = `https://www.bing.com/search?q=${encodeURIComponent(trimmed)}`;
    return { ok: true, url: searchUrl, displayUrl: searchUrl };
  }

  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { ok: false, error: 'Only HTTP and HTTPS protocols are permitted.' };
    }
    // Map localhost portal back to clean portal:// display URL if applicable
    let displayUrl = parsed.toString();
    if (parsed.origin === portalOrigin && parsed.pathname.startsWith('/portal')) {
      const rest = parsed.pathname.slice('/portal'.length).replace(/^\/+/, '');
      displayUrl = rest ? `portal://${rest}` : 'portal://home';
    }
    return { ok: true, url: parsed.toString(), displayUrl };
  } catch {
    return { ok: false, error: 'Invalid URL format.' };
  }
}
