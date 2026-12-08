import fs from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import {
  chromium,
  type Browser,
  type BrowserContext,
  type Page,
  type FileChooser,
} from 'playwright';

import {
  DEFAULT_BROWSER_CONFIG,
  BROWSER_NETWORK_PROFILES,
  buildChromiumLaunchArgs,
  normalizeBrowserUrl,
  type BrowserEngineConfig,
} from '../src/vm/browserConfig';

import {
  buildDownloadDiskPath,
  formatDownloadedBytesForMDisk,
  sanitizeBrowserPermissions,
  sanitizeDownloadFilename,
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

type BrowserInput = {
  type: string;
  x?: number;
  y?: number;
  button?: 'left' | 'right' | 'middle';
  deltaX?: number;
  deltaY?: number;
  key?: string;
  text?: string;
  value?: string;
  shortcut?: string;
};

type PendingChooser = {
  request: BrowserFileChooserRequest;
  chooser: FileChooser;
};

function getPermissionNames(perms: BrowserPermissionsMap): string[] {
  const mapping: Record<BrowserPermissionKey, string[]> = {
    microphone: ['microphone'],
    camera: ['camera'],
    geolocation: ['geolocation'],
    notifications: ['notifications'],
    clipboard: ['clipboard-read', 'clipboard-write'],
    midi: ['midi'],
  };

  return Object.entries(perms)
    .filter(([, value]) => value === 'allow')
    .flatMap(([key]) => mapping[key as BrowserPermissionKey] ?? []);
}

export class PlaywrightBrowserController extends EventEmitter {
  private browser: Browser | null = null;
  private context: BrowserContext | null = null;
  private page: Page | null = null;

  private launching = false;
  private starting: Promise<void> | null = null;
  private isLoading = false;
  private lastError: string | null = null;

  private engineMode: CefEngineMode = 'cef-native';
  private executablePath: string | null = null;

  private readonly portalOrigin: string;
  private readonly downloadsDir = path.resolve(
    process.env.MDISK_DOWNLOADS_DIR || './data/browser-downloads',
  );

  private config: BrowserEngineConfig = {
    ...DEFAULT_BROWSER_CONFIG,
    permissions: { ...DEFAULT_BROWSER_CONFIG.permissions },
  };

  private latestFrame: string | null = null;
  private frameTimer: ReturnType<typeof setInterval> | null = null;

  private downloads: BrowserDownloadRecord[] = [];
  private pendingChooser: PendingChooser | null = null;

  private cachedTitle = '';
  private cachedUrl = 'portal://home';
  private cachedScrollY = 0;
  private cachedScrollHeight = 0;
  private cachedViewportWidth = 1280;
  private cachedViewportHeight = 800;
  private cachedCanGoBack = false;
  private cachedCanGoForward = false;

  constructor(port = 3000) {
    super();
    this.portalOrigin = `http://127.0.0.1:${port}`;
  }

  
public static detectChromiumExecutable(): string | null {
  const customPath =
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ||
    process.env.CHROME_PATH ||
    process.env.CHROMIUM_PATH;

  if (customPath && fs.existsSync(customPath)) {
    return customPath;
  }

  try {
    const bundledPath = chromium.executablePath();

    console.log('[Playwright] Expected Chromium path:', bundledPath);
    console.log('[Playwright] Chromium exists:', fs.existsSync(bundledPath));

    return fs.existsSync(bundledPath) ? bundledPath : null;
  } catch (error) {
    console.error('[Playwright] Chromium detection failed:', error);
    return null;
  }
}

  public detectChromiumExecutable(): string | null {
    return PlaywrightBrowserController.detectChromiumExecutable();
  }

  public getState(): BrowserStateSnapshot {
    return {
      connected: Boolean(this.browser && this.page),
      launching: this.launching,
      engine: this.engineMode,
      executablePath: this.executablePath,
      url: this.cachedUrl,
      title: this.cachedTitle,
      isLoading: this.isLoading,
      canGoBack: this.cachedCanGoBack,
      canGoForward: this.cachedCanGoForward,
      scrollY: this.cachedScrollY,
      scrollHeight: this.cachedScrollHeight,
      viewportWidth: this.cachedViewportWidth,
      viewportHeight: this.cachedViewportHeight,
      config: {
        ...this.config,
        permissions: { ...this.config.permissions },
      },
      error: this.lastError,
    };
  }

  public getLatestFrame(): string | null {
    return this.latestFrame;
  }

  public getDownloads(): BrowserDownloadRecord[] {
    return [...this.downloads];
  }

  public getPendingFileChooser(): BrowserFileChooserRequest | null {
    return this.pendingChooser?.request ?? null;
  }

  private emitState(): void {
    this.emit('state', this.getState());
  }

  private async refreshState(): Promise<void> {
    if (!this.page || this.page.isClosed()) return;

    try {
      this.cachedUrl = this.page.url() || this.cachedUrl;
      this.cachedTitle = await this.page.title().catch(() => '');

      const metrics = await this.page.evaluate(() => ({
        scrollY: window.scrollY,
        scrollHeight: document.documentElement.scrollHeight,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        canGoBack: history.length > 1,
        canGoForward: false,
      }));

      this.cachedScrollY = metrics.scrollY;
      this.cachedScrollHeight = metrics.scrollHeight;
      this.cachedViewportWidth = metrics.viewportWidth;
      this.cachedViewportHeight = metrics.viewportHeight;
      this.cachedCanGoBack = metrics.canGoBack;
      this.cachedCanGoForward = metrics.canGoForward;
    } catch {
      // The page may be navigating or closing.
    }

    this.emitState();
  }

  public async ensureStarted(): Promise<void> {
    if (this.browser && this.page && !this.page.isClosed()) return;
    if (this.starting) return this.starting;

    this.starting = this.launchInternal();

    try {
      await this.starting;
    } finally {
      this.starting = null;
    }
  }

  private async launchInternal(): Promise<void> {
    this.launching = true;
    this.lastError = null;
    this.emitState();

    try {
      fs.mkdirSync(this.downloadsDir, { recursive: true });

      this.executablePath = this.detectChromiumExecutable();

      if (!this.executablePath) {
        throw new Error(
          'Playwright Chromium is missing. Run: npx playwright install --with-deps chromium',
        );
      }

      const args = buildChromiumLaunchArgs({
        ...this.config,
        permissions: this.config.permissions,
      });

      const customPath =
        process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ||
        process.env.CHROME_PATH ||
        process.env.CHROMIUM_PATH;

      this.browser = await chromium.launch({
        headless: true,
        args,
        ...(customPath && fs.existsSync(customPath)
          ? { executablePath: customPath }
          : {}),
      });

      this.context = await this.browser.newContext({
        viewport: { width: 1280, height: 800 },
        acceptDownloads: true,
        ignoreHTTPSErrors: true,
      });

      await this.applyPermissions();

      this.page = await this.context.newPage();

      await this.page.exposeFunction(
        '__mosambiYuzAudEmit',
        (event: BrowserAudioEvent) => {
          this.emit('audio', event);
        },
      );

      await this.page.exposeFunction(
        '__mosambiPermissionPrompt',
        (permission: BrowserPermissionKey) => {
          const url = this.page?.url() || '';
          let origin = '';

          try {
            origin = new URL(url).origin;
          } catch {
            origin = '';
          }

          this.emit('permission-prompt', {
            permission,
            url,
            origin,
          } satisfies BrowserPermissionPromptEvent);
        },
      );

      await this.page.addInitScript((initialPermissions) => {
        const target = window as typeof window & {
          __mosambiPermissions?: Record<string, string>;
          __mosambiApplyPermissions?: (next: Record<string, string>) => void;
        };

        target.__mosambiPermissions = { ...initialPermissions };

        target.__mosambiApplyPermissions = (next) => {
          target.__mosambiPermissions = {
            ...(target.__mosambiPermissions || {}),
            ...(next || {}),
          };
        };
      }, this.config.permissions);

      this.page.on('load', () => {
        this.isLoading = false;
        void this.refreshState();
      });

      this.page.on('domcontentloaded', () => {
        void this.refreshState();
      });

      this.page.on('framenavigated', () => {
        void this.refreshState();
      });

      this.page.on('close', () => {
        this.isLoading = false;
        this.emitState();
      });

      this.page.on('download', (download) => {
        void this.saveDownload(download);
      });

      this.page.on('filechooser', async (chooser) => {
        try {
          const element = chooser.element();
          const accept = await element.getAttribute('accept').catch(() => '');

          const request: BrowserFileChooserRequest = {
            id: `chooser_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
            url: this.page?.url() || '',
            multiple: chooser.isMultiple(),
            accept: accept || '',
          };

          this.pendingChooser = { request, chooser };
          this.emit('file-chooser', request);
        } catch (error) {
          console.error('[Playwright] File chooser error:', error);
        }
      });

      this.startFrameCapture();

      const initial = normalizeBrowserUrl('portal://home', this.portalOrigin);

      if (initial.ok) {
        this.isLoading = true;
        await this.page.goto(initial.url, {
          waitUntil: 'domcontentloaded',
          timeout: 30000,
        });
      }

      await this.refreshState();
      this.lastError = null;
    } catch (error) {
      this.lastError =
        error instanceof Error ? error.message : String(error);

      await this.closeBrowserResources();
    } finally {
      this.launching = false;
      this.emitState();
    }
  }

  private startFrameCapture(): void {
    if (this.frameTimer) clearInterval(this.frameTimer);

    this.frameTimer = setInterval(() => {
      void this.captureFrame();
    }, 500);
  }

  private async captureFrame(): Promise<void> {
  if (!this.page || this.page.isClosed()) return;

  try {
    const image = await this.page.screenshot({
      type: 'jpeg',
      quality: 65,
      fullPage: false,
      animations: 'disabled',
    });

    // Convert screenshot bytes into a JPEG Data URI.
    const base64 = Buffer.from(image).toString('base64');
    const dataUri = `data:image/jpeg;base64,${base64}`;

    // Validate the generated frame before emitting it.
    if (!base64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) {
      throw new Error('Invalid JPEG Base64 screenshot data');
    }

    this.latestFrame = dataUri;
    this.emit('frame', dataUri);

    await this.refreshState();
  } catch (error) {
    console.error('[Playwright] JPEG frame capture failed:', error);
  }
}
  private async applyPermissions(): Promise<void> {
    if (!this.context) return;

    const permissions = getPermissionNames(this.config.permissions);

    try {
      await this.context.clearPermissions();

      if (permissions.length > 0) {
        await this.context.grantPermissions(
          permissions as Parameters<BrowserContext['grantPermissions']>[0],
        );
      }
    } catch (error) {
      console.warn('[Playwright] Some permissions were not granted:', error);
    }
  }

  private async saveDownload(download: {
    suggestedFilename(): string;
    url(): string;
    saveAs(path: string): Promise<void>;
  }): Promise<void> {
    try {
      const filename = sanitizeDownloadFilename(download.suggestedFilename());
      const destination = path.join(this.downloadsDir, filename);

      await download.saveAs(destination);

      const bytes = fs.readFileSync(destination);
      const formatted = formatDownloadedBytesForMDisk(
        new Uint8Array(bytes),
        filename,
        download.url(),
      );

      const record: BrowserDownloadRecord = {
        id: `download_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        filename,
        diskPath: buildDownloadDiskPath(filename),
        url: download.url(),
        mimeType: formatted.mimeType,
        byteSize: bytes.byteLength,
        createdAt: new Date().toISOString(),
        status: 'completed',
        content: formatted.content,
        isBinary: formatted.isBinary,
      };

      this.downloads.unshift(record);
      this.downloads = this.downloads.slice(0, 100);

      this.emit('download', record);
    } catch (error) {
      console.error('[Playwright] Download failed:', error);
    }
  }

  public async navigate(rawUrl: string): Promise<BrowserStateSnapshot> {
    await this.ensureStarted();

    if (!this.page) return this.getState();

    const normalized = normalizeBrowserUrl(rawUrl, this.portalOrigin);

    if (!normalized.ok) {
      this.lastError = normalized.error;
      this.emitState();
      return this.getState();
    }

    try {
      this.lastError = null;
      this.isLoading = true;
      this.emitState();

      await this.page.goto(normalized.url, {
        waitUntil: 'domcontentloaded',
        timeout: 45000,
      });

      this.cachedUrl = normalized.displayUrl;
      this.isLoading = false;
      await this.refreshState();
    } catch (error) {
      this.isLoading = false;
      this.lastError =
        error instanceof Error ? error.message : String(error);
      await this.refreshState();
    }

    return this.getState();
  }

  public async performAction(
    action: 'back' | 'forward' | 'reload' | 'stop',
  ): Promise<BrowserStateSnapshot> {
    await this.ensureStarted();

    if (!this.page) return this.getState();

    try {
      if (action === 'back') {
        await this.page.goBack({ waitUntil: 'domcontentloaded', timeout: 15000 });
      } else if (action === 'forward') {
        await this.page.goForward({ waitUntil: 'domcontentloaded', timeout: 15000 });
      } else if (action === 'reload') {
        await this.page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
      } else if (action === 'stop') {
        await this.page.evaluate(() => window.stop()).catch(() => {});
        this.isLoading = false;
      }

      this.lastError = null;
    } catch (error) {
      this.lastError =
        error instanceof Error ? error.message : String(error);
    }

    await this.refreshState();
    return this.getState();
  }

  public async handleInput(input: BrowserInput): Promise<{ copiedText?: string }> {
    await this.ensureStarted();

    if (!this.page) return {};

    const x = Number.isFinite(input.x) ? Number(input.x) : 0;
    const y = Number.isFinite(input.y) ? Number(input.y) : 0;
    const button = input.button || 'left';

    try {
      switch (input.type) {
        case 'mousemove':
          await this.page.mouse.move(x, y);
          break;

        case 'mousedown':
          await this.page.mouse.move(x, y);
          await this.page.mouse.down({ button });
          break;

        case 'mouseup':
          await this.page.mouse.move(x, y);
          await this.page.mouse.up({ button });
          break;

        case 'click':
          await this.page.mouse.click(x, y, { button });
          break;

        case 'wheel':
          await this.page.mouse.wheel(
            Number(input.deltaX || 0),
            Number(input.deltaY || 0),
          );
          break;

        case 'keydown':
          if (input.key) await this.page.keyboard.down(input.key);
          break;

        case 'keyup':
          if (input.key) await this.page.keyboard.up(input.key);
          break;

        case 'type':
          await this.page.keyboard.insertText(String(input.text ?? input.value ?? ''));
          break;

        case 'scrollTo':
          await this.page.evaluate(
            ({ sx, sy }) => window.scrollTo(sx, sy),
            { sx: x, sy: y },
          );
          break;

        case 'shortcut':
          if (input.shortcut) {
            await this.page.keyboard.press(input.shortcut);
          } else if (input.key) {
            await this.page.keyboard.press(input.key);
          }
          break;

        case 'paste':
          await this.page.keyboard.insertText(String(input.text ?? input.value ?? ''));
          break;

        default:
          break;
      }
    } catch (error) {
      this.lastError =
        error instanceof Error ? error.message : String(error);
    }

    await this.refreshState();
    return {};
  }

  public async updateConfig(
    patch: Partial<BrowserEngineConfig>,
  ): Promise<BrowserStateSnapshot> {
    this.config = {
      ...this.config,
      ...patch,
      permissions: patch.permissions
        ? sanitizeBrowserPermissions({
            ...this.config.permissions,
            ...patch.permissions,
          })
        : { ...this.config.permissions },
    };

    if (this.context) {
      await this.applyPermissions();
    }

    if (this.page && !this.page.isClosed()) {
      await this.page.evaluate((permissions) => {
        const target = window as typeof window & {
          __mosambiApplyPermissions?: (next: Record<string, string>) => void;
        };

        target.__mosambiApplyPermissions?.(permissions);
      }, this.config.permissions).catch(() => {});

      try {
        const session = await this.context!.newCDPSession(this.page);
        const profile = BROWSER_NETWORK_PROFILES[this.config.networkProfile];

        await session.send('Network.enable');
        await session.send('Network.emulateNetworkConditions', {
          offline: profile.offline,
          downloadThroughput: profile.downloadThroughput,
          uploadThroughput: profile.uploadThroughput,
          latency: profile.latency,
        });

        await session.detach();
      } catch (error) {
        console.warn('[Playwright] Network profile update failed:', error);
      }
    }

    this.emitState();
    return this.getState();
  }

  public async setEngineMode(
    mode: CefEngineMode,
  ): Promise<BrowserStateSnapshot> {
    this.engineMode = mode;
    this.emitState();
    return this.getState();
  }

  public async resolveFileChooserCancel(requestId: string): Promise<void> {
    if (!this.pendingChooser) return;
    if (requestId && this.pendingChooser.request.id !== requestId) return;

    const pending = this.pendingChooser;
    this.pendingChooser = null;

    await pending.chooser.setFiles([]).catch(() => {});

    this.emit('file-chooser-resolved', {
      id: pending.request.id,
      accepted: false,
      filenames: [],
    });
  }

  public async resolveFileChooserAccept(
    requestId: string,
    rawFiles: unknown,
  ): Promise<
    | { ok: true; filenames: string[] }
    | { ok: false; error: string }
  > {
    if (!this.pendingChooser) {
      return { ok: false, error: 'No file chooser is waiting.' };
    }

    const pending = this.pendingChooser;

    if (requestId && pending.request.id !== requestId) {
      return { ok: false, error: 'File chooser request ID does not match.' };
    }

    const validated = validateImportFileList(
      rawFiles,
      pending.request.multiple,
    );

    if (!validated.ok) {
      return { ok: false, error: validated.error };
    }

    try {
      await pending.chooser.setFiles(
        validated.files.map((file) => ({
          name: file.name,
          mimeType: 'application/octet-stream',
          buffer: Buffer.from(file.bytes),
        })),
      );

      this.pendingChooser = null;

      const filenames = validated.files.map((file) => file.name);

      this.emit('file-chooser-resolved', {
        id: pending.request.id,
        accepted: true,
        filenames,
      });

      return { ok: true, filenames };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  private async closeBrowserResources(): Promise<void> {
    if (this.frameTimer) {
      clearInterval(this.frameTimer);
      this.frameTimer = null;
    }

    this.pendingChooser = null;
    this.latestFrame = null;

    if (this.context) {
      await this.context.close().catch(() => {});
    }

    if (this.browser) {
      await this.browser.close().catch(() => {});
    }

    this.page = null;
    this.context = null;
    this.browser = null;
  }

  public async shutdown(): Promise<void> {
    await this.closeBrowserResources();
    this.launching = false;
    this.isLoading = false;
    this.emitState();
  }
}

export const ChromiumPlaywrightController = PlaywrightBrowserController;
export type ChromiumPlaywrightController = PlaywrightBrowserController;
export { PlaywrightBrowserController as CefBrowserController };
