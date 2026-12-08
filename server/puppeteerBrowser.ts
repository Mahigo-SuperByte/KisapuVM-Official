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
  validateImportFileList,
  type BrowserDownloadRecord,
  type BrowserFileChooserRequest,
  type BrowserPermissionKey,
  type BrowserPermissionsMap,
} from '../src/vm/browserCapabilities';

export type CefEngineMode = 'cef-native' | 'cef-embedded';

export interface BrowserStateSnapshot {
  connected: boolean;
  launching: boolean;
  engine: CefEngineMode;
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

function buildVirtualHardwareScript(initialPerms: BrowserPermissionsMap): string {
  const serializedPerms = JSON.stringify(initialPerms);
  return `(function(initialPerms) {
  var w = window;
  w.__mosambiPermissions = Object.assign({}, initialPerms || {});
  w.__mosambiApplyPermissions = function(next) {
    w.__mosambiPermissions = Object.assign({}, w.__mosambiPermissions || {}, next || {});
  };

  function getPermSetting(key) {
    return (w.__mosambiPermissions && w.__mosambiPermissions[key]) || 'ask';
  }

  // 1. navigator.permissions.query override
  try {
    if (navigator.permissions && typeof navigator.permissions.query === 'function') {
      var origQuery = navigator.permissions.query.bind(navigator.permissions);
      var permMap = {
        microphone: 'microphone',
        camera: 'camera',
        geolocation: 'geolocation',
        notifications: 'notifications',
        'clipboard-read': 'clipboard',
        'clipboard-write': 'clipboard',
        midi: 'midi'
      };
      navigator.permissions.query = function(desc) {
        var name = String((desc && desc.name) || '');
        var permKey = permMap[name];
        if (!permKey) return origQuery(desc);
        var setting = getPermSetting(permKey);
        var mappedState = setting === 'allow' ? 'granted' : setting === 'block' ? 'denied' : 'prompt';
        return origQuery(desc).then(function(realStatus) {
          return Object.create(realStatus, {
            state: { get: function() { return mappedState; } }
          });
        }).catch(function() {
          return {
            state: mappedState,
            name: name,
            onchange: null,
            addEventListener: function() {},
            removeEventListener: function() {},
            dispatchEvent: function() { return false; }
          };
        });
      };
    }
  } catch (e) {}

  // 2. Microphone & Webcam guard (getUserMedia)
  try {
    if (navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function') {
      var origGetUserMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia = function(constraints) {
        var wantsAudio = Boolean(constraints && constraints.audio);
        var wantsVideo = Boolean(constraints && constraints.video);
        if (wantsAudio) {
          var micState = getPermSetting('microphone');
          if (micState === 'block') {
            return Promise.reject(new DOMException('Microphone permission blocked in Mandarin Browser.', 'NotAllowedError'));
          }
          if (micState === 'ask') {
            if (typeof w.__mosambiPermissionPrompt === 'function') {
              w.__mosambiPermissionPrompt('microphone', window.location.href);
            }
            return Promise.reject(new DOMException('Microphone permission requires approval in Mandarin Browser.', 'NotAllowedError'));
          }
        }
        if (wantsVideo) {
          var camState = getPermSetting('camera');
          if (camState === 'block') {
            return Promise.reject(new DOMException('Webcam permission blocked in Mandarin Browser.', 'NotAllowedError'));
          }
          if (camState === 'ask') {
            if (typeof w.__mosambiPermissionPrompt === 'function') {
              w.__mosambiPermissionPrompt('camera', window.location.href);
            }
            return Promise.reject(new DOMException('Webcam permission requires approval in Mandarin Browser.', 'NotAllowedError'));
          }
        }
        return origGetUserMedia(constraints);
      };
    }
  } catch (e) {}

  // 3. Location guard (Geolocation API)
  try {
    if (navigator.geolocation && typeof navigator.geolocation.getCurrentPosition === 'function') {
      var origGeo = navigator.geolocation.getCurrentPosition.bind(navigator.geolocation);
      navigator.geolocation.getCurrentPosition = function(success, error, options) {
        var locState = getPermSetting('geolocation');
        if (locState !== 'allow') {
          if (locState === 'ask' && typeof w.__mosambiPermissionPrompt === 'function') {
            w.__mosambiPermissionPrompt('geolocation', window.location.href);
          }
          if (typeof error === 'function') {
            error({
              code: 1,
              message: locState === 'block'
                ? 'Location permission blocked in Mandarin Browser.'
                : 'Location permission requires approval in Mandarin Browser.',
              PERMISSION_DENIED: 1,
              POSITION_UNAVAILABLE: 2,
              TIMEOUT: 3
            });
          }
          return;
        }
        var settled = false;
        var timer = window.setTimeout(function() {
          if (settled) return;
          settled = true;
          if (typeof success === 'function') {
            success({
              coords: {
                latitude: 37.3861,
                longitude: -122.0839,
                accuracy: 25,
                altitude: null,
                altitudeAccuracy: null,
                heading: null,
                speed: null,
                toJSON: function() { return this; }
              },
              timestamp: Date.now(),
              toJSON: function() { return this; }
            });
          }
        }, 80);
        try {
          origGeo(
            function(pos) {
              if (settled) return;
              settled = true;
              clearTimeout(timer);
              if (typeof success === 'function') success(pos);
            },
            function() {},
            options
          );
        } catch (e) {}
      };
    }
  } catch (e) {}

  // 4. Notifications & MIDI guards
  try {
    if (typeof w.Notification === 'function' && typeof w.Notification.requestPermission === 'function') {
      var origReqNotif = w.Notification.requestPermission.bind(w.Notification);
      w.Notification.requestPermission = function(cb) {
        var st = getPermSetting('notifications');
        var res = st === 'allow' ? 'granted' : 'denied';
        if (st === 'ask' && typeof w.__mosambiPermissionPrompt === 'function') {
          w.__mosambiPermissionPrompt('notifications', window.location.href);
        }
        if (st === 'allow') {
          return origReqNotif(cb).catch(function() { return 'granted'; });
        }
        if (typeof cb === 'function') cb(res);
        return Promise.resolve(res);
      };
    }
  } catch (e) {}

  try {
    if (typeof navigator.requestMIDIAccess === 'function') {
      var origMidi = navigator.requestMIDIAccess.bind(navigator);
      navigator.requestMIDIAccess = function(opts) {
        var st = getPermSetting('midi');
        if (st !== 'allow') {
          if (st === 'ask' && typeof w.__mosambiPermissionPrompt === 'function') {
            w.__mosambiPermissionPrompt('midi', window.location.href);
          }
          return Promise.reject(new DOMException('MIDI access denied in Mandarin Browser.', 'SecurityError'));
        }
        return origMidi(opts);
      };
    }
  } catch (e) {}

  // 5. Virtual YuzAUD Sound Card: WebAudio PCM + <audio>/<video> + Oscillator + TTS
  try {
    if (w.__mosambiAudioCardInstalled) return;
    w.__mosambiAudioCardInstalled = true;

    var B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    function encodePcmChunk(floatArr, step) {
      var outCount = Math.floor(floatArr.length / step);
      if (outCount <= 0) return null;
      var peak = 0;
      for (var i = 0; i < floatArr.length; i++) {
        var a = Math.abs(floatArr[i]);
        if (a > peak) peak = a;
      }
      if (peak < 0.0012) return null;

      var bytes = new Uint8Array(outCount * 2);
      var dv = new DataView(bytes.buffer);
      for (var j = 0; j < outCount; j++) {
        var base = j * step;
        var sum = 0;
        for (var k = 0; k < step; k++) sum += floatArr[base + k];
        var avg = Math.max(-1, Math.min(1, sum / step));
        var s16 = avg < 0 ? Math.round(avg * 32768) : Math.round(avg * 32767);
        dv.setInt16(j * 2, s16, true);
      }
      var out = '';
      for (var n = 0; n < bytes.length; n += 3) {
        var b0 = bytes[n] || 0;
        var b1 = bytes[n + 1] || 0;
        var b2 = bytes[n + 2] || 0;
        var t = (b0 << 16) | (b1 << 8) | b2;
        out += B64[(t >> 18) & 63];
        out += B64[(t >> 12) & 63];
        out += n + 1 < bytes.length ? B64[(t >> 6) & 63] : '=';
        out += n + 2 < bytes.length ? B64[t & 63] : '=';
      }
      return out;
    }

    var lastPcmAt = 0;
    var internalNodes = new WeakSet();
    var ctxBusMap = new WeakMap();
    var origConnect = AudioNode.prototype.connect;
    var origDisconnect = AudioNode.prototype.disconnect;

    function ensureBus(ctx) {
      var existing = ctxBusMap.get(ctx);
      if (existing) return existing;
      if (!ctx || typeof ctx.createScriptProcessor !== 'function') return null;
      try {
        var busGain = ctx.createGain();
        var proc = ctx.createScriptProcessor(2048, 1, 1);
        internalNodes.add(busGain);
        internalNodes.add(proc);

        var step = ctx.sampleRate > 24000 ? 2 : 1;
        var outRate = Math.round(ctx.sampleRate / step);

        proc.onaudioprocess = function(ev) {
          try {
            var inData = ev.inputBuffer.getChannelData(0);
            var outData = ev.outputBuffer.getChannelData(0);
            outData.set(inData);
            var emit = w.__mosambiYuzAudEmit;
            if (!emit) return;
            var pcmBase64 = encodePcmChunk(inData, step);
            if (pcmBase64) {
              lastPcmAt = Date.now();
              emit({ kind: 'pcm', pcmBase64: pcmBase64, sampleRate: outRate });
            }
          } catch (err) {}
        };

        origConnect.call(busGain, proc);
        origConnect.call(proc, ctx.destination);
        ctxBusMap.set(ctx, busGain);
        return busGain;
      } catch (err) {
        return null;
      }
    }

    AudioNode.prototype.connect = function(dest) {
      try {
        var ctx = this.context;
        if (ctx && dest === ctx.destination && !internalNodes.has(this)) {
          var bus = ensureBus(ctx);
          if (bus) {
            if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
              ctx.resume().catch(function() {});
            }
            var nextArgs = [bus];
            for (var i = 1; i < arguments.length; i++) nextArgs.push(arguments[i]);
            return origConnect.apply(this, nextArgs);
          }
        }
      } catch (err) {}
      return origConnect.apply(this, arguments);
    };

    AudioNode.prototype.disconnect = function() {
      try {
        var ctx = this.context;
        if (ctx && arguments[0] === ctx.destination && !internalNodes.has(this)) {
          var bus = ctxBusMap.get(ctx);
          if (bus) {
            var nextArgs = [bus];
            for (var i = 1; i < arguments.length; i++) nextArgs.push(arguments[i]);
            return origDisconnect.apply(this, nextArgs);
          }
        }
      } catch (err) {}
      return origDisconnect.apply(this, arguments);
    };

    var origOscStart = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function(when) {
      try {
        var freq = Math.round((this.frequency && this.frequency.value) || 440);
        var t = this.type;
        var wave = (t === 'sine' || t === 'square' || t === 'sawtooth' || t === 'triangle') ? t : 'triangle';
        var delayMs = Math.max(0, (((when || 0) - (this.context ? this.context.currentTime : 0)) * 1000));
        window.setTimeout(function() {
          if (Date.now() - lastPcmAt > 140 && typeof w.__mosambiYuzAudEmit === 'function') {
            w.__mosambiYuzAudEmit({ kind: 'tone', freq: freq, durationMs: 130, wave: wave });
          }
        }, Math.min(2000, delayMs + 95));
      } catch (err) {}
      return origOscStart.apply(this, when !== undefined ? [when] : []);
    };

    var sharedMediaCtx = null;
    var wiredMedia = new WeakSet();
    function wireMediaEl(el) {
      if (wiredMedia.has(el)) {
        if (sharedMediaCtx && sharedMediaCtx.state === 'suspended') {
          sharedMediaCtx.resume().catch(function() {});
        }
        return;
      }
      var Ctor = w.AudioContext || w.webkitAudioContext;
      if (!Ctor) return;
      if (!sharedMediaCtx || sharedMediaCtx.state === 'closed') {
        sharedMediaCtx = new Ctor();
      }
      if (sharedMediaCtx.state === 'suspended') {
        sharedMediaCtx.resume().catch(function() {});
      }
      var src = sharedMediaCtx.createMediaElementSource(el);
      src.connect(sharedMediaCtx.destination);
      wiredMedia.add(el);
    }

    var origMediaPlay = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function() {
      try {
        wireMediaEl(this);
      } catch (err) {}
      return origMediaPlay.apply(this, arguments);
    };

    document.addEventListener('play', function(ev) {
      if (ev.target instanceof HTMLMediaElement) {
        try {
          wireMediaEl(ev.target);
        } catch (err) {}
      }
    }, true);

    if (typeof window.speechSynthesis !== 'undefined' && typeof window.speechSynthesis.speak === 'function') {
      var origSpeak = window.speechSynthesis.speak.bind(window.speechSynthesis);
      window.speechSynthesis.speak = function(utterance) {
        try {
          if (typeof w.__mosambiYuzAudEmit === 'function' && utterance && utterance.text) {
            w.__mosambiYuzAudEmit({
              kind: 'tts',
              text: utterance.text,
              lang: utterance.lang,
              rate: utterance.rate,
              pitch: utterance.pitch
            });
          }
        } catch (err) {}
        return origSpeak(utterance);
      };
    }
  } catch (e) {}
})(${serializedPerms});`;
}

export class CefBrowserController extends EventEmitter {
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
  private engineMode: CefEngineMode = 'cef-native';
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
  private dataDir = path.resolve(process.env.MANDUCK_DATA_DIR || path.resolve(process.cwd(), 'data'));
  private downloadsDir = path.join(this.dataDir, 'downloads');
  private uploadsDir = path.join(this.dataDir, 'uploads');
  private pendingDownloads = new Map<
    string,
    { url: string; suggestedFilename: string; receivedBytes: number; totalBytes: number }
  >();
  private downloads: BrowserDownloadRecord[] = [];
  private pendingFileChooser: {
    id: string;
    url: string;
    multiple: boolean;
    accept: string;
    backendNodeId?: number;
    frameId?: string;
  } | null = null;
  private activeUploadTempDirs = new Set<string>();

