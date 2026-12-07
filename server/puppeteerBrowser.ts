import fs from 'fs';
import path from 'path';
import { EventEmitter } from 'events';
import puppeteer, { type Browser, type CDPSession, type Page } from 'puppeteer-core';
import {
  BROWSER_NETWORK_PROFILES,
  DEFAULT_BROWSER_CONFIG,
  buildChromiumLaunchArgs,
  normalizeBrowserUrl,
  type BrowserEngineConfig,
} from '../src/vm/browserConfig';
import {
  buildDownloadDiskPath,
  formatDownloadedBytesForMDisk,
  sanitizeBrowserPermissions,
  sanitizeDownloadFilename,
  toCdpGrantedPermissions,
  toCdpPermissionEntries,
  type BrowserDownloadRecord,
  type BrowserPermissionKey,
  type BrowserPermissionsMap,
} from '../src/vm/browserCapabilities';

export interface BrowserStateSnapshot {
  connected: boolean;
  launching: boolean;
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

export interface BrowserAudioEvent {
  kind: 'pcm' | 'tone' | 'tts';
  pcmBase64?: string;
  sampleRate?: number;
  freq?: number;
  durationMs?: number;
  wave?: 'sine' | 'square' | 'triangle' | 'sawtooth';
  text?: string;
  lang?: string;
  rate?: number;
  pitch?: number;
}

export interface BrowserPermissionPromptEvent {
  permission: BrowserPermissionKey;
  url: string;
  origin: string;
}

export class ChromiumPuppeteerController extends EventEmitter {
  private browser: Browser | null = null;
  private page: Page | null = null;
  private cdp: CDPSession | null = null;
  private browserCdp: CDPSession | null = null;
  private config: BrowserEngineConfig = {
    ...DEFAULT_BROWSER_CONFIG,
    permissions: { ...DEFAULT_BROWSER_CONFIG.permissions },
  };
  private viewportWidth = 910;
  private viewportHeight = 436;
  private portalOrigin = 'http://127.0.0.1:3000';
  private executablePath: string | null = null;
  private currentUrl = 'portal://home';
  private currentTitle = 'Mandarin Browser Portal';
  private isLoading = false;
  private launching = false;
  private lastError: string | null = null;
  private scrollY = 0;
  private scrollHeight = 560;
  private history: string[] = [];
  private historyIndex = -1;
  private latestFrameBase64: string | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private launchPromise: Promise<void> | null = null;
  private clipboardText = '';
  private downloadsDir = path.resolve(process.cwd(), 'data', 'downloads');
  private pendingDownloads = new Map<
    string,
    { url: string; suggestedFilename: string; receivedBytes: number; totalBytes: number }
  >();
  private downloads: BrowserDownloadRecord[] = [];

  constructor(port: number) {
    super();
    this.portalOrigin = `http://127.0.0.1:${port}`;
    this.executablePath = this.detectChromiumExecutable();
  }

  private detectChromiumExecutable(): string | null {
    const candidates = [
      process.env.PUPPETEER_EXECUTABLE_PATH,
      '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell',
      '/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell',
      '/usr/bin/chromium',
      '/usr/bin/chromium-browser',
      '/usr/bin/google-chrome',
    ].filter((p): p is string => Boolean(p));

    for (const p of candidates) {
      if (fs.existsSync(p)) return p;
    }
    return null;
  }

  public getState(): BrowserStateSnapshot {
    return {
      connected: Boolean(this.browser && this.page && !this.page.isClosed()),
      launching: this.launching,
      executablePath: this.executablePath,
      url: this.currentUrl,
      title: this.currentTitle,
      isLoading: this.isLoading,
      canGoBack: this.historyIndex > 0,
      canGoForward: this.historyIndex >= 0 && this.historyIndex < this.history.length - 1,
      scrollY: this.scrollY,
      scrollHeight: this.scrollHeight,
      viewportWidth: this.viewportWidth,
      viewportHeight: this.viewportHeight,
      config: {
        ...this.config,
        permissions: { ...this.config.permissions },
      },
      error: this.lastError,
    };
  }

  public getLatestFrame(): string | null {
    return this.latestFrameBase64;
  }

  public getDownloads(): BrowserDownloadRecord[] {
    return [...this.downloads];
  }

  public async ensureStarted(): Promise<void> {
    if (this.browser && this.page && !this.page.isClosed()) return;
    if (this.launchPromise) return this.launchPromise;
    this.launchPromise = this.launchInternal().finally(() => {
      this.launchPromise = null;
    });
    return this.launchPromise;
  }

