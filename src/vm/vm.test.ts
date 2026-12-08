import test from 'node:test';
import assert from 'node:assert/strict';
import { KisapuCpu, KISAPU_VRAM_WIDTH } from './kisapuCpu';
import { SClemelKernel } from './sclemelWasm';
import { MDiskDevice, BUILTIN_CAPP_CALC } from './mdiskFs';
import { encodeVmSnapshot, decodeVmSnapshot } from './hexitraCodec';
import { parseCitriApp, executeCitriFnCall } from './citriLang';
import { executeCitrishCommand } from './citrishShell';
import { YuzAudApu } from './yuzAudApu';
import { classifyCursorHoverTarget, getUbuntuYaruUniformPalette } from './emulatorDisplay';
import {
  BROWSER_NETWORK_PROFILES,
  buildChromiumLaunchArgs,
  normalizeBrowserUrl,
} from './browserConfig';
import {
  DEFAULT_CITRUSER_PASSWORD,
  MAIN_MOSAMBI_USER,
  authenticateMosambiUser,
  changeMosambiUserPassword,
} from './mosambiAuth';
import { classifyBrowserKeyEvent } from './browserShortcuts';
import { isJsonResponse } from './staticRuntime';
import { encodeFloat32PcmToBase64, decodeBase64PcmToFloat32, estimatePcmStats } from './pcmAudio';
import {
  sanitizeBrowserPermissions,
  toCdpGrantedPermissions,
  toCdpPermissionEntries,
  sanitizeDownloadFilename,
  buildDownloadDiskPath,
  formatDownloadedBytesForMDisk,
  decodeMDiskFileForImport,
  validateImportFileList,
} from './browserCapabilities';

test('YuzAUD (UzAud) APU updates channel frequencies, synthesizes waveform frames, and integrates with csh', async () => {
  const apu = new YuzAudApu();
  assert.equal(apu.sampleRate, 44100);
  assert.equal(apu.channels.length, 4);

  apu.setChannelFreq(2, 660);
  assert.equal(apu.channels[2].freqHz, 660);

  apu.playTone(0, 880, 120);
  assert.equal(apu.notesPlayed, 1);

  const wave = apu.sampleWaveform(32, 0);
  assert.equal(wave.length, 32);
  assert.ok(wave.some((s) => Math.abs(s) > 0.01));

  const cpu = new KisapuCpu();
  const kernel = new SClemelKernel();
  await kernel.boot();
  const mdisk = new MDiskDevice();

  const res = await executeCitrishCommand('yuzaud play 587', {
    cwd: '/home/citrus',
    cpu,
    kernel,
    mdisk,
    apu,
    installedAppIds: [],
  });
  assert.ok(res.output.includes('587 Hz'));
  assert.equal(apu.notesPlayed, 2);
});

test('Kisapu CPU assembles x86-KS demo, updates VRAM 2D GPU, and computes Fibonacci', () => {
  let intVector = -1;
  const cpu = new KisapuCpu((vec) => {
    intVector = vec;
    return 'SClemel OK';
  });

  const executed = cpu.run(500);
  assert.ok(executed > 10);
  assert.equal(cpu.halted, true);
  assert.equal(intVector, 0x21);
  // Demo computes 6th Fib step -> EBX = 13, written to [0x2000]
  assert.equal(cpu.readU32(0x2000), 13);
  // Check VRAM pixel inside Kinnow Amber rectangle (x=30, y=40) -> #F59E0B (245, 158, 11)
  const pxIdx = (40 * KISAPU_VRAM_WIDTH + 30) * 4;
  assert.equal(cpu.vram[pxIdx], 0xf5);
  assert.equal(cpu.vram[pxIdx + 1], 0x9e);
  assert.equal(cpu.vram[pxIdx + 2], 0x0b);
});