  constructor(port: number = 3000) {
    super();
    this.portalOrigin = `http://127.0.0.1:${port}`;
    this.executablePath = CefBrowserController.detectChromiumExecutable();
    this.engineMode = this.executablePath ? 'cef-native' : 'cef-embedded';
  }

  private static findExecutableInDir(dir: string, targets: string[], depth = 0): string | null {
    if (depth > 4) return null;
    try {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isFile() && targets.some((t) => full.endsWith(t))) {
          return full;
        }
        if (entry.isDirectory()) {
          const res = CefBrowserController.findExecutableInDir(full, targets, depth + 1);
          if (res) return res;
        }
      }
    } catch {}
    return null;
  }

  public static detectChromiumExecutable(): string | null {
    const candidates = [
      process.env.CEF_EXECUTABLE_PATH,
      process.env.CEF_PATH,
      process.env.PUPPETEER_EXECUTABLE_PATH,
      process.env.CHROME_PATH,
      process.env.CHROMIUM_PATH,
      '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell',
      '/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell',
      '/usr/bin/chromium',
      '/usr/bin/chromium-browser',
      '/usr/bin/google-chrome',
      '/usr/bin/chrome',
      '/opt/google/chrome/chrome',
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    ].filter((p): p is string => Boolean(p));

    for (const p of candidates) {
      if (fs.existsSync(p)) return p;
    }

    const searchDirs = [
      '/ms-playwright',
      path.join(process.env.HOME || '/root', '.cache', 'ms-playwright'),
    ];

    for (const dir of searchDirs) {
      if (!fs.existsSync(dir)) continue;
      const found = CefBrowserController.findExecutableInDir(dir, [
        'chrome-headless-shell',
        'chrome-linux/chrome',
        'chromium',
        'chrome',
      ]);
      if (found) return found;
    }

    return null;
  }

  public detectChromiumExecutable(): string | null {
    return CefBrowserController.detectChromiumExecutable();
  }

  public getSnapshot(): BrowserStateSnapshot {
    return this.getState();
  }

  public getState(): BrowserStateSnapshot {
    const isConnected =
      this.engineMode === 'cef-native'
        ? Boolean(this.browser && this.page && !this.page.isClosed())
        : true;

    return {
      connected: isConnected,
      launching: this.launching,
      engine: this.engineMode,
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

  public getPendingFileChooser(): BrowserFileChooserRequest | null {
    if (!this.pendingFileChooser) return null;
    return {
      id: this.pendingFileChooser.id,
      url: this.pendingFileChooser.url,
      multiple: this.pendingFileChooser.multiple,
      accept: this.pendingFileChooser.accept,
    };
  }

  public async ensureStarted(): Promise<void> {
    if (this.engineMode === 'cef-embedded') return;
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
        // CEF Embedded fallback when no native binary is present in the environment
        this.engineMode = 'cef-embedded';
        this.launching = false;
        this.lastError = null;
        this.emit('state', this.getState());
        return;
      }

      this.engineMode = 'cef-native';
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

      const virtualHardwareScript = buildVirtualHardwareScript(this.config.permissions);
      await page.evaluateOnNewDocument(virtualHardwareScript);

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

      // Intercept native file chooser dialogs so M-Disk File Manager or System File Manager can supply files
      await cdp.send('DOM.enable').catch(() => {});
      await cdp.send('Page.enable').catch(() => {});
      await cdp.send('Page.setInterceptFileChooserDialog', { enabled: true }).catch(() => {});

      cdp.on('Page.fileChooserOpened', async (ev) => {
        let accept = '*/*';
        if (ev.backendNodeId) {
          try {
            const desc = await cdp.send('DOM.describeNode', { backendNodeId: ev.backendNodeId });
            const attrs = desc?.node?.attributes || [];
            for (let i = 0; i < attrs.length - 1; i += 2) {
              if (attrs[i] === 'accept' && attrs[i + 1]) {
                accept = attrs[i + 1];
                break;
              }
            }
          } catch {}
        }
        const req = {
          id: `fc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
          url: this.currentUrl,
          multiple: ev.mode === 'selectMultiple',
          accept,
          backendNodeId: ev.backendNodeId,
          frameId: ev.frameId,
        };
        this.pendingFileChooser = req;
        this.emit('file-chooser', {
          id: req.id,
          url: req.url,
          multiple: req.multiple,
          accept: req.accept,
        } satisfies BrowserFileChooserRequest);
      });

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
      console.warn('[CEF] Native Chromium host launch failed, falling back to CEF Embedded Web Engine:', err);
      this.engineMode = 'cef-embedded';
      this.lastError = null;
    } finally {
      this.launching = false;
      this.emit('state', this.getState());
    }
  }

  public async setEngineMode(
    mode: CefEngineMode,
  ): Promise<{ ok: boolean; error?: string; state: BrowserStateSnapshot }> {
    if (mode === this.engineMode) {
      return { ok: true, state: this.getState() };
    }
    if (mode === 'cef-native') {
      const exe = this.detectChromiumExecutable();
      if (!exe) {
        return {
          ok: false,
          error:
            'Chromium Native binary not found in environment. Operating in Chromium Embedded Framework (CEF Embedded Engine) mode.',
          state: this.getState(),
        };
      }
      this.engineMode = 'cef-native';
      this.executablePath = exe;
      await this.ensureStarted();
      return { ok: true, state: this.getState() };
    } else {
      this.engineMode = 'cef-embedded';
      this.emit('state', this.getState());
      return { ok: true, state: this.getState() };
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

    this.currentUrl = normalized.displayUrl;
    if (!skipHistoryPush) {
      this.history = [...this.history.slice(0, this.historyIndex + 1), normalized.displayUrl];
      this.historyIndex = this.history.length - 1;
    } else if (this.history.length === 0) {
      this.history = [normalized.displayUrl];
      this.historyIndex = 0;
    }

    if (this.engineMode === 'cef-embedded') {
      this.isLoading = false;
      this.lastError = null;
      this.currentTitle = normalized.displayUrl;
      this.emit('state', this.getState());
      return this.getState();
    }

    await this.ensureStarted();
    if (!this.page || this.page.isClosed()) {
      return this.getState();
    }

    this.isLoading = true;
    this.lastError = null;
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

    if (this.engineMode === 'cef-embedded') {
      this.isLoading = false;
      this.emit('state', this.getState());
      return this.getState();
    }

    await this.ensureStarted();
    if (!this.page || this.page.isClosed()) return this.getState();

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

  public async resolveFileChooserAccept(
    requestId: string,
    rawFiles: unknown,
  ): Promise<{ ok: true; filenames: string[] } | { ok: false; error: string }> {
    const chooser = this.pendingFileChooser;
    if (!chooser || (requestId && chooser.id !== requestId)) {
      return { ok: false, error: 'No active file import dialog is waiting in Mandarin Browser.' };
    }
    const validated = validateImportFileList(rawFiles, chooser.multiple);
    if (!validated.ok) {
      return validated;
    }

    const tempDir = path.join(this.uploadsDir, sanitizeDownloadFilename(chooser.id));
    fs.mkdirSync(tempDir, { recursive: true });
    this.activeUploadTempDirs.add(tempDir);

    const filePaths: string[] = [];
    const filenames: string[] = [];
    for (const f of validated.files) {
      const target = path.join(tempDir, f.name);
      fs.writeFileSync(target, f.bytes);
      filePaths.push(target);
      filenames.push(f.name);
    }

    try {
      if (this.cdp && chooser.backendNodeId) {
        await this.cdp.send('DOM.setFileInputFiles', {
          files: filePaths,
          backendNodeId: chooser.backendNodeId,
        });
      }
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to attach imported file to page input.',
      };
    }

    this.pendingFileChooser = null;
    this.emit('file-chooser-resolved', {
      id: chooser.id,
      accepted: true,
      filenames,
    });

    setTimeout(() => {
      void this.captureScreenshotFrame();
    }, 140);

    setTimeout(() => {
      try {
        fs.rmSync(tempDir, { recursive: true, force: true });
        this.activeUploadTempDirs.delete(tempDir);
      } catch {}
    }, 8000);

    return { ok: true, filenames };
  }

  public async resolveFileChooserCancel(requestId?: string): Promise<void> {
    if (!this.pendingFileChooser) return;
    if (requestId && this.pendingFileChooser.id !== requestId) return;
    const id = this.pendingFileChooser.id;
    this.pendingFileChooser = null;
    this.emit('file-chooser-resolved', {
      id,
      accepted: false,
      filenames: [],
    });
  }

  public async shutdown(): Promise<void> {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    this.pendingFileChooser = null;
    for (const dir of this.activeUploadTempDirs) {
      try {
        fs.rmSync(dir, { recursive: true, force: true });
      } catch {}
    }
    this.activeUploadTempDirs.clear();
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

export const ChromiumPuppeteerController = CefBrowserController;
export type ChromiumPuppeteerController = CefBrowserController;

export const ChromiumPuppeteerController = CefBrowserController;
export type ChromiumPuppeteerController = CefBrowserController;
