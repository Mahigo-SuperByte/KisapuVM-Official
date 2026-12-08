import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronUp,
  Cpu,
  Download,
  FileText,
  Folder,
  FolderOpen,
  Globe,
  HardDrive,
  Layers,
  Mic,
  RotateCw,
  Shield,
  Upload,
  Video,
  Volume2,
  VolumeX,
  Wifi,
  X,
} from 'lucide-react';
import type { YuzAudApu } from '../../vm/yuzAudApu';
import type { MDiskDevice } from '../../vm/mdiskFs';
import {
  BROWSER_BOOKMARKS,
  BROWSER_NETWORK_PROFILES,
  DEFAULT_BROWSER_CONFIG,
  normalizeBrowserUrl,
  type BrowserEngineConfig,
  type BrowserNetworkProfileId,
} from '../../vm/browserConfig';
import {
  BROWSER_PERMISSION_ITEMS,
  buildDownloadDiskPath,
  decodeMDiskFileForImport,
  DEFAULT_BROWSER_PERMISSIONS,
  formatDownloadedBytesForMDisk,
  sanitizeDownloadFilename,
  type BrowserDownloadRecord,
  type BrowserFileChooserRequest,
  type BrowserImportFilePayload,
  type BrowserPermissionKey,
  type BrowserPermissionSetting,
  type BrowserPermissionsMap,
} from '../../vm/browserCapabilities';
import { classifyBrowserKeyEvent } from '../../vm/browserShortcuts';
import { safeFetchJson } from '../../vm/staticRuntime';
import {
  CITRUS_RUNNER_HTML,
  PORTAL_HOME_HTML,
  WEBGL_ORBIT_HTML,
} from '../../vm/portalTemplates';

export type CefEngineMode = 'cef-native' | 'cef-embedded';

interface BrowserStatePayload {
  connected: boolean;
  launching: boolean;
  engine?: CefEngineMode;
  executablePath: string | null;
  url: string;
  title: string;
  isLoading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  scrollY: number;
  scrollHeight: number;
  viewportWidth: number;
  viewportHeight: number;
  config: BrowserEngineConfig;
  error: string | null;
}

interface PermissionPromptBanner {
  permission: BrowserPermissionKey;
  origin: string;
  url: string;
}

interface ChromiumBrowserAppProps {
  apu: YuzAudApu;
  mdisk?: MDiskDevice;
  diskVersion?: number;
  initialUrl?: string;
  onRefreshDisk?: () => void;
  onSaveDownload?: (download: BrowserDownloadRecord) => string;
  onOpenDownloadsFolder?: () => void;
}

function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

type BrowserRuntimeMode =
  | 'connecting'
  | 'cef-native'
  | 'cef-embedded'
  | 'puppeteer'
  | 'static-webview';

const INITIAL_STATE: BrowserStatePayload = {
  connected: false,
  launching: true,
  engine: 'cef-native',
  executablePath: null,
  url: 'portal://home',
  title: 'Mandarin Browser Portal',
  isLoading: true,
  canGoBack: false,
  canGoForward: false,
  scrollY: 0,
  scrollHeight: 560,
  viewportWidth: 910,
  viewportHeight: 436,
  config: {
    ...DEFAULT_BROWSER_CONFIG,
    permissions: { ...DEFAULT_BROWSER_PERMISSIONS },
  },
  error: null,
};

function getStaticPortalHtml(displayUrl: string): { html: string; title: string } | null {
  if (displayUrl === 'portal://home') {
    return { html: PORTAL_HOME_HTML, title: 'Mandarin Browser Portal' };
  }
  if (displayUrl === 'portal://games/citrus-runner') {
    return { html: CITRUS_RUNNER_HTML, title: 'Citrus Runner 2D — Mosambi Arcade' };
  }
  if (displayUrl === 'portal://games/webgl-orbit') {
    return { html: WEBGL_ORBIT_HTML, title: 'WebGL Orbit — Mosambi Arcade' };
  }
  return null;
}