test('SClemel WebAssembly kernel instantiates and executes WASM syscalls', async () => {
  const kernel = new SClemelKernel();
  const booted = await kernel.boot();
  assert.equal(booted, true);
  assert.equal(kernel.getFreePages(), 15);

  const allocRes = kernel.allocPages(2);
  assert.equal(allocRes.wasmVerified, true);
  assert.equal(allocRes.result, 4096); // page 1 offset = 4096
  assert.equal(kernel.getFreePages(), 13);

  const tickRes = kernel.scheduleTick(2, 3);
  assert.equal(tickRes.wasmVerified, true);
  assert.equal(tickRes.result, (1 << 8) | ((2 * 13 + 3 * 7) & 0xff));

  const ipcRes = kernel.ipcChecksum(100, 5);
  assert.equal(ipcRes.wasmVerified, true);
  assert.equal(ipcRes.result, ((100 ^ 0x5a3c) + 5 * 31) ^ 0x1f2e);
});

test('M-Disk virtual filesystem creates, reads, lists, and deletes files and sectors', () => {
  const mdisk = new MDiskDevice();
  assert.ok(mdisk.readFile('/etc/mosambi-release')?.includes('MosambiOS Linux'));

  mdisk.writeFile('/home/citrus/test.txt', 'Kinnow Satsuma');
  assert.equal(mdisk.readFile('/home/citrus/test.txt'), 'Kinnow Satsuma');

  const entries = mdisk.listDir('/home/citrus');
  assert.ok(entries.some((e) => e.name === 'test.txt'));

  assert.equal(mdisk.remove('/home/citrus/test.txt'), true);
  assert.equal(mdisk.readFile('/home/citrus/test.txt'), null);

  const sector0 = mdisk.readSectorHex(0);
  assert.equal(sector0.length, 16);
  assert.ok(sector0[0].ascii.includes('MDISK-GPT'));
});

test('Hexitra and Citral custom hexadecimal codecs round-trip VM state and reject corruption', () => {
  const cpu = new KisapuCpu();
  cpu.run(50);
  const mdisk = new MDiskDevice();
  mdisk.writeFile('/home/citrus/snap-proof.txt', 'persisted-state');

  const snapshot = {
    version: 1,
    createdAt: '2026-12-06T00:00:00.000Z',
    bootTarget: 'mosambios' as const,
    cursorTheme: 'citrus-arrow' as const,
    wallpaperId: 'topographic',
    installedAppIds: ['satsuma-pong'],
    cpu: cpu.exportSnapshot(),
    mdiskNodes: mdisk.exportNodes(),
  };

  for (const fmt of ['hexitra', 'citral'] as const) {
    const encoded = encodeVmSnapshot(snapshot, fmt);
    assert.equal(encoded.format, fmt);
    const decoded = decodeVmSnapshot(encoded.payload);
    assert.equal(decoded.format, fmt);
    assert.equal(decoded.checksum, encoded.checksum);
    assert.equal(decoded.snapshot.cpu.registers.EBX, cpu.registers.EBX);
    assert.ok(
      decoded.snapshot.mdiskNodes.some(
        (n) => n.path === '/home/citrus/snap-proof.txt' && n.content === 'persisted-state',
      ),
    );

    // Corrupt a character in payload body -> must fail CRC32
    const lines = encoded.payload.split('\n');
    const mid = Math.floor(lines[1].length / 2);
    const ch = lines[1][mid] === '0' ? '1' : '0';
    lines[1] = lines[1].slice(0, mid) + ch + lines[1].slice(mid + 1);
    assert.throws(() => decodeVmSnapshot(lines.join('\n')));
  }
});

