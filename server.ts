import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import {
  ChromiumPuppeteerController,
  type BrowserAudioEvent,
  type BrowserPermissionPromptEvent,
  type BrowserStateSnapshot,
} from './server/puppeteerBrowser';
import { CITRUS_RUNNER_HTML, PORTAL_HOME_HTML, WEBGL_ORBIT_HTML } from './server/portalPages';
import type { BrowserNetworkProfileId } from './src/vm/browserConfig';
import {
  sanitizeBrowserPermissions,
  type BrowserDownloadRecord,
  type BrowserFileChooserRequest,
  type BrowserPermissionsMap,
} from './src/vm/browserCapabilities';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.resolve(process.env.MANDUCK_DATA_DIR || path.resolve(__dirname, 'data'));
fs.mkdirSync(DATA_DIR, { recursive: true });
const VAULT_FILE = path.join(DATA_DIR, 'manduck-vault.json');

export interface ManduckSnapshotRecord {
  id: string;
  name: string;
  format: 'hexitra' | 'citral';
  checksum: string;
  byteSize: number;
  createdAt: string;
  vmSummary: {
    os: string;
    cpu: string;
    kernel: string;
    eip: string;
    fileCount: number;
  };
  payload: string;
}

function ensureVaultFile(): ManduckSnapshotRecord[] {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(VAULT_FILE)) {
    const bundledVault = path.resolve(__dirname, 'data', 'manduck-vault.json');
    if (path.resolve(bundledVault) !== path.resolve(VAULT_FILE) && fs.existsSync(bundledVault)) {
      fs.copyFileSync(bundledVault, VAULT_FILE);
    } else {
      fs.writeFileSync(VAULT_FILE, JSON.stringify([], null, 2), 'utf8');
      return [];
    }
  }
  try {
    const raw = fs.readFileSync(VAULT_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeVaultFile(records: ManduckSnapshotRecord[]): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  fs.writeFileSync(VAULT_FILE, JSON.stringify(records, null, 2), 'utf8');
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '10mb' }));

  const browserController = new ChromiumPuppeteerController(PORT);
  const benchBuffer = Buffer.alloc(128 * 1024, 0x6d);

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'manduck-tottorial-cloud' });
  });

  // Built-in interactive portal & WebGL/Canvas arcade pages for Chromium Puppeteer
  app.get('/portal', (_req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(PORTAL_HOME_HTML);
  });

  app.get('/portal/games/citrus-runner', (_req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(CITRUS_RUNNER_HTML);
  });

  app.get('/portal/games/webgl-orbit', (_req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(WEBGL_ORBIT_HTML);
  });

  app.get('/api/portal/bench-payload', (_req, res) => {
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Cache-Control', 'no-store');
    res.send(benchBuffer);
  });

  app.get('/api/portal/sample-download', (_req, res) => {
    const content = [
      'MosambiOS 2.4 LTS — Mandarin Browser System Report',
      'Architecture: Kisapu x86-KS + SClemel 3.8-wasm',
      'Audio Pipeline: YuzAUD Virtual PCM Sound Card (22.05kHz / 44.1kHz)',
      'Saved automatically by Puppeteer VM Download Detector -> M-Disk /home/citruser/Downloads',
      `Timestamp: ${new Date().toISOString()}`,
    ].join('\n');
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="mosambi-vm-report.txt"');
    res.setHeader('Cache-Control', 'no-store');
    res.send(content);
  });

  // Chromium Embedded Framework (CEF) Browser endpoints
  app.get('/api/browser/state', async (_req, res) => {
    await browserController.ensureStarted();
    res.json(browserController.getState());
  });

  app.post('/api/browser/engine', async (req, res) => {
    const mode = req.body?.engine;
    if (mode !== 'cef-native' && mode !== 'cef-embedded') {
      res.status(400).json({ error: 'Invalid engine mode. Use cef-native or cef-embedded.' });
      return;
    }
    const result = await browserController.setEngineMode(mode);
    res.json(result);
  });

  app.get('/api/browser/downloads', (_req, res) => {
    res.json({ downloads: browserController.getDownloads() });
  });

  app.get('/api/browser/file-chooser', (_req, res) => {
    res.json({ fileChooser: browserController.getPendingFileChooser() });
  });

  app.post('/api/browser/file-import', async (req, res) => {
    const body = req.body ?? {};
    const requestId = typeof body.requestId === 'string' ? body.requestId : '';
    const action = body.action === 'cancel' ? 'cancel' : 'accept';

    if (action === 'cancel') {
      await browserController.resolveFileChooserCancel(requestId);
      res.json({ ok: true, cancelled: true });
      return;
    }

    const result = await browserController.resolveFileChooserAccept(requestId, body.files);
    if (!result.ok) {
      res.status(400).json({ ok: false, error: result.error });
      return;
    }
    res.json({ ok: true, filenames: result.filenames });
  });

  app.get('/api/browser/stream', async (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const sendEvent = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    const onFrame = (data: string) => sendEvent('frame', { data });
    const onState = (state: BrowserStateSnapshot) => sendEvent('state', state);
    const onAudio = (audio: BrowserAudioEvent) => sendEvent('audio', audio);
    const onDownload = (dl: BrowserDownloadRecord) => sendEvent('download', dl);
    const onPermissionPrompt = (prompt: BrowserPermissionPromptEvent) =>
      sendEvent('permission-prompt', prompt);
    const onFileChooser = (reqInfo: BrowserFileChooserRequest) =>
      sendEvent('file-chooser', reqInfo);
    const onFileChooserResolved = (info: { id: string; accepted: boolean; filenames: string[] }) =>
      sendEvent('file-chooser-resolved', info);

    browserController.on('frame', onFrame);
    browserController.on('state', onState);
    browserController.on('audio', onAudio);
    browserController.on('download', onDownload);
    browserController.on('permission-prompt', onPermissionPrompt);
    browserController.on('file-chooser', onFileChooser);
    browserController.on('file-chooser-resolved', onFileChooserResolved);

    const keepAlive = setInterval(() => {
      res.write(': keepalive\n\n');
    }, 15000);

    req.on('close', () => {
      clearInterval(keepAlive);
      browserController.off('frame', onFrame);
      browserController.off('state', onState);
      browserController.off('audio', onAudio);
      browserController.off('download', onDownload);
      browserController.off('permission-prompt', onPermissionPrompt);
      browserController.off('file-chooser', onFileChooser);
      browserController.off('file-chooser-resolved', onFileChooserResolved);
    });

    await browserController.ensureStarted();
    sendEvent('state', browserController.getState());
    const latest = browserController.getLatestFrame();
    if (latest) {
      sendEvent('frame', { data: latest });
    }
    const pendingChooser = browserController.getPendingFileChooser();
    if (pendingChooser) {
      sendEvent('file-chooser', pendingChooser);
    }
  });

  app.post('/api/browser/navigate', async (req, res) => {
    const url = typeof req.body?.url === 'string' ? req.body.url : '';
    const state = await browserController.navigate(url);
    res.json(state);
  });

  app.post('/api/browser/action', async (req, res) => {
    const action = req.body?.action;
    if (action !== 'back' && action !== 'forward' && action !== 'reload' && action !== 'stop') {
      res.status(400).json({ error: 'Invalid browser action' });
      return;
    }
    const state = await browserController.performAction(action);
    res.json(state);
  });

  app.post('/api/browser/input', async (req, res) => {
    const body = req.body ?? {};
    const allowed = [
      'mousemove',
      'mousedown',
      'mouseup',
      'click',
      'wheel',
      'keydown',
      'keyup',
      'type',
      'scrollTo',
      'shortcut',
      'paste',
    ];
    if (!allowed.includes(body.type)) {
      res.status(400).json({ error: 'Invalid input type' });
      return;
    }
    const result = await browserController.handleInput(body);
    res.json({ ok: true, state: browserController.getState(), copiedText: result.copiedText });
  });

  app.post('/api/browser/config', async (req, res) => {
    const body = req.body ?? {};
    const patch: {
      networkProfile?: BrowserNetworkProfileId;
      hardwareAcceleration?: boolean;
      graphicsAcceleration?: boolean;
      audioEnabled?: boolean;
      permissions?: BrowserPermissionsMap;
    } = {};

    if (
      body.networkProfile === 'fast-4g' ||
      body.networkProfile === 'unthrottled' ||
      body.networkProfile === 'slow-3g' ||
      body.networkProfile === 'offline'
    ) {
      patch.networkProfile = body.networkProfile;
    }
    if (typeof body.hardwareAcceleration === 'boolean') {
      patch.hardwareAcceleration = body.hardwareAcceleration;
    }
    if (typeof body.graphicsAcceleration === 'boolean') {
      patch.graphicsAcceleration = body.graphicsAcceleration;
    }
    if (typeof body.audioEnabled === 'boolean') {
      patch.audioEnabled = body.audioEnabled;
    }
    if (body.permissions && typeof body.permissions === 'object') {
      const currentPerms = browserController.getState().config.permissions;
      patch.permissions = sanitizeBrowserPermissions({ ...currentPerms, ...body.permissions });
    }

    const state = await browserController.updateConfig(patch);
    res.json(state);
  });

  // List Manduck (Tottorial) Cloud snapshots (metadata + summary)
  app.get('/api/manduck/snapshots', (_req, res) => {
    const records = ensureVaultFile();
    const list = records.map(({ payload: _omit, ...meta }) => ({
      ...meta,
      payloadLength: _omit.length,
    }));
    res.json({ snapshots: list });
  });

  // Fetch full Hexitra / Citral snapshot payload from Manduck Cloud
  app.get('/api/manduck/snapshots/:id', (req, res) => {
    const records = ensureVaultFile();
    const found = records.find((r) => r.id === req.params.id);
    if (!found) {
      res.status(404).json({ error: 'Snapshot not found in Manduck Cloud' });
      return;
    }
    res.json({ snapshot: found });
  });

  // Export/Upload Hexitra or Citral snapshot to Manduck (Tottorial) Cloud
  app.post('/api/manduck/snapshots', (req, res) => {
    const { name, format, checksum, byteSize, vmSummary, payload } = req.body ?? {};
    if (
      typeof name !== 'string' ||
      !name.trim() ||
      (format !== 'hexitra' && format !== 'citral') ||
      typeof payload !== 'string' ||
      payload.length < 12
    ) {
      res.status(400).json({ error: 'Invalid Hexitra/Citral snapshot payload' });
      return;
    }

    const records = ensureVaultFile();
    const newRecord: ManduckSnapshotRecord = {
      id: `mdk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      name: name.trim().slice(0, 80),
      format,
      checksum: typeof checksum === 'string' ? checksum : '00000000',
      byteSize: typeof byteSize === 'number' ? byteSize : payload.length,
      createdAt: new Date().toISOString(),
      vmSummary: {
        os: String(vmSummary?.os ?? 'MosambiOS 2.4'),
        cpu: String(vmSummary?.cpu ?? 'Kisapu x86-KS'),
        kernel: String(vmSummary?.kernel ?? 'SClemel WASM'),
        eip: String(vmSummary?.eip ?? '0x00000000'),
        fileCount: Number(vmSummary?.fileCount ?? 0),
      },
      payload,
    };

    const updated = [newRecord, ...records].slice(0, 40);
    writeVaultFile(updated);
    const { payload: _omit, ...meta } = newRecord;
    res.status(201).json({ snapshot: { ...meta, payloadLength: _omit.length } });
  });

  // Delete snapshot from Manduck Cloud
  app.delete('/api/manduck/snapshots/:id', (req, res) => {
    const records = ensureVaultFile();
    const next = records.filter((r) => r.id !== req.params.id);
    if (next.length === records.length) {
      res.status(404).json({ error: 'Snapshot not found' });
      return;
    }
    writeVaultFile(next);
    res.json({ deleted: true, id: req.params.id });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const srv = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Kisapu VM & Manduck Cloud server listening on http://localhost:${PORT}`);
  });

  const cleanExit = async () => {
    await browserController.shutdown();
    srv.close(() => process.exit(0));
  };
  process.once('SIGINT', () => void cleanExit());
  process.once('SIGTERM', () => void cleanExit());
}

startServer();