  private async handleCompletedDownload(
    guid: string,
    meta: { url: string; suggestedFilename: string },
  ): Promise<void> {
    try {
      const safeGuid = path.basename(guid);
      const guidPath = path.join(this.downloadsDir, safeGuid);
      const namedPath = path.join(this.downloadsDir, meta.suggestedFilename);
      const targetPath = fs.existsSync(guidPath)
        ? guidPath
        : fs.existsSync(namedPath)
          ? namedPath
          : null;

      if (!targetPath) return;

      const rawBuf = fs.readFileSync(targetPath);
      const cappedBytes = new Uint8Array(
        rawBuf.buffer,
        rawBuf.byteOffset,
        Math.min(rawBuf.byteLength, 512 * 1024),
      );
      const formatted = formatDownloadedBytesForMDisk(
        cappedBytes,
        meta.suggestedFilename,
        meta.url,
      );

      try {
        fs.unlinkSync(targetPath);
      } catch {}

      const record: BrowserDownloadRecord = {
        id: `dl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        filename: meta.suggestedFilename,
        diskPath: buildDownloadDiskPath(meta.suggestedFilename),
        url: meta.url,
        mimeType: formatted.mimeType,
        byteSize: rawBuf.byteLength,
        createdAt: new Date().toISOString(),
        status: 'completed',
        content: formatted.content,
        isBinary: formatted.isBinary,
      };

      this.downloads = [record, ...this.downloads].slice(0, 25);
      this.emit('download', record);
    } catch {}
  }

  private async launchInternal(): Promise<void> {
    this.launching = true;
    this.lastError = null;
    this.emit('state', this.getState());

    try {
      const exe = this.detectChromiumExecutable();
      this.executablePath = exe;
      if (!exe) {
        throw new Error('Chromium binary not found in environment');
      }

      fs.mkdirSync(this.downloadsDir, { recursive: true });

      const args = buildChromiumLaunchArgs({
        ...this.config,
        permissions: { ...this.config.permissions, microphone: 'allow', camera: 'allow' },
      });
      this.browser = await puppeteer.launch({
        executablePath: exe,
        headless: true,
        args,
        defaultViewport: {
          width: this.viewportWidth,
          height: this.viewportHeight,
          deviceScaleFactor: 1,
        },
      });

      // Browser-level CDP session for Download Detection + Site Permissions
      const browserCdp = await this.browser.target().createCDPSession();
      this.browserCdp = browserCdp;
      await browserCdp.send('Browser.setDownloadBehavior', {
        behavior: 'allowAndName',
        downloadPath: this.downloadsDir,
        eventsEnabled: true,
      });

      browserCdp.on('Browser.downloadWillBegin', (ev) => {
        const filename = sanitizeDownloadFilename(ev.suggestedFilename || 'download.bin');
        this.pendingDownloads.set(ev.guid, {
          url: ev.url || this.currentUrl,
          suggestedFilename: filename,
          receivedBytes: 0,
          totalBytes: 0,
        });
      });

      browserCdp.on('Browser.downloadProgress', async (ev) => {
        const meta = this.pendingDownloads.get(ev.guid);
        if (!meta) return;
        meta.receivedBytes = ev.receivedBytes ?? meta.receivedBytes;
        meta.totalBytes = ev.totalBytes ?? meta.totalBytes;

        if (ev.state === 'canceled') {
          this.pendingDownloads.delete(ev.guid);
          return;
        }
        if (ev.state === 'completed') {
          this.pendingDownloads.delete(ev.guid);
          await this.handleCompletedDownload(ev.guid, meta);
        }
      });

      const page = await this.browser.newPage();
      this.page = page;
      await page.setViewport({
        width: this.viewportWidth,
        height: this.viewportHeight,
        deviceScaleFactor: 1,
      });

      // Bridge Virtual Sound Card (PCM stream, <audio>/<video>, Oscillator fallback, TTS)
      await page.exposeFunction('__mosambiYuzAudEmit', (evt: BrowserAudioEvent) => {
        if (!this.config.audioEnabled || !evt) return;
        if (evt.kind === 'pcm' && typeof evt.pcmBase64 === 'string' && evt.pcmBase64.length > 0) {
          this.emit('audio', {
            kind: 'pcm',
            pcmBase64: evt.pcmBase64,
            sampleRate: Math.max(8000, Math.min(96000, Number(evt.sampleRate) || 22050)),
          } satisfies BrowserAudioEvent);
          return;
        }
        if (evt.kind === 'tts' && typeof evt.text === 'string' && evt.text.trim()) {
          this.emit('audio', {
            kind: 'tts',
            text: evt.text.slice(0, 400),
            lang: evt.lang,
            rate: evt.rate,
            pitch: evt.pitch,
          } satisfies BrowserAudioEvent);
          return;
        }
        if (typeof evt.freq === 'number' && evt.freq > 20 && evt.freq < 18000) {
          this.emit('audio', {
            kind: 'tone',
            freq: evt.freq,
            durationMs: Math.max(40, Math.min(600, evt.durationMs || 120)),
            wave: evt.wave || 'triangle',
          } satisfies BrowserAudioEvent);
        }
      });

      // Bridge Site Permission Prompt alerts back to Mandarin Browser toolbar banner
      await page.exposeFunction(
        '__mosambiPermissionPrompt',
        (permission: BrowserPermissionKey, rawUrl?: string) => {
          let origin = '';
          try {
            origin = new URL(rawUrl || this.currentUrl).origin;
          } catch {
            origin = this.currentUrl;
          }
          this.emit('permission-prompt', {
            permission,
            url: rawUrl || this.currentUrl,
            origin,
          } satisfies BrowserPermissionPromptEvent);
        },
      );

      await page.evaluateOnNewDocument((initialPerms: BrowserPermissionsMap) => {
        try {
          const w = window as unknown as {
            __mosambiAudioCardInstalled?: boolean;
            __mosambiYuzAudEmit?: (e: unknown) => void;
            __mosambiPermissionPrompt?: (perm: string, url?: string) => void;
            __mosambiPermissions?: BrowserPermissionsMap;
            __mosambiApplyPermissions?: (next: BrowserPermissionsMap) => void;
            AudioContext?: typeof AudioContext;
            webkitAudioContext?: typeof AudioContext;
          };

          w.__mosambiPermissions = { ...initialPerms };
          w.__mosambiApplyPermissions = (next: BrowserPermissionsMap) => {
            w.__mosambiPermissions = { ...(w.__mosambiPermissions || {}), ...next };
          };

          // Enforce Microphone / Webcam / Location / Notifications / Clipboard / MIDI policies cleanly
          const getPermSetting = (key: keyof BrowserPermissionsMap) =>
            w.__mosambiPermissions?.[key] ?? 'ask';

          if (navigator.permissions && typeof navigator.permissions.query === 'function') {
            const origQuery = navigator.permissions.query.bind(navigator.permissions);
            navigator.permissions.query = (async (desc: PermissionDescriptor) => {
              const name = String(desc?.name || '');
              const mapKey: Partial<Record<string, keyof BrowserPermissionsMap>> = {
                microphone: 'microphone',
                camera: 'camera',
                geolocation: 'geolocation',
                notifications: 'notifications',
                'clipboard-read': 'clipboard',
                'clipboard-write': 'clipboard',
                midi: 'midi',
              };
              const permKey = mapKey[name];
              if (permKey) {
                const setting = getPermSetting(permKey);
                const mappedState: PermissionState =
                  setting === 'allow' ? 'granted' : setting === 'block' ? 'denied' : 'prompt';
                try {
                  const realStatus = await origQuery(desc);
                  return Object.create(realStatus, {
                    state: { get: () => mappedState },
                  });
                } catch {
                  return {
                    state: mappedState,
                    name,
                    onchange: null,
                    addEventListener() {},
                    removeEventListener() {},
                    dispatchEvent() {
                      return false;
                    },
                  } as unknown as PermissionStatus;
                }
              }
              return origQuery(desc);
            }) as Permissions['query'];
          }

          if (navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function') {
            const origGetUserMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
            navigator.mediaDevices.getUserMedia = async (constraints?: MediaStreamConstraints) => {
              const wantsAudio = Boolean(constraints?.audio);
              const wantsVideo = Boolean(constraints?.video);
              if (wantsAudio) {
                const micState = getPermSetting('microphone');
                if (micState === 'block') {
                  throw new DOMException('Microphone permission blocked in Mandarin Browser.', 'NotAllowedError');
                }
                if (micState === 'ask') {
                  w.__mosambiPermissionPrompt?.('microphone', window.location.href);
                  throw new DOMException('Microphone permission requires approval in Mandarin Browser.', 'NotAllowedError');
                }
              }
              if (wantsVideo) {
                const camState = getPermSetting('camera');
                if (camState === 'block') {
                  throw new DOMException('Webcam permission blocked in Mandarin Browser.', 'NotAllowedError');
                }
                if (camState === 'ask') {
                  w.__mosambiPermissionPrompt?.('camera', window.location.href);
                  throw new DOMException('Webcam permission requires approval in Mandarin Browser.', 'NotAllowedError');
                }
              }
              return origGetUserMedia(constraints);
            };
          }

          if (navigator.geolocation) {
            const origGeo = navigator.geolocation.getCurrentPosition.bind(navigator.geolocation);
            navigator.geolocation.getCurrentPosition = (success, error, options) => {
              const locState = getPermSetting('geolocation');
              if (locState !== 'allow') {
                if (locState === 'ask') {
                  w.__mosambiPermissionPrompt?.('geolocation', window.location.href);
                }
                error?.({
                  code: 1,
                  message:
                    locState === 'block'
                      ? 'Location permission blocked in Mandarin Browser.'
                      : 'Location permission requires approval in Mandarin Browser.',
                  PERMISSION_DENIED: 1,
                  POSITION_UNAVAILABLE: 2,
                  TIMEOUT: 3,
                } as GeolocationPositionError);
                return;
              }
              // Provide clean virtual MosambiOS coordinates if headless geo unavailable
              let settled = false;
              const timer = window.setTimeout(() => {
                if (settled) return;
                settled = true;
                success({
                  coords: {
                    latitude: 37.3861,
                    longitude: -122.0839,
                    accuracy: 25,
                    altitude: null,
                    altitudeAccuracy: null,
                    heading: null,
                    speed: null,
                    toJSON() { return this; },
                  },
                  timestamp: Date.now(),
                  toJSON() { return this; },
                } as GeolocationPosition);
              }, 80);
              origGeo(
                (pos) => {
                  if (settled) return;
                  settled = true;
                  clearTimeout(timer);
                  success(pos);
                },
                () => {},
                options,
              );
            };
          }

          if (w.__mosambiAudioCardInstalled) return;
          w.__mosambiAudioCardInstalled = true;

          const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
          const encodePcmChunk = (floatArr: Float32Array, step: number): string | null => {
            const outCount = Math.floor(floatArr.length / step);
            if (outCount <= 0) return null;
            let peak = 0;
            for (let i = 0; i < floatArr.length; i++) {
              const a = Math.abs(floatArr[i]);
              if (a > peak) peak = a;
            }
            if (peak < 0.0012) return null;

            const bytes = new Uint8Array(outCount * 2);
            const dv = new DataView(bytes.buffer);
            for (let i = 0; i < outCount; i++) {
              const base = i * step;
              let sum = 0;
              for (let k = 0; k < step; k++) sum += floatArr[base + k];
              const avg = Math.max(-1, Math.min(1, sum / step));
              const s16 = avg < 0 ? Math.round(avg * 32768) : Math.round(avg * 32767);
              dv.setInt16(i * 2, s16, true);
            }
            let out = '';
            for (let i = 0; i < bytes.length; i += 3) {
              const b0 = bytes[i] || 0;
              const b1 = bytes[i + 1] || 0;
              const b2 = bytes[i + 2] || 0;
              const t = (b0 << 16) | (b1 << 8) | b2;
              out += B64[(t >> 18) & 63];
              out += B64[(t >> 12) & 63];
              out += i + 1 < bytes.length ? B64[(t >> 6) & 63] : '=';
              out += i + 2 < bytes.length ? B64[t & 63] : '=';
            }
            return out;
          };

          let lastPcmAt = 0;
          const internalNodes = new WeakSet<AudioNode>();
          const ctxBusMap = new WeakMap<BaseAudioContext, GainNode>();
          const origConnect = AudioNode.prototype.connect as unknown as (
            this: AudioNode,
            ...args: unknown[]
          ) => AudioNode;
          const origDisconnect = AudioNode.prototype.disconnect as unknown as (
            this: AudioNode,
            ...args: unknown[]
          ) => void;

          const ensureBus = (ctx: BaseAudioContext): GainNode | null => {
            const existing = ctxBusMap.get(ctx);
            if (existing) return existing;
            if (!ctx || typeof (ctx as AudioContext).createScriptProcessor !== 'function') {
              return null;
            }
            try {
              const ac = ctx as AudioContext;
              const busGain = ac.createGain();
              const proc = ac.createScriptProcessor(2048, 1, 1);
              internalNodes.add(busGain);
              internalNodes.add(proc);

              const step = ac.sampleRate > 24000 ? 2 : 1;
              const outRate = Math.round(ac.sampleRate / step);

              proc.onaudioprocess = (ev) => {
                try {
                  const inData = ev.inputBuffer.getChannelData(0);
                  const outData = ev.outputBuffer.getChannelData(0);
                  outData.set(inData);
                  const emit = w.__mosambiYuzAudEmit;
                  if (!emit) return;
                  const pcmBase64 = encodePcmChunk(inData, step);
                  if (pcmBase64) {
                    lastPcmAt = Date.now();
                    emit({ kind: 'pcm', pcmBase64, sampleRate: outRate });
                  }
                } catch {}
              };

              origConnect.call(busGain, proc);
              origConnect.call(proc, ac.destination);
              ctxBusMap.set(ac, busGain);
              return busGain;
            } catch {
              return null;
            }
          };

          AudioNode.prototype.connect = function (
            this: AudioNode,
            dest: unknown,
            ...rest: unknown[]
          ) {
            try {
              const ctx = this.context;
              if (ctx && dest === ctx.destination && !internalNodes.has(this)) {
                const bus = ensureBus(ctx);
                if (bus) {
                  if (ctx.state === 'suspended' && typeof (ctx as AudioContext).resume === 'function') {
                    (ctx as AudioContext).resume().catch(() => {});
                  }
                  return origConnect.apply(this, [bus, ...rest]);
                }
              }
            } catch {}
            return origConnect.apply(this, [dest, ...rest]);
          } as AudioNode['connect'];

          AudioNode.prototype.disconnect = function (
            this: AudioNode,
            ...args: unknown[]
          ) {
            try {
              const ctx = this.context;
              if (ctx && args[0] === ctx.destination && !internalNodes.has(this)) {
                const bus = ctxBusMap.get(ctx);
                if (bus) {
                  return origDisconnect.apply(this, [bus, ...args.slice(1)]);
                }
              }
            } catch {}
            return origDisconnect.apply(this, args);
          } as AudioNode['disconnect'];

          // Fallback Oscillator telemetry if headless container stalls ScriptProcessor clock
          const origOscStart = OscillatorNode.prototype.start;
          OscillatorNode.prototype.start = function (this: OscillatorNode, when?: number) {
            try {
              const freq = Math.round(this.frequency?.value || 440);
              const wave = this.type === 'sine' || this.type === 'square' || this.type === 'sawtooth' || this.type === 'triangle'
                ? this.type
                : 'triangle';
              const delayMs = Math.max(0, ((when ?? 0) - (this.context?.currentTime ?? 0)) * 1000);
              window.setTimeout(() => {
                if (Date.now() - lastPcmAt > 140) {
                  w.__mosambiYuzAudEmit?.({ kind: 'tone', freq, durationMs: 130, wave });
                }
              }, Math.min(2000, delayMs + 95));
            } catch {}
            return origOscStart.apply(this, when !== undefined ? [when] : []);
          };

          // Hook <audio> and <video> tags into the Virtual AudioContext mix bus
          let sharedMediaCtx: AudioContext | null = null;
          const wiredMedia = new WeakSet<HTMLMediaElement>();
          const wireMediaEl = (el: HTMLMediaElement) => {
            if (wiredMedia.has(el)) {
              if (sharedMediaCtx && sharedMediaCtx.state === 'suspended') {
                sharedMediaCtx.resume().catch(() => {});
              }
              return;
            }
            const Ctor = w.AudioContext || w.webkitAudioContext;
            if (!Ctor) return;
            if (!sharedMediaCtx || sharedMediaCtx.state === 'closed') {
              sharedMediaCtx = new Ctor();
            }
            if (sharedMediaCtx.state === 'suspended') {
              sharedMediaCtx.resume().catch(() => {});
            }
            const src = sharedMediaCtx.createMediaElementSource(el);
            src.connect(sharedMediaCtx.destination);
            wiredMedia.add(el);
          };

          const origMediaPlay = HTMLMediaElement.prototype.play;
          HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
            try {
              wireMediaEl(this);
            } catch {}
            return origMediaPlay.apply(this);
          };

          document.addEventListener(
            'play',
            (ev) => {
              if (ev.target instanceof HTMLMediaElement) {
                try {
                  wireMediaEl(ev.target);
                } catch {}
              }
            },
            true,
          );

          // Forward Web Speech API synthesis cleanly
          if (typeof window.speechSynthesis !== 'undefined' && typeof window.speechSynthesis.speak === 'function') {
            const origSpeak = window.speechSynthesis.speak.bind(window.speechSynthesis);
            window.speechSynthesis.speak = (utterance: SpeechSynthesisUtterance) => {
              try {
                if (w.__mosambiYuzAudEmit && utterance?.text) {
                  w.__mosambiYuzAudEmit({
                    kind: 'tts',
                    text: utterance.text,
                    lang: utterance.lang,
                    rate: utterance.rate,
                    pitch: utterance.pitch,
                  });
                }
              } catch {}
              return origSpeak(utterance);
            };
          }
        } catch {}
      }, this.config.permissions);

      page.on('framenavigated', async (frame) => {
        if (frame === page.mainFrame()) {
          const raw = frame.url();
          const norm = normalizeBrowserUrl(raw, this.portalOrigin);
          this.currentUrl = norm.ok ? norm.displayUrl : raw;
          try {
            this.currentTitle = (await page.title()) || this.currentUrl;
          } catch {}
          void this.applyPermissions();
          this.emit('state', this.getState());
        }
      });

      const cdp = await page.createCDPSession();
      this.cdp = cdp;
      await this.applyNetworkProfile(this.config.networkProfile);
      await this.applyPermissions();

      cdp.on('Page.screencastFrame', async (frameObj) => {
        this.latestFrameBase64 = frameObj.data;
        this.emit('frame', frameObj.data);
        try {
          await cdp.send('Page.screencastFrameAck', { sessionId: frameObj.sessionId });
        } catch {}
      });

      await cdp.send('Page.startScreencast', {
        format: 'jpeg',
        quality: 76,
        maxWidth: this.viewportWidth,
        maxHeight: this.viewportHeight,
        everyNthFrame: 1,
      });

      if (this.pollTimer) clearInterval(this.pollTimer);
      this.pollTimer = setInterval(() => {
        void this.refreshScrollMetrics();
      }, 450);

      // Navigate initial page
      const initialTarget = this.currentUrl || 'portal://home';
      await this.navigate(initialTarget, true);
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : 'Failed to start Chromium';
    } finally {
      this.launching = false;
      this.emit('state', this.getState());
    }
  }

  private async applyPermissions(): Promise<void> {
    const perms = sanitizeBrowserPermissions(this.config.permissions);
    if (this.browserCdp) {
      try {
        await this.browserCdp.send('Browser.resetPermissions').catch(() => {});
        const granted = toCdpGrantedPermissions(perms);
        if (granted.length > 0) {
          await this.browserCdp
            .send('Browser.grantPermissions', { permissions: granted as never })
            .catch(() => {});
        }
        const entries = toCdpPermissionEntries(perms);
        for (const entry of entries) {
          await this.browserCdp
            .send('Browser.setPermission', {
              permission: { name: entry.name } as never,
              setting: entry.setting,
            })
            .catch(() => {});
        }
      } catch {}
    }

    if (this.page && !this.page.isClosed()) {
      await this.page
        .evaluate((nextPerms) => {
          const w = window as unknown as {
            __mosambiApplyPermissions?: (p: BrowserPermissionsMap) => void;
          };
          w.__mosambiApplyPermissions?.(nextPerms);
        }, perms)
        .catch(() => {});
    }
  }

  private async refreshScrollMetrics(): Promise<void> {
    if (!this.page || this.page.isClosed()) return;
    try {
      const m = await this.page.evaluate(() => ({
        y: Math.round(window.scrollY || 0),
        h: Math.max(
          document.documentElement?.scrollHeight || 0,
          document.body?.scrollHeight || 0,
          window.innerHeight || 560,
        ),
        title: document.title || '',
      }));
      const changed =
        m.y !== this.scrollY || m.h !== this.scrollHeight || (m.title && m.title !== this.currentTitle);
      this.scrollY = m.y;
      this.scrollHeight = m.h;
      if (m.title) this.currentTitle = m.title;
      if (changed) {
        this.emit('state', this.getState());
      }
    } catch {}
  }

  private async applyNetworkProfile(profileId: BrowserEngineConfig['networkProfile']): Promise<void> {
    if (!this.cdp) return;
    const profile = BROWSER_NETWORK_PROFILES[profileId] ?? BROWSER_NETWORK_PROFILES['fast-4g'];
    await this.cdp.send('Network.enable');
    await this.cdp.send('Network.emulateNetworkConditions', {
      offline: profile.offline,
      latency: profile.latency,
      downloadThroughput: profile.downloadThroughput,
      uploadThroughput: profile.uploadThroughput,
    });
  }

  private async captureScreenshotFrame(): Promise<void> {
    if (!this.page || this.page.isClosed()) return;
    try {
      const b64 = await this.page.screenshot({ type: 'jpeg', quality: 76, encoding: 'base64' });
      if (typeof b64 === 'string') {
        this.latestFrameBase64 = b64;
        this.emit('frame', b64);
      }
    } catch {}
  }

  public async navigate(rawUrl: string, skipHistoryPush = false): Promise<BrowserStateSnapshot> {
    const normalized = normalizeBrowserUrl(rawUrl, this.portalOrigin);
    if (!normalized.ok) {
      this.lastError = normalized.error;
      this.emit('state', this.getState());
      return this.getState();
    }

    await this.ensureStarted();
    if (!this.page || this.page.isClosed()) {
      return this.getState();
    }

    this.isLoading = true;
    this.lastError = null;
    this.currentUrl = normalized.displayUrl;
    if (!skipHistoryPush) {
      this.history = [...this.history.slice(0, this.historyIndex + 1), normalized.displayUrl];
      this.historyIndex = this.history.length - 1;
    } else if (this.history.length === 0) {
      this.history = [normalized.displayUrl];
      this.historyIndex = 0;
    }
    this.emit('state', this.getState());

    try {
      await this.page.goto(normalized.url, { waitUntil: 'domcontentloaded', timeout: 15000 });
      this.currentTitle = (await this.page.title()) || normalized.displayUrl;
      await this.applyPermissions();
      await this.refreshScrollMetrics();
      await this.captureScreenshotFrame();
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : 'Navigation failed';
    } finally {
      this.isLoading = false;
      this.emit('state', this.getState());
    }
    return this.getState();
  }

  public async performAction(action: 'back' | 'forward' | 'reload' | 'stop'): Promise<BrowserStateSnapshot> {
    await this.ensureStarted();
    if (!this.page || this.page.isClosed()) return this.getState();

    if (action === 'back' && this.historyIndex > 0) {
      this.historyIndex--;
      return this.navigate(this.history[this.historyIndex], true);
    }
    if (action === 'forward' && this.historyIndex < this.history.length - 1) {
      this.historyIndex++;
      return this.navigate(this.history[this.historyIndex], true);
    }
    if (action === 'reload') {
      return this.navigate(this.currentUrl, true);
    }
    if (action === 'stop' && this.cdp) {
      try {
        await this.cdp.send('Page.stopLoading');
      } catch {}
      this.isLoading = false;
      this.emit('state', this.getState());
    }
    return this.getState();
  }

  private async getSelectedText(): Promise<string> {
    if (!this.page || this.page.isClosed()) return '';
    try {
      return await this.page.evaluate(() => {
        const el = document.activeElement;
        if (
          el instanceof HTMLInputElement ||
          el instanceof HTMLTextAreaElement
        ) {
          const start = el.selectionStart ?? 0;
          const end = el.selectionEnd ?? 0;
          if (end > start) {
            return el.value.slice(start, end);
          }
        }
        return window.getSelection()?.toString() || '';
      });
    } catch {
      return '';
    }
  }

  private async runControlChord(keyCode: 'KeyA' | 'KeyC' | 'KeyX' | 'KeyZ' | 'KeyY', withShift = false): Promise<void> {
    if (!this.page || this.page.isClosed()) return;
    await this.page.keyboard.down('ControlLeft');
    if (withShift) {
      await this.page.keyboard.down('ShiftLeft');
    }
    try {
      await this.page.keyboard.press(keyCode);
    } finally {
      if (withShift) {
        await this.page.keyboard.up('ShiftLeft').catch(() => {});
      }
      await this.page.keyboard.up('ControlLeft').catch(() => {});
    }
  }

  public async handleInput(payload: {
    type:
      | 'mousemove'
      | 'mousedown'
      | 'mouseup'
      | 'click'
      | 'wheel'
      | 'keydown'
      | 'keyup'
      | 'type'
      | 'scrollTo'
      | 'shortcut'
      | 'paste';
    x?: number;
    y?: number;
    deltaX?: number;
    deltaY?: number;
    key?: string;
    text?: string;
    ratio?: number;
    shortcut?: 'selectAll' | 'copy' | 'cut' | 'undo' | 'redo';
  }): Promise<{ copiedText?: string }> {
    await this.ensureStarted();
    if (!this.page || this.page.isClosed()) return {};
    const x = Math.max(0, Math.min(this.viewportWidth - 1, Math.round(payload.x ?? 0)));
    const y = Math.max(0, Math.min(this.viewportHeight - 1, Math.round(payload.y ?? 0)));

    try {
      switch (payload.type) {
        case 'mousemove':
          await this.page.mouse.move(x, y);
          break;
        case 'mousedown':
          await this.page.mouse.move(x, y);
          await this.page.mouse.down();
          break;
        case 'mouseup':
          await this.page.mouse.move(x, y);
          await this.page.mouse.up();
          await this.captureScreenshotFrame();
          break;
        case 'click':
          await this.page.mouse.click(x, y);
          await this.refreshScrollMetrics();
          await this.captureScreenshotFrame();
          break;
        case 'wheel':
          await this.page.mouse.wheel({
            deltaX: Math.round(payload.deltaX ?? 0),
            deltaY: Math.round(payload.deltaY ?? 0),
          });
          await this.refreshScrollMetrics();
          await this.captureScreenshotFrame();
          break;
        case 'scrollTo': {
          const r = Math.max(0, Math.min(1, Number(payload.ratio ?? 0)));
          await this.page.evaluate((ratio) => {
            const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
            window.scrollTo({ top: Math.round(maxScroll * ratio), behavior: 'instant' as ScrollBehavior });
          }, r);
          await this.refreshScrollMetrics();
          await this.captureScreenshotFrame();
          break;
        }
        case 'keydown':
          if (payload.key) {
            await this.page.keyboard.down(payload.key as Parameters<Page['keyboard']['down']>[0]);
          }
          break;
        case 'keyup':
          if (payload.key) {
            await this.page.keyboard.up(payload.key as Parameters<Page['keyboard']['up']>[0]);
          }
          break;
        case 'type':
          if (payload.text) {
            await this.page.keyboard.type(payload.text);
          }
          break;
        case 'paste': {
          const pasteText =
            typeof payload.text === 'string' && payload.text.length > 0
              ? payload.text
              : this.clipboardText;
          if (pasteText.length > 0) {
            if (this.cdp) {
              await this.cdp.send('Input.insertText', { text: pasteText });
            } else {
              await this.page.keyboard.type(pasteText);
            }
            await this.captureScreenshotFrame();
          }
          break;
        }
        case 'shortcut': {
          const sc = payload.shortcut;
          if (sc === 'selectAll') {
            await this.runControlChord('KeyA');
            await this.captureScreenshotFrame();
          } else if (sc === 'copy') {
            const copiedText = await this.getSelectedText();
            if (copiedText) this.clipboardText = copiedText;
            await this.runControlChord('KeyC');
            return { copiedText };
          } else if (sc === 'cut') {
            const copiedText = await this.getSelectedText();
            if (copiedText) this.clipboardText = copiedText;
            await this.runControlChord('KeyX');
            await this.captureScreenshotFrame();
            return { copiedText };
          } else if (sc === 'undo') {
            await this.runControlChord('KeyZ');
            await this.captureScreenshotFrame();
          } else if (sc === 'redo') {
            await this.runControlChord('KeyZ', true);
            await this.runControlChord('KeyY');
            await this.captureScreenshotFrame();
          }
          break;
        }
      }
    } catch {}
    return {};
  }

  public async updateConfig(patch: Partial<BrowserEngineConfig>): Promise<BrowserStateSnapshot> {
    const needsRelaunch =
      (patch.hardwareAcceleration !== undefined &&
        patch.hardwareAcceleration !== this.config.hardwareAcceleration) ||
      (patch.graphicsAcceleration !== undefined &&
        patch.graphicsAcceleration !== this.config.graphicsAcceleration) ||
      (patch.audioEnabled !== undefined && patch.audioEnabled !== this.config.audioEnabled);

    const nextPerms = patch.permissions
      ? sanitizeBrowserPermissions({ ...this.config.permissions, ...patch.permissions })
      : this.config.permissions;

    this.config = {
      ...this.config,
      ...patch,
      permissions: nextPerms,
    };

    if (needsRelaunch) {
      await this.shutdown();
      await this.ensureStarted();
    } else {
      await this.ensureStarted();
      if (patch.networkProfile !== undefined) {
        await this.applyNetworkProfile(this.config.networkProfile);
      }
      if (patch.permissions !== undefined) {
        await this.applyPermissions();
      }
    }

    this.emit('state', this.getState());
    return this.getState();
  }

  public async shutdown(): Promise<void> {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    try {
      if (this.cdp) {
        await this.cdp.send('Page.stopScreencast').catch(() => {});
        await this.cdp.detach().catch(() => {});
      }
    } catch {}
    this.cdp = null;
    try {
      if (this.browserCdp) {
        await this.browserCdp.detach().catch(() => {});
      }
    } catch {}
    this.browserCdp = null;
    try {
      if (this.browser) {
        await this.browser.close();
      }
    } catch {}
    this.browser = null;
    this.page = null;
  }
}