test('CitriLang (.capp) parses and executes app state transitions and 2D draw commands', () => {
  const prog = parseCitriApp(BUILTIN_CAPP_CALC);
  assert.equal(prog.title, 'Tangerine Calc');
  let state = { ...prog.initialState };

  state = executeCitriFnCall(prog, 'digit("7")', state).nextState;
  state = executeCitriFnCall(prog, 'set_op("+")', state).nextState;
  state = executeCitriFnCall(prog, 'digit("5")', state).nextState;
  state = executeCitriFnCall(prog, 'equals()', state).nextState;
  assert.equal(state.display, '12');

  // Chained arithmetic: 7 + 3 * 2 = 20
  state = executeCitriFnCall(prog, 'clear_all()', state).nextState;
  state = executeCitriFnCall(prog, 'digit("7")', state).nextState;
  state = executeCitriFnCall(prog, 'set_op("+")', state).nextState;
  state = executeCitriFnCall(prog, 'digit("3")', state).nextState;
  state = executeCitriFnCall(prog, 'set_op("*")', state).nextState;
  assert.equal(state.display, '10');
  state = executeCitriFnCall(prog, 'digit("2")', state).nextState;
  state = executeCitriFnCall(prog, 'equals()', state).nextState;
  assert.equal(state.display, '20');

  // Decimals & Backspace: 3.5 + 1.25 = 4.75
  state = executeCitriFnCall(prog, 'clear_all()', state).nextState;
  state = executeCitriFnCall(prog, 'digit("3")', state).nextState;
  state = executeCitriFnCall(prog, 'dot()', state).nextState;
  state = executeCitriFnCall(prog, 'digit("5")', state).nextState;
  state = executeCitriFnCall(prog, 'digit("9")', state).nextState;
  state = executeCitriFnCall(prog, 'backspace()', state).nextState;
  assert.equal(state.display, '3.5');
  state = executeCitriFnCall(prog, 'set_op("+")', state).nextState;
  state = executeCitriFnCall(prog, 'digit("1")', state).nextState;
  state = executeCitriFnCall(prog, 'dot()', state).nextState;
  state = executeCitriFnCall(prog, 'digit("2")', state).nextState;
  state = executeCitriFnCall(prog, 'digit("5")', state).nextState;
  state = executeCitriFnCall(prog, 'equals()', state).nextState;
  assert.equal(state.display, '4.75');

  // Divide by zero -> Error
  state = executeCitriFnCall(prog, 'digit("5")', state).nextState;
  state = executeCitriFnCall(prog, 'set_op("/")', state).nextState;
  state = executeCitriFnCall(prog, 'digit("0")', state).nextState;
  state = executeCitriFnCall(prog, 'equals()', state).nextState;
  assert.equal(state.display, 'Error');
});

test('Citrish (csh) shell executes filesystem, hardware, and Pomelonia commands', async () => {
  const cpu = new KisapuCpu();
  const kernel = new SClemelKernel();
  await kernel.boot();
  const mdisk = new MDiskDevice();
  const installed: string[] = [];

  const res1 = await executeCitrishCommand('echo Hello Mosambi > /home/citrus/note.txt', {
    cwd: '/home/citrus',
    cpu,
    kernel,
    mdisk,
    installedAppIds: installed,
  });
  assert.equal(mdisk.readFile('/home/citrus/note.txt')?.trim(), 'Hello Mosambi');
  assert.equal(res1.nextCwd, '/home/citrus');

  const res2 = await executeCitrishCommand('pomelonia install satsuma-pong', {
    cwd: '/home/citrus',
    cpu,
    kernel,
    mdisk,
    installedAppIds: installed,
    onInstallApp: (id) => installed.push(id),
  });
  assert.ok(res2.output.includes('Installed Satsuma Target 2D'));
  assert.ok(mdisk.readFile('/apps/satsuma-pong.capp')?.includes('Satsuma Target 2D'));

  const res3 = await executeCitrishCommand('lscpu', {
    cwd: '/home/citrus',
    cpu,
    kernel,
    mdisk,
    installedAppIds: installed,
  });
  assert.ok(res3.output.includes('Kisapu'));
});

test('Emulator display classifies 2D cursor hover states and maps Ubuntu Yaru WebGL palettes', () => {
  assert.equal(classifyCursorHoverTarget({ tagName: 'BUTTON' }), 'pointer');
  assert.equal(classifyCursorHoverTarget({ tagName: 'INPUT', inputType: 'text' }), 'text');
  assert.equal(classifyCursorHoverTarget({ tagName: 'INPUT', inputType: 'range' }), 'pointer');
  assert.equal(classifyCursorHoverTarget({ tagName: 'DIV', isDragHandle: true }), 'grab');
  assert.equal(classifyCursorHoverTarget({ tagName: 'CANVAS', isCanvas: true }), 'crosshair');
  assert.equal(classifyCursorHoverTarget({ tagName: 'DIV' }), 'default');

  const yaru = getUbuntuYaruUniformPalette('topographic');
  assert.ok(yaru.accentColor[0] > 0.85);
  const grid = getUbuntuYaruUniformPalette('obsidian-grid');
  assert.ok(grid.gridStrength > yaru.gridStrength);
});