export const ChromiumBrowserApp: React.FC<ChromiumBrowserAppProps> = ({
  apu,
  mdisk,
  diskVersion: _diskVersion,
  initialUrl,
  onRefreshDisk,
  onSaveDownload,
  onOpenDownloadsFolder,
}) => {
  const [runtimeMode, setRuntimeMode] = useState<BrowserRuntimeMode>('connecting');
  const [browserState, setBrowserState] = useState<BrowserStatePayload>(INITIAL_STATE);
  const [frameB64, setFrameB64] = useState<string | null>(null);
  const [addressInput, setAddressInput] = useState(initialUrl || 'portal://home');
  const [editingAddress, setEditingAddress] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [staticReloadNonce, setStaticReloadNonce] = useState(0);

  const [permissionsOpen, setPermissionsOpen] = useState(false);
  const [downloadsOpen, setDownloadsOpen] = useState(false);
  const [downloads, setDownloads] = useState<BrowserDownloadRecord[]>([]);
  const [recentDownloadBanner, setRecentDownloadBanner] = useState<BrowserDownloadRecord | null>(null);
  const [permissionPrompt, setPermissionPrompt] = useState<PermissionPromptBanner | null>(null);

  const [fileChooser, setFileChooser] = useState<BrowserFileChooserRequest | null>(null);
  const [importSourceTab, setImportSourceTab] = useState<'mdisk' | 'system'>(mdisk ? 'mdisk' : 'system');
  const [importCwd, setImportCwd] = useState('/home/citruser');
  const [selectedMDiskPaths, setSelectedMDiskPaths] = useState<string[]>([]);
  const [alsoSaveToMDisk, setAlsoSaveToMDisk] = useState(true);
  const [importingFiles, setImportingFiles] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);

  const staticHistoryRef = useRef<{ stack: string[]; index: number }>({
    stack: [initialUrl || 'portal://home'],
    index: 0,
  });

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const addressInputRef = useRef<HTMLInputElement | null>(null);
  const staticIframeRef = useRef<HTMLIFrameElement | null>(null);
  const systemImportInputRef = useRef<HTMLInputElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const internalClipboardRef = useRef<string>('');
  const lastMoveSentRef = useRef(0);
  const lastWheelSentRef = useRef(0);
  const pendingWheelRef = useRef<{ dx: number; dy: number }>({ dx: 0, dy: 0 });
  const inputQueueRef = useRef<Promise<unknown>>(Promise.resolve());
  const seenDownloadIdsRef = useRef<Set<string>>(new Set());
  const editingAddressRef = useRef(false);
  editingAddressRef.current = editingAddress;
  const apuRef = useRef(apu);
  apuRef.current = apu;
  const onSaveDownloadRef = useRef(onSaveDownload);
  onSaveDownloadRef.current = onSaveDownload;
  const audioEnabledRef = useRef(true);
  audioEnabledRef.current = browserState.config.audioEnabled;

  const recordIncomingDownload = useCallback((rawDl: BrowserDownloadRecord) => {
    if (!rawDl || !rawDl.id || seenDownloadIdsRef.current.has(rawDl.id)) return;
    seenDownloadIdsRef.current.add(rawDl.id);

    const savedPath = onSaveDownloadRef.current
      ? onSaveDownloadRef.current(rawDl)
      : rawDl.diskPath;

    const finalRecord: BrowserDownloadRecord = {
      ...rawDl,
      diskPath: savedPath,
    };

    setDownloads((prev) => [finalRecord, ...prev].slice(0, 25));
    setRecentDownloadBanner(finalRecord);
  }, []);

  const activateStaticMode = useCallback((targetUrl?: string) => {
    const startUrl =
      targetUrl || staticHistoryRef.current.stack[staticHistoryRef.current.index] || 'portal://home';
    const norm = normalizeBrowserUrl(startUrl, 'https://www.bing.com');
    const resolved = norm.ok ? norm.displayUrl : 'portal://home';
    const portal = getStaticPortalHtml(resolved);
    setRuntimeMode('cef-embedded');
    setLocalError(null);
    setBrowserState((prev) => ({
      ...prev,
      connected: true,
      engine: 'cef-embedded',
      launching: false,
      isLoading: false,
      url: resolved,
      title: portal ? portal.title : resolved,
      canGoBack: staticHistoryRef.current.index > 0,
      canGoForward: staticHistoryRef.current.index < staticHistoryRef.current.stack.length - 1,
      error: null,
    }));
    if (!editingAddressRef.current) {
      setAddressInput(resolved);
    }
  }, []);

  const toggleEngineMode = useCallback(async () => {
    const isCurrentlyNative = runtimeMode === 'cef-native' || runtimeMode === 'puppeteer';
    const nextTarget: CefEngineMode = isCurrentlyNative ? 'cef-embedded' : 'cef-native';

    if (nextTarget === 'cef-embedded') {
      activateStaticMode(browserState.url);
      void safeFetchJson('/api/browser/engine', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ engine: 'cef-embedded' }),
      });
      return;
    }

    const res = await safeFetchJson<{ ok?: boolean; error?: string; state?: BrowserStatePayload }>(
      '/api/browser/engine',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ engine: 'cef-native' }),
      },
    );
    if (!res.ok || res.isStaticFallback || !res.data?.ok) {
      setLocalError(
        res.data?.error ||
          'Chromium Native binary not found. Running in Chromium Embedded Framework (CEF Embedded Engine) mode.',
      );
      setTimeout(() => setLocalError(null), 5000);
      return;
    }
    setRuntimeMode('cef-native');
    if (res.data?.state) {
      setBrowserState(res.data.state);
    }
  }, [activateStaticMode, browserState.url, runtimeMode]);

  // Probe backend JSON availability & connect live SSE screencast + WebAudio + Download/Permissions bridge
  useEffect(() => {
    let cancelled = false;
    let es: EventSource | null = null;

    const connect = async () => {
      const probe = await safeFetchJson<BrowserStatePayload>('/api/browser/state');
      if (cancelled) return;

      if (!probe.ok || probe.isStaticFallback || !probe.data) {
        activateStaticMode(initialUrl);
        return;
      }

      if (probe.data.engine === 'cef-embedded' || !probe.data.connected) {
        activateStaticMode(probe.data.url || initialUrl);
        setBrowserState(probe.data);
        return;
      }

      setRuntimeMode('cef-native');
      setBrowserState(probe.data);
      if (!editingAddressRef.current) {
        setAddressInput(probe.data.url);
      }

      // Sync any already-completed downloads or waiting file import dialog in this session
      const [dlRes, fcRes] = await Promise.all([
        safeFetchJson<{ downloads?: BrowserDownloadRecord[] }>('/api/browser/downloads'),
        safeFetchJson<{ fileChooser?: BrowserFileChooserRequest | null }>('/api/browser/file-chooser'),
      ]);
      if (!cancelled && dlRes.ok && Array.isArray(dlRes.data?.downloads)) {
        for (const d of dlRes.data.downloads) {
          recordIncomingDownload(d);
        }
      }
      if (!cancelled && fcRes.ok && fcRes.data?.fileChooser) {
        setFileChooser(fcRes.data.fileChooser);
      }

      es = new EventSource('/api/browser/stream');

      es.addEventListener('state', (evt) => {
        try {
          const next = JSON.parse((evt as MessageEvent).data) as BrowserStatePayload;
          setBrowserState(next);
          if (!editingAddressRef.current) {
            setAddressInput(next.url);
          }
        } catch {}
      });

      es.addEventListener('frame', (evt) => {
        try {
          const payload = JSON.parse((evt as MessageEvent).data) as { data?: string };
          if (payload?.data) {
            setFrameB64(payload.data);
          }
        } catch {}
      });

      es.addEventListener('audio', (evt) => {
        try {
          if (!audioEnabledRef.current) return;
          const payload = JSON.parse((evt as MessageEvent).data) as {
            kind?: 'pcm' | 'tone' | 'tts';
            pcmBase64?: string;
            sampleRate?: number;
            freq?: number;
            durationMs?: number;
            text?: string;
          };
          if (payload?.kind === 'pcm' && typeof payload.pcmBase64 === 'string') {
            apuRef.current.playPcmChunk(payload.pcmBase64, payload.sampleRate || 22050);
            return;
          }
          if (payload?.kind === 'tts' && typeof payload.text === 'string') {
            apuRef.current.playTone(2, 587, 90, `Mandarin TTS: ${payload.text.slice(0, 32)}`);
            if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
              try {
                window.speechSynthesis.speak(new SpeechSynthesisUtterance(payload.text));
              } catch {}
            }
            return;
          }
          if (typeof payload?.freq === 'number') {
            apuRef.current.playTone(0, payload.freq, payload.durationMs ?? 120, 'Chromium Audio');
          }
        } catch {}
      });

      es.addEventListener('download', (evt) => {
        try {
          const payload = JSON.parse((evt as MessageEvent).data) as BrowserDownloadRecord;
          recordIncomingDownload(payload);
        } catch {}
      });

      es.addEventListener('permission-prompt', (evt) => {
        try {
          const payload = JSON.parse((evt as MessageEvent).data) as PermissionPromptBanner;
          if (payload?.permission) {
            setPermissionPrompt(payload);
          }
        } catch {}
      });

      es.addEventListener('file-chooser', (evt) => {
        try {
          const payload = JSON.parse((evt as MessageEvent).data) as BrowserFileChooserRequest;
          if (payload?.id) {
            setSelectedMDiskPaths([]);
            setImportError(null);
            setImportSourceTab(mdisk ? 'mdisk' : 'system');
            setFileChooser(payload);
          }
        } catch {}
      });

      es.addEventListener('file-chooser-resolved', () => {
        setFileChooser(null);
        setSelectedMDiskPaths([]);
        setImportError(null);
      });

      es.onerror = () => {
        if (!cancelled && es?.readyState === EventSource.CLOSED) {
          activateStaticMode();
        }
      };
    };

    void connect();

    return () => {
      cancelled = true;
      es?.close();
    };
  }, [activateStaticMode, initialUrl, recordIncomingDownload]);

  const navigateStatic = useCallback((rawUrl: string, skipHistoryPush = false) => {
    const norm = normalizeBrowserUrl(rawUrl, 'https://www.bing.com');
    if (!norm.ok) {
      setLocalError(norm.error);
      return;
    }
    const displayUrl = norm.displayUrl;
    if (!skipHistoryPush) {
      const hist = staticHistoryRef.current;
      hist.stack = [...hist.stack.slice(0, hist.index + 1), displayUrl];
      hist.index = hist.stack.length - 1;
    }
    const portal = getStaticPortalHtml(displayUrl);
    setLocalError(null);
    setBrowserState((prev) => ({
      ...prev,
      connected: true,
      launching: false,
      isLoading: false,
      url: displayUrl,
      title: portal ? portal.title : displayUrl,
      canGoBack: staticHistoryRef.current.index > 0,
      canGoForward: staticHistoryRef.current.index < staticHistoryRef.current.stack.length - 1,
      error: null,
    }));
    setAddressInput(displayUrl);
    setStaticReloadNonce((n) => n + 1);
  }, []);

  const navigateTo = useCallback(
    async (rawUrl: string) => {
      apuRef.current.unlockAudio();
      setLocalError(null);
      if (runtimeMode === 'static-webview') {
        navigateStatic(rawUrl);
        return;
      }
      const res = await safeFetchJson<BrowserStatePayload>('/api/browser/navigate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: rawUrl }),
      });
      if (res.isStaticFallback) {
        activateStaticMode(rawUrl);
        return;
      }
      if (!res.ok || !res.data) {
        setLocalError(res.error || 'Failed to navigate Mandarin Browser.');
        return;
      }
      setBrowserState(res.data);
      setAddressInput(res.data.url);
    },
    [activateStaticMode, navigateStatic, runtimeMode],
  );

  // Receive portal:// links, audio events, and downloads from Static WebView iframe
  useEffect(() => {
    const onMessage = (evt: MessageEvent) => {
      if (!evt.data || typeof evt.data !== 'object') return;
      if (evt.data.type === 'mandarin-navigate' && typeof evt.data.url === 'string') {
        void navigateTo(evt.data.url);
        return;
      }
      if (evt.data.type === 'mandarin-audio' && audioEnabledRef.current) {
        apuRef.current.unlockAudio();
        const freq = typeof evt.data.freq === 'number' ? evt.data.freq : 523.25;
        const durationMs = typeof evt.data.durationMs === 'number' ? evt.data.durationMs : 160;
        const label = typeof evt.data.label === 'string' ? evt.data.label : 'WebView Audio';
        apuRef.current.playTone(2, freq, durationMs, label);
        return;
      }
      if (evt.data.type === 'mandarin-download' && typeof evt.data.filename === 'string') {
        const cleanName = sanitizeDownloadFilename(evt.data.filename);
        const content = typeof evt.data.content === 'string' ? evt.data.content : '';
        recordIncomingDownload({
          id: `dl_static_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
          filename: cleanName,
          diskPath: buildDownloadDiskPath(cleanName),
          url: typeof evt.data.url === 'string' ? evt.data.url : 'portal://download',
          mimeType: typeof evt.data.mimeType === 'string' ? evt.data.mimeType : 'text/plain',
          byteSize: content.length,
          createdAt: new Date().toISOString(),
          status: 'completed',
          content,
          isBinary: false,
        });
        return;
      }
      if (evt.data.type === 'mandarin-request-mdisk-import') {
        setSelectedMDiskPaths([]);
        setImportError(null);
        setImportSourceTab(mdisk ? 'mdisk' : 'system');
        setFileChooser({
          id: `static_fc_${Date.now().toString(36)}`,
          url: browserState.url,
          multiple: Boolean(evt.data.multiple),
          accept: typeof evt.data.accept === 'string' ? evt.data.accept : '*/*',
        });
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [browserState.url, mdisk, navigateTo, recordIncomingDownload]);

  useEffect(() => {
    if (initialUrl && initialUrl.trim() && runtimeMode === 'puppeteer') {
      void navigateTo(initialUrl);
    }
  }, [initialUrl, navigateTo, runtimeMode]);

  const sendAction = useCallback(
    async (action: 'back' | 'forward' | 'reload' | 'stop') => {
      apuRef.current.unlockAudio();
      setLocalError(null);
      if (runtimeMode === 'static-webview') {
        const hist = staticHistoryRef.current;
        if (action === 'back' && hist.index > 0) {
          hist.index--;
          navigateStatic(hist.stack[hist.index], true);
        } else if (action === 'forward' && hist.index < hist.stack.length - 1) {
          hist.index++;
          navigateStatic(hist.stack[hist.index], true);
        } else if (action === 'reload') {
          setStaticReloadNonce((n) => n + 1);
        }
        return;
      }

      const res = await safeFetchJson<BrowserStatePayload>('/api/browser/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      if (res.isStaticFallback) {
        activateStaticMode();
        return;
      }
      if (res.ok && res.data) {
        setBrowserState(res.data);
        setAddressInput(res.data.url);
      }
    },
    [activateStaticMode, navigateStatic, runtimeMode],
  );

  const updateEngineConfig = async (
    patch: Omit<Partial<BrowserEngineConfig>, 'permissions'> & {
      permissions?: Partial<BrowserPermissionsMap>;
    },
  ) => {
    setLocalError(null);
    apuRef.current.unlockAudio();
    const mergedPerms: BrowserPermissionsMap = patch.permissions
      ? { ...browserState.config.permissions, ...patch.permissions }
      : browserState.config.permissions;

    const fullPatch: Partial<BrowserEngineConfig> = {};
    if (patch.networkProfile !== undefined) fullPatch.networkProfile = patch.networkProfile;
    if (patch.hardwareAcceleration !== undefined) {
      fullPatch.hardwareAcceleration = patch.hardwareAcceleration;
    }
    if (patch.graphicsAcceleration !== undefined) {
      fullPatch.graphicsAcceleration = patch.graphicsAcceleration;
    }
    if (patch.audioEnabled !== undefined) fullPatch.audioEnabled = patch.audioEnabled;
    if (patch.permissions !== undefined) fullPatch.permissions = mergedPerms;

    if (runtimeMode === 'static-webview') {
      setBrowserState((prev) => ({
        ...prev,
        config: {
          ...prev.config,
          ...fullPatch,
          permissions: mergedPerms,
        },
      }));
      return;
    }

    const res = await safeFetchJson<BrowserStatePayload>('/api/browser/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(fullPatch),
    });
    if (res.isStaticFallback) {
      setBrowserState((prev) => ({
        ...prev,
        config: {
          ...prev.config,
          ...fullPatch,
          permissions: mergedPerms,
        },
      }));
      return;
    }
    if (res.ok && res.data) {
      setBrowserState(res.data);
    }
  };

  const setPermission = async (key: BrowserPermissionKey, setting: BrowserPermissionSetting) => {
    if (permissionPrompt && permissionPrompt.permission === key) {
      setPermissionPrompt(null);
    }
    await updateEngineConfig({ permissions: { [key]: setting } });
  };

  const submitImportedFiles = async (
    payloads: Array<BrowserImportFilePayload & { byteSize?: number; previewText?: string }>,
  ) => {
    if (!fileChooser || payloads.length === 0) return;
    setImportingFiles(true);
    setImportError(null);
    apuRef.current.unlockAudio();

    try {
      if (runtimeMode === 'static-webview' || fileChooser.id.startsWith('static_fc_')) {
        staticIframeRef.current?.contentWindow?.postMessage(
          {
            type: 'mandarin-mdisk-file-selected',
            files: payloads.map((p) => ({
              name: p.name,
              byteSize: p.byteSize ?? 0,
              previewText: p.previewText ?? p.textContent ?? '',
            })),
          },
          '*',
        );
        apuRef.current.playDiskSeek();
        setFileChooser(null);
        setSelectedMDiskPaths([]);
        return;
      }

      const res = await safeFetchJson<{ ok?: boolean; error?: string; filenames?: string[] }>(
        '/api/browser/file-import',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            requestId: fileChooser.id,
            action: 'accept',
            files: payloads.map((p) => ({
              name: p.name,
              base64: p.base64,
              textContent: p.textContent,
            })),
          }),
        },
      );
      if (!res.ok || !res.data?.ok) {
        setImportError(res.data?.error || res.error || 'Failed to import file into Puppeteer VM.');
        return;
      }
      apuRef.current.playDiskSeek();
      setFileChooser(null);
      setSelectedMDiskPaths([]);
    } finally {
      setImportingFiles(false);
    }
  };

  const handleImportSelectedFromMDisk = async () => {
    if (!mdisk || selectedMDiskPaths.length === 0) return;
    const payloads: Array<BrowserImportFilePayload & { byteSize?: number; previewText?: string }> = [];
    for (const p of selectedMDiskPaths) {
      const node = mdisk.stat(p);
      if (!node || node.type !== 'file') continue;
      const decoded = decodeMDiskFileForImport(node.content, node.name);
      payloads.push({
        name: decoded.name,
        base64: decoded.base64,
        byteSize: decoded.bytes.length,
        previewText: node.content.slice(0, 120),
      });
    }
    if (payloads.length === 0) {
      setImportError('Select at least one file from M-Disk File Manager.');
      return;
    }
    await submitImportedFiles(payloads);
  };

  const handleImportFromSystemFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const payloads: Array<BrowserImportFilePayload & { byteSize?: number; previewText?: string }> = [];
    for (const f of Array.from(fileList)) {
      const buf = await f.arrayBuffer();
      const bytes = new Uint8Array(buf);
      const safeName = sanitizeDownloadFilename(f.name);
      const base64 = arrayBufferToBase64(buf);
      const formatted = formatDownloadedBytesForMDisk(bytes, safeName, 'system://file-manager');

      if (alsoSaveToMDisk && mdisk) {
        mdisk.writeFile(buildDownloadDiskPath(safeName), formatted.content);
        onRefreshDisk?.();
      }
      payloads.push({
        name: safeName,
        base64,
        byteSize: bytes.length,
        previewText: formatted.isBinary ? `[Binary ${bytes.length} B]` : formatted.content.slice(0, 120),
      });
    }
    await submitImportedFiles(payloads);
  };

  const handleCancelFileImport = async () => {
    const reqId = fileChooser?.id;
    setFileChooser(null);
    setSelectedMDiskPaths([]);
    setImportError(null);
    if (reqId && runtimeMode === 'puppeteer' && !reqId.startsWith('static_fc_')) {
      await safeFetchJson('/api/browser/file-import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requestId: reqId, action: 'cancel' }),
      });
    }
  };

  const sendInput = useCallback(
    (payload: Record<string, unknown>): Promise<{ copiedText?: string } | null> => {
      if (runtimeMode === 'static-webview') return Promise.resolve(null);
      const execute = async (): Promise<{ copiedText?: string } | null> => {
        const res = await safeFetchJson<{ state?: BrowserStatePayload; copiedText?: string }>(
          '/api/browser/input',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          },
        );
        if (res.ok && res.data) {
          if (res.data.state) {
            setBrowserState(res.data.state);
          }
          return res.data;
        }
        return null;
      };

      if (payload.type === 'mousemove') {
        return execute();
      }
      const next = inputQueueRef.current.then(execute, execute);
      inputQueueRef.current = next;
      return next;
    },
    [runtimeMode],
  );

  useEffect(() => {
    viewportRef.current?.focus();
  }, []);

  const focusAddressBar = useCallback(() => {
    setEditingAddress(true);
    addressInputRef.current?.focus();
    addressInputRef.current?.select();
  }, []);

  const toViewportCoords = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = imgRef.current ?? viewportRef.current;
    if (!el) return { x: 0, y: 0 };
    const rect = el.getBoundingClientRect();
    const imgEl = imgRef.current;
    const natW = (imgEl && imgEl.naturalWidth > 0 ? imgEl.naturalWidth : browserState.viewportWidth) || 960;
    const natH = (imgEl && imgEl.naturalHeight > 0 ? imgEl.naturalHeight : browserState.viewportHeight) || 600;
    const scale = Math.min(rect.width / Math.max(1, natW), rect.height / Math.max(1, natH));
    const drawnW = natW * scale;
    const drawnH = natH * scale;
    const offsetX = rect.left + (rect.width - drawnW) / 2;
    const offsetY = rect.top + (rect.height - drawnH) / 2;
    const rx = Math.max(0, Math.min(1, (e.clientX - offsetX) / Math.max(1, drawnW)));
    const ry = Math.max(0, Math.min(1, (e.clientY - offsetY) / Math.max(1, drawnH)));
    return {
      x: Math.round(rx * browserState.viewportWidth),
      y: Math.round(ry * browserState.viewportHeight),
    };
  };

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const preventScroll = (ev: WheelEvent) => {
      if (runtimeMode !== 'static-webview') {
        ev.preventDefault();
      }
    };
    el.addEventListener('wheel', preventScroll, { passive: false });
    return () => el.removeEventListener('wheel', preventScroll);
  }, [runtimeMode]);

  const handleViewportWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (runtimeMode === 'static-webview') return;
    pendingWheelRef.current.dx += e.deltaX;
    pendingWheelRef.current.dy += e.deltaY;
    const now = performance.now();
    if (now - lastWheelSentRef.current >= 50) {
      const dx = Math.round(pendingWheelRef.current.dx);
      const dy = Math.round(pendingWheelRef.current.dy);
      pendingWheelRef.current = { dx: 0, dy: 0 };
      lastWheelSentRef.current = now;
      void sendInput({ type: 'wheel', deltaX: dx, deltaY: dy });
    }
  };

  const runClipboardCopy = useCallback(
    async (shortcut: 'copy' | 'cut') => {
      const out = await sendInput({ type: 'shortcut', shortcut });
      const copied = out?.copiedText ?? '';
      if (copied) {
        internalClipboardRef.current = copied;
        if (navigator.clipboard?.writeText) {
          navigator.clipboard.writeText(copied).catch(() => {});
        }
      }
    },
    [sendInput],
  );

  const runClipboardPaste = useCallback(async () => {
    try {
      await inputQueueRef.current;
    } catch {}
    let text = '';
    try {
      if (navigator.clipboard?.readText) {
        text = await navigator.clipboard.readText();
      }
    } catch {}
    if (!text) {
      text = internalClipboardRef.current;
    }
    await sendInput({ type: 'paste', text });
  }, [sendInput]);

  const handleContainerKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const isTypingInAddress = document.activeElement === addressInputRef.current;
    const action = classifyBrowserKeyEvent(e);

    if (action.kind === 'focus-address') {
      e.preventDefault();
      e.stopPropagation();
      focusAddressBar();
      return;
    }
    if (action.kind === 'reload') {
      e.preventDefault();
      e.stopPropagation();
      void sendAction('reload');
      return;
    }
    if (action.kind === 'back') {
      e.preventDefault();
      e.stopPropagation();
      void sendAction('back');
      return;
    }
    if (action.kind === 'forward') {
      e.preventDefault();
      e.stopPropagation();
      void sendAction('forward');
      return;
    }

    const isEmbedded = runtimeMode === 'cef-embedded' || runtimeMode === 'static-webview';
    if (isTypingInAddress || isEmbedded) {
      return;
    }

    if (action.kind === 'cef-shortcut' || action.kind === 'puppeteer-shortcut') {
      e.preventDefault();
      e.stopPropagation();
      if (action.shortcut === 'copy' || action.shortcut === 'cut') {
        void runClipboardCopy(action.shortcut);
      } else {
        void sendInput({ type: 'shortcut', shortcut: action.shortcut });
      }
      return;
    }

    if (action.kind === 'paste') {
      e.preventDefault();
      e.stopPropagation();
      void runClipboardPaste();
    }
  };

  const handleViewportKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    apuRef.current.unlockAudio();
    const action = classifyBrowserKeyEvent(e);
    if (
      action.kind === 'focus-address' ||
      action.kind === 'reload' ||
      action.kind === 'back' ||
      action.kind === 'forward' ||
      action.kind === 'cef-shortcut' ||
      action.kind === 'puppeteer-shortcut' ||
      action.kind === 'paste' ||
      action.kind === 'ignore'
    ) {
      return;
    }

    if (
      ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown', 'Home', 'End'].includes(
        action.key,
      )
    ) {
      e.preventDefault();
    }
    void sendInput({ type: 'keydown', key: action.key });
  };

  const handleViewportKeyUp = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const action = classifyBrowserKeyEvent(e);
    if (action.kind !== 'cef-key' && action.kind !== 'puppeteer-key') return;
    void sendInput({ type: 'keyup', key: action.key });
  };

  const perms = browserState.config.permissions ?? DEFAULT_BROWSER_PERMISSIONS;
  const allowedCount = BROWSER_PERMISSION_ITEMS.filter((p) => perms[p.key] === 'allow').length;
  const maxScroll = Math.max(1, browserState.scrollHeight - browserState.viewportHeight);
  const canScroll = browserState.scrollHeight > browserState.viewportHeight + 10;
  const isEmbedded = runtimeMode === 'cef-embedded' || runtimeMode === 'static-webview';
  const displayError =
    localError ||
    (browserState.error && !browserState.error.includes('Chromium binary not found')
      ? browserState.error
      : null);
  const staticPortal = isEmbedded ? getStaticPortalHtml(browserState.url) : null;

  const staticIframeAllow = [
    perms.microphone === 'allow' ? 'microphone' : '',
    perms.camera === 'allow' ? 'camera' : '',
    perms.geolocation === 'allow' ? 'geolocation' : '',
    perms.clipboard === 'allow' ? 'clipboard-read; clipboard-write' : '',
  ]
    .filter(Boolean)
    .join('; ');

  return (
    <div
      data-testid="mandarin-browser-root"
      data-browser-runtime={runtimeMode}
      onKeyDown={handleContainerKeyDown}
      className="relative flex flex-col h-full bg-[#202024] text-stone-100 select-none"
    >
      {/* Main Mandarin Browser Navigation + Engine Controls Bar */}
      <div className="flex flex-wrap items-center gap-1.5 px-2.5 py-2 bg-[#28282D] border-b border-white/10">
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            disabled={!browserState.canGoBack}
            onClick={() => void sendAction('back')}
            aria-label="Back"
            title="Back (Alt+Left)"
            className="w-7 h-7 rounded-md bg-[#323238] hover:bg-[#3E3E46] disabled:opacity-40 flex items-center justify-center text-stone-200 transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={!browserState.canGoForward}
            onClick={() => void sendAction('forward')}
            aria-label="Forward"
            title="Forward (Alt+Right)"
            className="w-7 h-7 rounded-md bg-[#323238] hover:bg-[#3E3E46] disabled:opacity-40 flex items-center justify-center text-stone-200 transition-colors cursor-pointer"
          >
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => void sendAction(browserState.isLoading ? 'stop' : 'reload')}
            aria-label={browserState.isLoading ? 'Stop loading' : 'Reload page'}
            title="Reload (Ctrl+R)"
            className="w-7 h-7 rounded-md bg-[#323238] hover:bg-[#3E3E46] flex items-center justify-center text-stone-200 transition-colors cursor-pointer"
          >
            {browserState.isLoading ? (
              <X className="w-3.5 h-3.5" />
            ) : (
              <RotateCw className="w-3.5 h-3.5" />
            )}
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            setEditingAddress(false);
            void navigateTo(addressInput);
            viewportRef.current?.focus();
          }}
          className="flex-1 min-w-[170px] flex items-center gap-1"
        >
          <div className="relative flex-1 flex items-center">
            <Globe className="w-3.5 h-3.5 text-[#E95420] absolute left-2.5 pointer-events-none" />
            <input
              ref={addressInputRef}
              type="text"
              value={addressInput}
              aria-label="Browser address bar"
              onFocus={() => setEditingAddress(true)}
              onBlur={() => setEditingAddress(false)}
              onChange={(e) => setAddressInput(e.target.value)}
              placeholder="Search Bing or enter URL (Ctrl+L)"
              className="w-full h-7 pl-8 pr-2.5 bg-[#161618] border border-white/15 focus:border-[#E95420] rounded-md text-xs text-stone-100 focus:outline-none select-text"
            />
          </div>
          <button
            type="submit"
            className="h-7 px-2.5 rounded-md bg-[#E95420] hover:bg-[#F26D3D] text-xs font-semibold text-white shrink-0 transition-colors cursor-pointer"
          >
            Go
          </button>
        </form>

        {/* Network, Audio, Permissions, Downloads, HW & GPU Controls */}
        <div className="flex flex-wrap items-center gap-1 shrink-0">
          <div className="flex items-center gap-1 h-7 px-2 rounded-md bg-[#1B1B1F] border border-white/10">
            <Wifi className="w-3 h-3 text-[#26A269] shrink-0" />
            <select
              aria-label="Network speed profile"
              value={browserState.config.networkProfile}
              onChange={(e) =>
                void updateEngineConfig({
                  networkProfile: e.target.value as BrowserNetworkProfileId,
                })
              }
              className="bg-transparent text-[11px] font-medium text-stone-100 focus:outline-none"
            >
              {Object.values(BROWSER_NETWORK_PROFILES).map((p) => (
                <option key={p.id} value={p.id} className="bg-[#202024] text-stone-100">
                  {p.label}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={() =>
              void updateEngineConfig({ audioEnabled: !browserState.config.audioEnabled })
            }
            aria-label="Toggle Browser Audio"
            aria-pressed={browserState.config.audioEnabled}
            className={`h-7 px-2 rounded-md text-[11px] font-medium inline-flex items-center gap-1 border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              browserState.config.audioEnabled
                ? 'bg-[#26A269]/20 border-[#26A269]/50 text-[#57E389]'
                : 'bg-[#323238] border-white/10 text-stone-400'
            }`}
          >
            {browserState.config.audioEnabled ? (
              <Volume2 className="w-3 h-3" />
            ) : (
              <VolumeX className="w-3 h-3" />
            )}
            <span>Audio</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setDownloadsOpen(false);
              setPermissionsOpen((o) => !o);
            }}
            aria-label="Site Permissions"
            aria-expanded={permissionsOpen}
            className={`h-7 px-2 rounded-md text-[11px] font-medium inline-flex items-center gap-1 border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              permissionsOpen || perms.microphone === 'allow' || perms.camera === 'allow'
                ? 'bg-[#E95420]/20 border-[#E95420]/50 text-[#F68E68]'
                : 'bg-[#323238] border-white/10 text-stone-200 hover:bg-[#3E3E46]'
            }`}
          >
            <Shield className="w-3 h-3" />
            <span>Permissions</span>
            {allowedCount > 0 && (
              <span className="font-mono text-[10px] tabular-nums text-[#F68E68]">
                ({allowedCount})
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              setPermissionsOpen(false);
              setDownloadsOpen((o) => !o);
            }}
            aria-label="Browser Downloads"
            aria-expanded={downloadsOpen}
            className={`h-7 px-2 rounded-md text-[11px] font-medium inline-flex items-center gap-1 border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              downloadsOpen || downloads.length > 0
                ? 'bg-[#26A269]/20 border-[#26A269]/50 text-[#57E389]'
                : 'bg-[#323238] border-white/10 text-stone-200 hover:bg-[#3E3E46]'
            }`}
          >
            <Download className="w-3 h-3" />
            <span>Downloads</span>
            {downloads.length > 0 && (
              <span className="font-mono text-[10px] tabular-nums">({downloads.length})</span>
            )}
          </button>

          <button
            type="button"
            onClick={() => void toggleEngineMode()}
            aria-label="Toggle Chromium Embedded Framework Engine"
            title={`Mandarin Browser is running on Chromium Embedded Framework (${
              (runtimeMode === 'cef-native' || runtimeMode === 'puppeteer')
                ? 'CEF Native CDP Engine'
                : 'CEF Embedded Web Engine'
            }). Click to switch.`}
            className={`h-7 px-2 rounded-md text-[11px] font-medium inline-flex items-center gap-1 border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              (runtimeMode === 'cef-native' || runtimeMode === 'puppeteer')
                ? 'bg-[#1C2833] border-[#3498DB]/50 text-[#5DADE2] hover:bg-[#213140]'
                : 'bg-[#2A2318] border-[#E95420]/50 text-[#F68E68] hover:bg-[#342C20]'
            }`}
          >
            <Cpu className="w-3 h-3" />
            <span>{(runtimeMode === 'cef-native' || runtimeMode === 'puppeteer') ? 'CEF Native' : 'CEF Embedded'}</span>
          </button>

          <button
            type="button"
            onClick={() => void toggleEngineMode()}
            aria-label="Toggle Chromium Embedded Framework Engine"
            title={`Mandarin Browser is running on Chromium Embedded Framework (${
              (runtimeMode === 'cef-native' || runtimeMode === 'puppeteer')
                ? 'CEF Native CDP Engine'
                : 'CEF Embedded Web Engine'
            }). Click to switch.`}
            className={`h-7 px-2 rounded-md text-[11px] font-medium inline-flex items-center gap-1 border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              (runtimeMode === 'cef-native' || runtimeMode === 'puppeteer')
                ? 'bg-[#1C2833] border-[#3498DB]/50 text-[#5DADE2] hover:bg-[#213140]'
                : 'bg-[#2A2318] border-[#E95420]/50 text-[#F68E68] hover:bg-[#342C20]'
            }`}
          >
            <Cpu className="w-3 h-3" />
            <span>{(runtimeMode === 'cef-native' || runtimeMode === 'puppeteer') ? 'CEF Native' : 'CEF Embedded'}</span>
          </button>

          <button
            type="button"
            onClick={() =>
              void updateEngineConfig({
                hardwareAcceleration: !browserState.config.hardwareAcceleration,
              })
            }
            aria-label="Toggle Hardware Acceleration"
            aria-pressed={browserState.config.hardwareAcceleration}
            className={`h-7 px-2 rounded-md text-[11px] font-medium inline-flex items-center gap-1 border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              browserState.config.hardwareAcceleration
                ? 'bg-[#E95420]/20 border-[#E95420]/50 text-[#F68E68]'
                : 'bg-[#323238] border-white/10 text-stone-400'
            }`}
          >
            <Cpu className="w-3 h-3" />
            <span>HW Accel</span>
          </button>

          <button
            type="button"
            onClick={() =>
              void updateEngineConfig({
                graphicsAcceleration: !browserState.config.graphicsAcceleration,
              })
            }
            aria-label="Toggle Graphics Acceleration"
            aria-pressed={browserState.config.graphicsAcceleration}
            className={`h-7 px-2 rounded-md text-[11px] font-medium inline-flex items-center gap-1 border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              browserState.config.graphicsAcceleration
                ? 'bg-[#E95420]/20 border-[#E95420]/50 text-[#F68E68]'
                : 'bg-[#323238] border-white/10 text-stone-400'
            }`}
          >
            <Layers className="w-3 h-3" />
            <span>GPU/WebGL</span>
          </button>
        </div>
      </div>

      {/* Bookmarks Strip */}
      <div className="flex items-center gap-1.5 px-2.5 py-1.5 bg-[#222226] border-b border-white/10 overflow-x-auto">
        {BROWSER_BOOKMARKS.map((bm) => (
          <button
            key={bm.id}
            type="button"
            onClick={() => {
              setEditingAddress(false);
              setAddressInput(bm.url);
              void navigateTo(bm.url);
            }}
            className={`px-2 py-0.5 rounded text-[11px] whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              browserState.url === bm.url
                ? 'bg-[#E95420] text-white font-medium'
                : 'bg-[#2C2C32] hover:bg-[#3A3A42] text-stone-200'
            }`}
          >
            {bm.label}
          </button>
        ))}

        {/* Quick Mic & Webcam Live Indicators */}
        <div className="ml-auto flex items-center gap-1.5 shrink-0 text-[10px] text-stone-400">
          <span
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border ${
              perms.microphone === 'allow'
                ? 'border-[#26A269]/40 text-[#57E389] bg-[#26A269]/10'
                : perms.microphone === 'block'
                  ? 'border-[#E01B24]/40 text-red-300 bg-[#E01B24]/10'
                  : 'border-white/10 text-stone-400'
            }`}
          >
            <Mic className="w-2.5 h-2.5" />
            Mic: {perms.microphone}
          </span>
          <span
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border ${
              perms.camera === 'allow'
                ? 'border-[#26A269]/40 text-[#57E389] bg-[#26A269]/10'
                : perms.camera === 'block'
                  ? 'border-[#E01B24]/40 text-red-300 bg-[#E01B24]/10'
                  : 'border-white/10 text-stone-400'
            }`}
          >
            <Video className="w-2.5 h-2.5" />
            Cam: {perms.camera}
          </span>
        </div>
      </div>

      {/* Inline Site Permission Request Banner (when site asks for Mic / Webcam / Location) */}
      {permissionPrompt && (
        <div
          data-testid="browser-permission-prompt"
          className="px-3 py-1.5 bg-[#2A221E] border-b border-[#E95420]/40 flex items-center justify-between gap-2 text-xs"
        >
          <span className="text-stone-100">
            <strong className="text-[#F68E68]">{permissionPrompt.origin}</strong> requested{' '}
            <strong className="capitalize">{permissionPrompt.permission}</strong> access.
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void setPermission(permissionPrompt.permission, 'allow')}
              className="px-2.5 py-0.5 rounded bg-[#26A269] hover:bg-[#2EC27E] text-white font-medium cursor-pointer"
            >
              Allow
            </button>
            <button
              type="button"
              onClick={() => void setPermission(permissionPrompt.permission, 'block')}
              className="px-2.5 py-0.5 rounded bg-[#E01B24] hover:bg-[#F66151] text-white font-medium cursor-pointer"
            >
              Block
            </button>
            <button
              type="button"
              onClick={() => setPermissionPrompt(null)}
              aria-label="Dismiss permission prompt"
              className="p-0.5 text-stone-400 hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Completed Download Alert Strip -> Open in M-Disk File Manager */}
      {recentDownloadBanner && (
        <div
          data-testid="browser-download-banner"
          className="px-3 py-1.5 bg-[#1B2B22] border-b border-[#26A269]/40 flex items-center justify-between gap-2 text-xs"
        >
          <div className="flex items-center gap-2 min-w-0">
            <Download className="w-3.5 h-3.5 text-[#57E389] shrink-0" />
            <span className="truncate text-stone-100">
              Saved <strong>{recentDownloadBanner.filename}</strong> ({recentDownloadBanner.byteSize} B) to{' '}
              <span className="font-mono text-[#57E389]">{recentDownloadBanner.diskPath}</span>
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {onOpenDownloadsFolder && (
              <button
                type="button"
                onClick={onOpenDownloadsFolder}
                className="px-2.5 py-0.5 rounded bg-[#26A269] hover:bg-[#2EC27E] text-white font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <FolderOpen className="w-3 h-3" />
                Open File Manager
              </button>
            )}
            <button
              type="button"
              onClick={() => setRecentDownloadBanner(null)}
              aria-label="Dismiss download notice"
              className="p-0.5 text-stone-400 hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Site Permissions Popover */}
      {permissionsOpen && (
        <div
          role="dialog"
          aria-label="Mandarin Browser Site Permissions"
          data-testid="browser-permissions-popover"
          className="absolute right-3 top-12 z-40 w-[340px] max-w-[calc(100%-24px)] bg-[#202024] border border-white/15 rounded-lg shadow-2xl p-3 space-y-2.5"
        >
          <div className="flex items-center justify-between border-b border-white/10 pb-2">
            <div>
              <h3 className="text-xs font-semibold text-white">Site Permissions</h3>
              <p className="text-[11px] text-stone-400">
                Control Microphone, Webcam, and device APIs for Mandarin Browser.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setPermissionsOpen(false)}
              aria-label="Close Permissions panel"
              className="p-1 text-stone-400 hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="divide-y divide-white/10">
            {BROWSER_PERMISSION_ITEMS.map((item) => {
              const current = perms[item.key];
              return (
                <div
                  key={item.key}
                  className="py-2 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-stone-100">{item.label}</div>
                    <div className="text-[11px] text-stone-400 truncate">{item.description}</div>
                  </div>
                  <div
                    role="group"
                    aria-label={`${item.label} permission`}
                    className="flex items-center rounded-md border border-white/10 bg-[#161618] p-0.5 shrink-0"
                  >
                    {(['allow', 'ask', 'block'] as BrowserPermissionSetting[]).map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => void setPermission(item.key, opt)}
                        aria-pressed={current === opt}
                        className={`px-2 py-0.5 rounded text-[11px] capitalize transition-colors cursor-pointer ${
                          current === opt
                            ? opt === 'allow'
                              ? 'bg-[#26A269] text-white font-semibold'
                              : opt === 'block'
                                ? 'bg-[#E01B24] text-white font-semibold'
                                : 'bg-[#E95420] text-white font-semibold'
                            : 'text-stone-400 hover:text-stone-100'
                        }`}
                      >
                        {opt}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Browser Downloads Popover */}
      {downloadsOpen && (
        <div
          role="dialog"
          aria-label="Mandarin Browser Downloads"
          data-testid="browser-downloads-popover"
          className="absolute right-3 top-12 z-40 w-[340px] max-w-[calc(100%-24px)] bg-[#202024] border border-white/15 rounded-lg shadow-2xl p-3 space-y-2.5"
        >
          <div className="flex items-center justify-between border-b border-white/10 pb-2">
            <div>
              <h3 className="text-xs font-semibold text-white">Downloads (M-Disk Synced)</h3>
              <p className="text-[11px] text-stone-400 font-mono">/home/citruser/Downloads</p>
            </div>
            <div className="flex items-center gap-1">
              {onOpenDownloadsFolder && (
                <button
                  type="button"
                  onClick={() => {
                    setDownloadsOpen(false);
                    onOpenDownloadsFolder();
                  }}
                  className="px-2 py-1 rounded bg-[#26A269] hover:bg-[#2EC27E] text-[11px] font-medium text-white inline-flex items-center gap-1 cursor-pointer"
                >
                  <FolderOpen className="w-3 h-3" />
                  Open Folder
                </button>
              )}
              <button
                type="button"
                onClick={() => setDownloadsOpen(false)}
                aria-label="Close Downloads panel"
                className="p-1 text-stone-400 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {downloads.length === 0 ? (
            <div className="py-4 text-center text-xs text-stone-400">
              No downloads detected yet. Files downloaded inside Mandarin Browser are saved straight to M-Disk Files.
            </div>
          ) : (
            <div className="max-h-56 overflow-y-auto divide-y divide-white/10">
              {downloads.map((dl) => (
                <div key={dl.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-medium text-stone-100 truncate">{dl.filename}</div>
                    <div className="text-[11px] text-stone-400 font-mono truncate">
                      {dl.byteSize} B · {dl.mimeType}
                    </div>
                  </div>
                  {onOpenDownloadsFolder && (
                    <button
                      type="button"
                      onClick={() => {
                        setDownloadsOpen(false);
                        onOpenDownloadsFolder();
                      }}
                      className="px-2 py-1 rounded bg-[#323238] hover:bg-[#3E3E46] text-[11px] text-stone-200 shrink-0 cursor-pointer"
                    >
                      View
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Import File Dialog: M-Disk File Manager or Host System File Manager */}
      {fileChooser && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Import File to Mandarin Browser"
          data-testid="browser-file-import-modal"
          className="absolute inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-3"
        >
          <div className="w-full max-w-[480px] bg-[#202024] border border-white/15 rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[92%]">
            <div className="px-3.5 py-2.5 bg-[#26262B] border-b border-white/10 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-xs font-semibold text-white">
                  Import File to Website
                </h3>
                <p className="text-[11px] text-stone-400 truncate">
                  {fileChooser.url} · {fileChooser.multiple ? 'Multiple files' : 'Single file'} ({fileChooser.accept})
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleCancelFileImport()}
                aria-label="Cancel file import"
                className="p-1 text-stone-400 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Source Selector Tabs */}
            <div className="px-3.5 pt-2.5 flex items-center gap-1.5 border-b border-white/10 pb-2.5 bg-[#1C1C20]">
              {mdisk && (
                <button
                  type="button"
                  data-testid="import-source-mdisk"
                  onClick={() => {
                    setImportSourceTab('mdisk');
                    setImportError(null);
                  }}
                  aria-pressed={importSourceTab === 'mdisk'}
                  className={`flex-1 px-2.5 py-1.5 rounded-md text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                    importSourceTab === 'mdisk'
                      ? 'bg-[#E95420] text-white'
                      : 'bg-[#2C2C32] text-stone-300 hover:bg-[#36363E]'
                  }`}
                >
                  <HardDrive className="w-3.5 h-3.5" />
                  M-Disk File Manager
                </button>
              )}
              <button
                type="button"
                data-testid="import-source-system"
                onClick={() => {
                  setImportSourceTab('system');
                  setImportError(null);
                }}
                aria-pressed={importSourceTab === 'system'}
                className={`flex-1 px-2.5 py-1.5 rounded-md text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  importSourceTab === 'system'
                    ? 'bg-[#E95420] text-white'
                    : 'bg-[#2C2C32] text-stone-300 hover:bg-[#36363E]'
                }`}
              >
                <Upload className="w-3.5 h-3.5" />
                System File Manager
              </button>
            </div>

            {importError && (
              <div className="px-3.5 py-1.5 bg-[#E01B24]/20 border-b border-[#E01B24]/40 text-[11px] text-red-200">
                {importError}
              </div>
            )}

            {importSourceTab === 'mdisk' && mdisk ? (
              <div className="flex flex-col min-h-0 flex-1">
                <div className="px-3.5 py-2 border-b border-white/10 flex items-center justify-between gap-2 bg-[#1A1A1E]">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <button
                      type="button"
                      disabled={importCwd === '/'}
                      onClick={() => {
                        const parent = importCwd.slice(0, importCwd.lastIndexOf('/')) || '/';
                        setImportCwd(parent);
                        setSelectedMDiskPaths([]);
                      }}
                      aria-label="Up M-Disk directory"
                      className="p-1 rounded bg-[#2C2C32] hover:bg-[#383840] disabled:opacity-40 text-stone-200 cursor-pointer"
                    >
                      <ArrowUp className="w-3 h-3" />
                    </button>
                    <span className="font-mono text-[11px] text-[#F68E68] truncate">{importCwd}</span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setImportCwd('/home/citruser');
                        setSelectedMDiskPaths([]);
                      }}
                      className="px-2 py-0.5 rounded bg-[#2C2C32] hover:bg-[#383840] text-[11px] text-stone-200 cursor-pointer"
                    >
                      Home
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setImportCwd('/home/citruser/Downloads');
                        setSelectedMDiskPaths([]);
                      }}
                      className="px-2 py-0.5 rounded bg-[#2C2C32] hover:bg-[#383840] text-[11px] text-stone-200 cursor-pointer"
                    >
                      Downloads
                    </button>
                  </div>
                </div>

                <div className="overflow-y-auto max-h-56 divide-y divide-white/5">
                  {mdisk.listDir(importCwd).length === 0 ? (
                    <div className="py-6 text-center text-xs text-stone-500">
                      This M-Disk directory is empty
                    </div>
                  ) : (
                    mdisk.listDir(importCwd).map((entry) => {
                      const selected = selectedMDiskPaths.includes(entry.path);
                      return (
                        <button
                          key={entry.path}
                          type="button"
                          onClick={() => {
                            if (entry.type === 'dir') {
                              setImportCwd(entry.path);
                              setSelectedMDiskPaths([]);
                              return;
                            }
                            if (fileChooser.multiple) {
                              setSelectedMDiskPaths((prev) =>
                                prev.includes(entry.path)
                                  ? prev.filter((p) => p !== entry.path)
                                  : [...prev, entry.path],
                              );
                            } else {
                              setSelectedMDiskPaths([entry.path]);
                            }
                          }}
                          className={`w-full px-3.5 py-2 flex items-center justify-between gap-2 text-left text-xs transition-colors cursor-pointer ${
                            selected ? 'bg-[#E95420]/20 text-white' : 'hover:bg-white/5 text-stone-200'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            {entry.type === 'dir' ? (
                              <Folder className="w-4 h-4 text-[#E95420] shrink-0" />
                            ) : (
                              <FileText className="w-4 h-4 text-stone-400 shrink-0" />
                            )}
                            <span className="truncate">{entry.name}</span>
                          </div>
                          <div className="flex items-center gap-2 shrink-0 text-[11px] text-stone-400 font-mono">
                            {entry.type === 'file' ? `${entry.size} B` : 'DIR'}
                            {selected && <Check className="w-3.5 h-3.5 text-[#57E389]" />}
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>

                <div className="px-3.5 py-2.5 bg-[#1A1A1E] border-t border-white/10 flex items-center justify-between gap-2">
                  <span className="text-[11px] text-stone-400 truncate">
                    {selectedMDiskPaths.length === 0
                      ? 'Select a file from M-Disk to import'
                      : `${selectedMDiskPaths.length} file(s) selected`}
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleCancelFileImport()}
                      className="px-2.5 py-1 rounded bg-[#2C2C32] hover:bg-[#383840] text-xs text-stone-200 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={selectedMDiskPaths.length === 0 || importingFiles}
                      onClick={() => void handleImportSelectedFromMDisk()}
                      data-testid="confirm-mdisk-import-btn"
                      className="px-3 py-1 rounded bg-[#26A269] hover:bg-[#2EC27E] disabled:opacity-45 text-xs font-semibold text-white cursor-pointer"
                    >
                      {importingFiles ? 'Importing...' : 'Import File'}
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="p-4 space-y-3">
                <input
                  ref={systemImportInputRef}
                  type="file"
                  multiple={fileChooser.multiple}
                  accept={fileChooser.accept}
                  data-testid="system-file-input"
                  onChange={(e) => {
                    void handleImportFromSystemFiles(e.target.files);
                    e.target.value = '';
                  }}
                  className="hidden"
                />
                <div className="rounded-lg border border-dashed border-white/20 bg-[#18181C] p-5 text-center space-y-2.5">
                  <Upload className="w-6 h-6 text-[#E95420] mx-auto" />
                  <div className="text-xs font-medium text-stone-100">
                    Pick a file from your computer&apos;s System File Manager
                  </div>
                  <p className="text-[11px] text-stone-400">
                    Selected files are transferred securely into the Puppeteer Chromium page input (up to 5 MB each).
                  </p>
                  <button
                    type="button"
                    disabled={importingFiles}
                    onClick={() => systemImportInputRef.current?.click()}
                    data-testid="choose-system-file-btn"
                    className="px-3.5 py-1.5 rounded-md bg-[#E95420] hover:bg-[#F26D3D] disabled:opacity-50 text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    {importingFiles ? 'Uploading...' : 'Browse System File Manager...'}
                  </button>
                </div>

                {mdisk && (
                  <label className="flex items-center gap-2 text-xs text-stone-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={alsoSaveToMDisk}
                      onChange={(e) => setAlsoSaveToMDisk(e.target.checked)}
                      className="accent-[#E95420]"
                    />
                    Also save copy to M-Disk (/home/citruser/Downloads)
                  </label>
                )}

                <div className="flex justify-end pt-1">
                  <button
                    type="button"
                    onClick={() => void handleCancelFileImport()}
                    className="px-3 py-1 rounded bg-[#2C2C32] hover:bg-[#383840] text-xs text-stone-200 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {displayError && (
        <div className="px-3 py-1.5 bg-[#E01B24]/20 border-b border-[#E01B24]/40 text-xs text-red-200">
          {displayError}
        </div>
      )}

      {/* Mandarin Browser Viewport: Live CEF Screencast OR CEF Embedded Engine */}
      {isEmbedded ? (
        <div
          data-testid="chromium-browser-viewport"
          data-chromium-connected="true"
          data-browser-runtime="cef-embedded"
          className="flex-1 min-h-0 flex flex-col bg-[#121215] overflow-hidden"
        >
          {browserState.config.networkProfile === 'offline' ? (
            <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-2">
              <div className="text-sm font-semibold text-white">Mandarin Browser is Offline</div>
              <p className="text-xs text-stone-400">
                Switch the network speed profile from Offline to Fast 4G or Unthrottled to reconnect.
              </p>
            </div>
          ) : staticPortal ? (
            <iframe
              key={`${browserState.url}-${staticReloadNonce}`}
              ref={staticIframeRef}
              title={staticPortal.title}
              srcDoc={staticPortal.html}
              allow={staticIframeAllow}
              className="w-full flex-1 border-0 bg-[#141418]"
            />
          ) : (
            <iframe
              key={`${browserState.url}-${staticReloadNonce}`}
              ref={staticIframeRef}
              title={browserState.title || browserState.url}
              src={browserState.url}
              allow={staticIframeAllow}
              className="w-full flex-1 border-0 bg-white"
              sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-downloads"
            />
          )}
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex bg-[#141416] overflow-hidden">
          <div
            ref={viewportRef}
            tabIndex={0}
            aria-label="Mandarin Browser viewport"
            data-testid="chromium-browser-viewport"
            data-chromium-connected={browserState.connected ? 'true' : 'false'}
            data-browser-runtime="cef-native"
            data-network-profile={browserState.config.networkProfile}
            data-hw-accel={browserState.config.hardwareAcceleration ? 'true' : 'false'}
            data-gpu-accel={browserState.config.graphicsAcceleration ? 'true' : 'false'}
            data-audio-enabled={browserState.config.audioEnabled ? 'true' : 'false'}
            data-scroll-y={browserState.scrollY}
            onMouseMove={(e) => {
              const now = performance.now();
              if (now - lastMoveSentRef.current < 80) return;
              lastMoveSentRef.current = now;
              const { x, y } = toViewportCoords(e);
              void sendInput({ type: 'mousemove', x, y });
            }}
            onMouseDown={(e) => {
              apuRef.current.unlockAudio();
              setPermissionsOpen(false);
              setDownloadsOpen(false);
              viewportRef.current?.focus();
              const { x, y } = toViewportCoords(e);
              void sendInput({ type: 'mousedown', x, y });
            }}
            onMouseUp={(e) => {
              const { x, y } = toViewportCoords(e);
              void sendInput({ type: 'mouseup', x, y });
            }}
            onWheel={handleViewportWheel}
            onKeyDown={handleViewportKeyDown}
            onKeyUp={handleViewportKeyUp}
            className="flex-1 min-w-0 h-full relative flex items-center justify-center bg-[#121215] focus:outline-none overflow-hidden"
          >
            {frameB64 ? (
              <img
                ref={imgRef}
                data-testid="chromium-browser-frame"
                src={`data:image/jpeg;base64,${frameB64}`}
                alt={browserState.title || 'Mandarin Browser Viewport'}
                draggable={false}
                className="w-full h-full object-contain pointer-events-none select-none"
              />
            ) : (
              <div className="text-xs text-stone-400">
                {browserState.launching
                  ? 'Launching Mandarin Browser (Chromium Embedded Framework CEF)...'
                  : 'Waiting for Mandarin Browser frame...'}
              </div>
            )}
          </div>

          {/* Dedicated Smooth Scroll Rail */}
          <div className="w-7 bg-[#1B1B1F] border-l border-white/10 flex flex-col items-center justify-between py-1.5 shrink-0">
            <button
              type="button"
              aria-label="Scroll Up"
              onClick={() => void sendInput({ type: 'wheel', deltaX: 0, deltaY: -260 })}
              className="w-5 h-5 rounded hover:bg-white/10 text-stone-300 flex items-center justify-center cursor-pointer"
            >
              <ChevronUp className="w-3.5 h-3.5" />
            </button>

            <input
              type="range"
              aria-label="Page scroll position"
              min={0}
              max={maxScroll}
              value={Math.min(browserState.scrollY, maxScroll)}
              disabled={!canScroll}
              onChange={(e) => {
                const val = Number(e.target.value);
                const ratio = maxScroll > 0 ? val / maxScroll : 0;
                void sendInput({ type: 'scrollTo', ratio });
              }}
              style={{ writingMode: 'vertical-lr' as React.CSSProperties['writingMode'] }}
              className="flex-1 w-3 accent-[#E95420] my-1"
            />

            <button
              type="button"
              aria-label="Scroll Down"
              onClick={() => void sendInput({ type: 'wheel', deltaX: 0, deltaY: 260 })}
              className="w-5 h-5 rounded hover:bg-white/10 text-stone-300 flex items-center justify-center cursor-pointer"
            >
              <ChevronDown className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Quiet Unboxed Footer Status Line */}
      <div className="px-3 py-1 bg-[#18181B] border-t border-white/10 flex items-center justify-between text-[11px] text-stone-400">
        <span className="truncate">{browserState.title || browserState.url}</span>
        <span className="whitespace-nowrap shrink-0">
          Mandarin Browser (CEF {isEmbedded ? 'Embedded Engine' : 'Native Engine'}) ·{' '}
          {BROWSER_NETWORK_PROFILES[browserState.config.networkProfile].label} · Ctrl+L/R/A/C/X/V/Z/Y
        </span>
      </div>
    </div>
  );
};