test('Chromium Playwright browserConfig builds Fast 4G, audio, HW/GPU acceleration flags and validates URLs', () => {
  assert.equal(BROWSER_NETWORK_PROFILES['fast-4g'].latency, 20);
  assert.equal(BROWSER_NETWORK_PROFILES['fast-4g'].downloadThroughput, 524288);

  const enabledArgs = buildChromiumLaunchArgs({
    hardwareAcceleration: true,
    graphicsAcceleration: true,
    audioEnabled: true,
  });
  assert.ok(enabledArgs.includes('--autoplay-policy=no-user-gesture-required'));
  assert.ok(enabledArgs.includes('--enable-webgl'));
  assert.ok(enabledArgs.includes('--enable-gpu-rasterization'));

  const disabledArgs = buildChromiumLaunchArgs({
    hardwareAcceleration: false,
    graphicsAcceleration: false,
    audioEnabled: false,
  });
  assert.ok(disabledArgs.includes('--mute-audio'));
  assert.ok(disabledArgs.includes('--disable-gpu'));

  const p1 = normalizeBrowserUrl('portal://games/citrus-runner', 'http://127.0.0.1:3000');
  assert.equal(p1.ok, true);
  if (p1.ok) assert.equal(p1.url, 'http://127.0.0.1:3000/portal/games/citrus-runner');

  const p2 = normalizeBrowserUrl('example.com', 'http://127.0.0.1:3000');
  assert.equal(p2.ok, true);
  if (p2.ok) assert.equal(p2.url, 'https://example.com/');

  const q = normalizeBrowserUrl('ubuntu linux desktop', 'http://127.0.0.1:3000');
  assert.equal(q.ok, true);
  if (q.ok) assert.equal(q.url, 'https://www.bing.com/search?q=ubuntu%20linux%20desktop');

  const bad = normalizeBrowserUrl('file:///etc/passwd', 'http://127.0.0.1:3000');
  assert.equal(bad.ok, false);
});

test('Citruser main user authentication, password change validation, and csh identity work properly', async () => {
  assert.equal(MAIN_MOSAMBI_USER.username, 'citruser');
  assert.equal(MAIN_MOSAMBI_USER.displayName, 'Citruser');

  const wrongUser = authenticateMosambiUser('guest', DEFAULT_CITRUSER_PASSWORD, DEFAULT_CITRUSER_PASSWORD);
  assert.equal(wrongUser.ok, false);

  const wrongPass = authenticateMosambiUser('citruser', 'wrong', DEFAULT_CITRUSER_PASSWORD);
  assert.equal(wrongPass.ok, false);

  const okLogin = authenticateMosambiUser('Citruser', DEFAULT_CITRUSER_PASSWORD, DEFAULT_CITRUSER_PASSWORD);
  assert.equal(okLogin.ok, true);
  assert.equal(okLogin.user?.username, 'citruser');

  const badChange = changeMosambiUserPassword('wrong', '1234', '1234', DEFAULT_CITRUSER_PASSWORD);
  assert.equal(badChange.ok, false);

  const mismatchChange = changeMosambiUserPassword(
    DEFAULT_CITRUSER_PASSWORD,
    'newpass',
    'otherpass',
    DEFAULT_CITRUSER_PASSWORD,
  );
  assert.equal(mismatchChange.ok, false);

  const goodChange = changeMosambiUserPassword(
    DEFAULT_CITRUSER_PASSWORD,
    'yuzu2026',
    'yuzu2026',
    DEFAULT_CITRUSER_PASSWORD,
  );
  assert.equal(goodChange.ok, true);
  assert.equal(goodChange.nextPassword, 'yuzu2026');

  const cpu = new KisapuCpu();
  const kernel = new SClemelKernel();
  await kernel.boot();
  const mdisk = new MDiskDevice();

  const who = await executeCitrishCommand('whoami', {
    cwd: '/home/citruser',
    user: 'citruser',
    homeDir: '/home/citruser',
    cpu,
    kernel,
    mdisk,
    installedAppIds: [],
  });
  assert.equal(who.output, 'citruser');

  const idRes = await executeCitrishCommand('id', {
    cwd: '/home/citruser',
    user: 'citruser',
    homeDir: '/home/citruser',
    cpu,
    kernel,
    mdisk,
    installedAppIds: [],
  });
  assert.ok(idRes.output.includes('uid=1000(citruser)'));
});

test('Mandarin Browser keyboard shortcuts and static HTML fallback detector classify correctly', () => {
  assert.deepEqual(classifyBrowserKeyEvent({ key: 'a', ctrlKey: true }), {
    kind: 'cef-shortcut',
    shortcut: 'selectAll',
  });
  assert.deepEqual(classifyBrowserKeyEvent({ key: 'c', ctrlKey: true }), {
    kind: 'cef-shortcut',
    shortcut: 'copy',
  });
  assert.deepEqual(classifyBrowserKeyEvent({ key: 'x', ctrlKey: true }), {
    kind: 'cef-shortcut',
    shortcut: 'cut',
  });
  assert.deepEqual(classifyBrowserKeyEvent({ key: 'v', ctrlKey: true }), {
    kind: 'paste',
  });
  assert.deepEqual(classifyBrowserKeyEvent({ key: 'z', ctrlKey: true }), {
    kind: 'cef-shortcut',
    shortcut: 'undo',
  });
  assert.deepEqual(classifyBrowserKeyEvent({ key: 'Z', ctrlKey: true, shiftKey: true }), {
    kind: 'cef-shortcut',
    shortcut: 'redo',
  });
  assert.deepEqual(classifyBrowserKeyEvent({ key: 'y', ctrlKey: true }), {
    kind: 'cef-shortcut',
    shortcut: 'redo',
  });
  assert.deepEqual(classifyBrowserKeyEvent({ key: 'l', ctrlKey: true }), {
    kind: 'focus-address',
  });
  assert.deepEqual(classifyBrowserKeyEvent({ key: 'r', ctrlKey: true }), {
    kind: 'reload',
  });
  assert.deepEqual(classifyBrowserKeyEvent({ key: 'F5' }), {
    kind: 'reload',
  });
  assert.deepEqual(classifyBrowserKeyEvent({ key: 'ArrowLeft', altKey: true }), {
    kind: 'back',
  });
  assert.deepEqual(classifyBrowserKeyEvent({ key: 'ArrowRight', altKey: true }), {
    kind: 'forward',
  });
  assert.deepEqual(classifyBrowserKeyEvent({ key: 'Enter' }), {
    kind: 'cef-key',
    key: 'Enter',
  });

  // EdgeOne Pages SPA HTML fallback detection
  assert.equal(isJsonResponse(new Headers({ 'content-type': 'text/html; charset=utf-8' })), false);
  assert.equal(isJsonResponse(new Headers({ 'content-type': 'application/json; charset=utf-8' })), true);
});

test('PCM audio encoder/decoder and frequency estimator handle Playwright VM audio chunks', () => {
  const sr = 22050;
  const samples = new Float32Array(2048);
  for (let i = 0; i < samples.length; i++) {
    samples[i] = Math.sin((2 * Math.PI * 440 * i) / sr) * 0.5;
  }
  const encoded = encodeFloat32PcmToBase64(samples, 2);
  assert.ok(encoded);
  assert.equal(encoded.sampleCount, 1024);

  const decoded = decodeBase64PcmToFloat32(encoded.base64);
  assert.equal(decoded.length, 1024);

  const stats = estimatePcmStats(decoded, sr / 2);
  assert.ok(stats.peak > 0.35);
  assert.ok(Math.abs(stats.estFreqHz - 440) < 35);
});

test('Mandarin Browser permissions normalize cleanly, emit Chromium media flags, and map to CDP types', () => {
  const perms = sanitizeBrowserPermissions({
    microphone: 'allow',
    camera: 'block',
    geolocation: 'invalid' as unknown as string,
  });
  assert.equal(perms.microphone, 'allow');
  assert.equal(perms.camera, 'block');
  assert.equal(perms.geolocation, 'block');

  const cdpGranted = toCdpGrantedPermissions(perms);
  assert.ok(cdpGranted.includes('audioCapture'));
  assert.ok(cdpGranted.includes('clipboardReadWrite'));
  assert.ok(!cdpGranted.includes('videoCapture'));

  const entries = toCdpPermissionEntries(perms);
  const micEntry = entries.find((e) => e.name === 'microphone');
  const camEntry = entries.find((e) => e.name === 'camera');
  assert.equal(micEntry?.setting, 'granted');
  assert.equal(camEntry?.setting, 'denied');

  const mediaArgs = buildChromiumLaunchArgs({
    hardwareAcceleration: true,
    graphicsAcceleration: true,
    audioEnabled: true,
    permissions: perms,
  });
  assert.ok(mediaArgs.includes('--use-fake-device-for-media-stream'));
  assert.ok(mediaArgs.includes('--use-fake-ui-for-media-stream'));
});

test('Chromium Embedded Framework (CEF) download sanitizer strips traversal and formats text & binary files for M-Disk', () => {
  assert.equal(sanitizeDownloadFilename('../../etc/passwd'), 'passwd');
  assert.equal(sanitizeDownloadFilename('report:2026?.txt'), 'report_2026_.txt');
  assert.equal(buildDownloadDiskPath('../notes/hello.txt', '/home/citruser'), '/home/citruser/Downloads/hello.txt');

  const textBytes = new TextEncoder().encode('MosambiOS VM Report OK\n');
  const txtFormatted = formatDownloadedBytesForMDisk(textBytes, 'report.txt', 'http://127.0.0.1:3000/test');
  assert.equal(txtFormatted.isBinary, false);
  assert.equal(txtFormatted.mimeType, 'text/plain');
  assert.equal(txtFormatted.content, 'MosambiOS VM Report OK\n');

  const binBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01, 0x02, 0xff]);
  const binFormatted = formatDownloadedBytesForMDisk(binBytes, 'shot.png', 'http://example.com/shot.png');
  assert.equal(binFormatted.isBinary, true);
  assert.equal(binFormatted.mimeType, 'image/png');
  assert.ok(binFormatted.content.includes('Base64'));
});

test('Chromium Embedded Framework (CEF) file import decodes M-Disk text/binary entries and validates upload payloads', () => {
  const txtDecoded = decodeMDiskFileForImport('Hello CitriApp!\n', '../notes/app.txt');
  assert.equal(txtDecoded.name, 'app.txt');
  assert.equal(new TextDecoder().decode(txtDecoded.bytes), 'Hello CitriApp!\n');

  const rawBin = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x00, 0x02, 0xfe]);
  const storedBin = formatDownloadedBytesForMDisk(rawBin, 'logo.png', 'portal://home');
  const binDecoded = decodeMDiskFileForImport(storedBin.content, 'logo.png');
  assert.equal(binDecoded.name, 'logo.png');
  assert.deepEqual(Array.from(binDecoded.bytes), Array.from(rawBin));

  const badEmpty = validateImportFileList([], false);
  assert.equal(badEmpty.ok, false);

  const singleOnly = validateImportFileList(
    [
      { name: '../../evil.txt', textContent: 'first' },
      { name: 'second.txt', textContent: 'second' },
    ],
    false,
  );
  assert.equal(singleOnly.ok, true);
  if (singleOnly.ok) {
    assert.equal(singleOnly.files.length, 1);
    assert.equal(singleOnly.files[0].name, 'evil.txt');
    assert.equal(new TextDecoder().decode(singleOnly.files[0].bytes), 'first');
  }
});

test('Chromium Embedded Framework (CEF) controller detects runtime binary and initializes graceful dual-engine state', async () => {
  const { CefBrowserController } = await import('../../server/playwrightBrowser');
  const detectedPath = CefBrowserController.detectChromiumExecutable();
  // Finds a system Chromium or Playwright-managed Chromium, or falls back cleanly
  assert.ok(detectedPath === null || typeof detectedPath === 'string');

  const controller = new CefBrowserController();
  const initialSnap = controller.getSnapshot();
  assert.equal(initialSnap.connected, false);
  assert.equal(initialSnap.error, null);
  assert.ok(initialSnap.engine === 'cef-native' || initialSnap.engine === 'cef-embedded');

  // Test engine mode switching
  const switchedRes = await controller.setEngineMode('cef-embedded');
  assert.equal(switchedRes.ok, true);
  assert.equal(switchedRes.state.engine, 'cef-embedded');
  assert.equal(controller.getState().engine, 'cef-embedded');

  await controller.shutdown();
});
