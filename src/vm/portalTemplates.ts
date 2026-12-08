// Shared Portal & HTML5/WebGL/WebAudio Games for Chromium Embedded Framework (CEF) Native and Embedded Runtimes

export const PORTAL_HOME_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Mandarin Browser Portal — Open-Source Web &amp; Arcade</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: Ubuntu, "Segoe UI", system-ui, sans-serif;
      background: linear-gradient(160deg, #1b0b18 0%, #242428 45%, #18181b 100%);
      color: #f4f4f5;
      min-height: 1800px;
      padding: 28px 32px 64px;
    }
    header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-bottom: 1px solid rgba(255,255,255,0.12);
      padding-bottom: 16px;
      margin-bottom: 24px;
    }
    h1 { margin: 0; font-size: 24px; font-weight: 700; color: #fff; }
    .accent { color: #E95420; }
    .subtitle { color: #a1a1aa; font-size: 13px; margin-top: 4px; }
    .grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 16px;
      margin-bottom: 24px;
    }
    .card {
      background: rgba(36, 36, 42, 0.9);
      border: 1px solid rgba(255,255,255,0.1);
      border-radius: 12px;
      padding: 18px;
    }
    .card h2 { margin: 0 0 8px; font-size: 16px; color: #fff; }
    .card p { margin: 0 0 14px; font-size: 13px; color: #a1a1aa; line-height: 1.5; }
    .btn {
      display: inline-block;
      background: #E95420;
      color: #fff;
      border: none;
      border-radius: 8px;
      padding: 9px 14px;
      font-size: 13px;
      font-weight: 600;
      text-decoration: none;
      cursor: pointer;
    }
    .btn.secondary {
      background: #32323a;
      border: 1px solid rgba(255,255,255,0.12);
    }
    .btn:hover { filter: brightness(1.1); }
    .bench-row { display: flex; align-items: center; gap: 12px; margin-top: 10px; flex-wrap: wrap; }
    .stat { font-family: monospace; font-size: 13px; color: #fb923c; }
    .section {
      margin-top: 28px;
      padding-top: 22px;
      border-top: 1px solid rgba(255,255,255,0.1);
    }
    canvas {
      display: block;
      width: 100%;
      height: 150px;
      border-radius: 10px;
      border: 1px solid rgba(255,255,255,0.12);
      background: #101014;
    }
    .feed-item {
      padding: 14px 16px;
      margin-top: 12px;
      border-radius: 10px;
      background: rgba(255,255,255,0.04);
      border: 1px solid rgba(255,255,255,0.08);
    }
    .feed-item h3 { margin: 0 0 6px; font-size: 15px; color: #f4f4f5; }
    .feed-item p { margin: 0; font-size: 13px; color: #a1a1aa; line-height: 1.5; }
  </style>
</head>
<body>
  <header>
    <div>
      <h1><span class="accent">Mandarin</span> Browser Portal</h1>
      <div class="subtitle">Hardware-Accelerated WebGL, WebAudio &amp; Fast 4G Playground</div>
    </div>
    <button class="btn secondary" onclick="playTestTone()">Test YuzAUD WebAudio</button>
  </header>

  <form
    action="https://www.bing.com/search"
    method="GET"
    onsubmit="return handleSearchSubmit(event)"
    style="display:flex;gap:10px;margin-bottom:20px;"
  >
    <input
      id="portal-search-q"
      type="text"
      name="q"
      placeholder="Search the web with Bing..."
      aria-label="Search the web"
      style="flex:1;padding:10px 14px;border-radius:8px;border:1px solid rgba(255,255,255,0.16);background:#161618;color:#fff;font-size:14px;"
    />
    <button type="submit" class="btn">Search Web</button>
    <a class="btn secondary" href="https://en.wikipedia.org/wiki/Ubuntu" onclick="return portalNav(event, 'https://en.wikipedia.org/wiki/Ubuntu')">Browse Wikipedia</a>
  </form>

  <div class="grid">
    <div class="card">
      <h2>Citrus Runner 2D</h2>
      <p>60fps accelerated 2D canvas endless runner with WebAudio synthesis and keyboard/click jump.</p>
      <a class="btn" href="/portal/games/citrus-runner" onclick="return portalNav(event, 'portal://games/citrus-runner')">Play Citrus Runner</a>
    </div>
    <div class="card">
      <h2>WebGL Orbit 3D</h2>
      <p>GPU-accelerated WebGL starfield shooter. Aim and fire plasma pulses or dodge asteroids.</p>
      <a class="btn" href="/portal/games/webgl-orbit" onclick="return portalNav(event, 'portal://games/webgl-orbit')">Play WebGL Orbit</a>
    </div>
    <div class="card">
      <h2>Fast 4G Speed Test</h2>
      <p>Measures live network throughput under Fast 4G, Slow 3G, or Unthrottled profiles.</p>
      <button class="btn secondary" id="bench-btn" onclick="runSpeedBench()">Run Speed Check</button>
      <div class="bench-row">
        <span class="stat" id="bench-out">Ready</span>
      </div>
    </div>
  </div>

  <div class="grid">
    <div class="card">
      <h2>HTML5 Audio &amp; YuzAUD</h2>
      <p>Streams synthesized WAV via &lt;audio&gt; and WebAudio PCM chunks to YuzAUD.</p>
      <div class="bench-row">
        <button class="btn" id="portal-html5-audio-btn" onclick="playHtml5AudioWave()">Play HTML5 Audio</button>
        <button class="btn secondary" id="portal-webaudio-btn" onclick="playTestTone()">Synth Chime</button>
      </div>
      <div class="bench-row">
        <span class="stat" id="audio-out">Ready</span>
      </div>
    </div>
    <div class="card">
      <h2>Downloads &rarr; File Manager</h2>
      <p>Triggers real Chromium download detection and saves directly into /home/citruser/Downloads.</p>
      <div class="bench-row">
        <button class="btn" id="portal-download-report-btn" onclick="triggerSampleReportDownload()">Download Report (.txt)</button>
        <button class="btn secondary" id="portal-download-json-btn" onclick="triggerJsonBlobDownload()">Save Config (.json)</button>
      </div>
      <div class="bench-row">
        <span class="stat" id="dl-out">Ready</span>
      </div>
    </div>
    <div class="card">
      <h2>Mic, Webcam &amp; Location</h2>
      <p>Tests Mandarin Browser permission controls (Allow / Ask / Block) on virtual devices.</p>
      <div class="bench-row">
        <button class="btn" id="portal-media-test-btn" onclick="testMediaDevices()">Test Mic &amp; Webcam</button>
        <button class="btn secondary" id="portal-geo-test-btn" onclick="testGeolocation()">Location</button>
      </div>
      <div class="bench-row">
        <span class="stat" id="perm-out">Not tested</span>
      </div>
    </div>
  </div>

  <div class="card" style="margin-bottom:24px;">
    <h2>File Import &amp; Upload (M-Disk &amp; System File Manager)</h2>
    <p>Clicking Import triggers Chromium Embedded Framework (CEF) file chooser interception so you can pick from M-Disk File Manager or System File Manager.</p>
    <div class="bench-row">
      <input type="file" id="portal-file-input" multiple style="display:none" />
      <button class="btn" id="portal-import-btn" onclick="triggerPortalFileImport(false)">Import File (M-Disk / System)</button>
      <button class="btn secondary" id="portal-import-mdisk-btn" onclick="triggerPortalFileImport(true)">Pick from M-Disk</button>
      <span class="stat" id="import-out">Ready</span>
    </div>
  </div>

  <div class="card">
    <h2>Live WebGL &amp; Hardware Acceleration Surface</h2>
    <p id="gl-info">Detecting WebGL renderer...</p>
    <canvas id="gl-preview" width="880" height="150"></canvas>
  </div>

  <div class="section">
    <h2>Open-Source Web Notes (Scroll Down to Test Smooth Scrolling)</h2>
    <div class="feed-item">
      <h3>01. Kisapu x86-KS + SClemel WebAssembly Bridge</h3>
      <p>Mandarin Browser integrates directly with MosambiOS Linux, forwarding mouse clicks, wheel scrolling, keyboard shortcuts (Ctrl+A/C/X/V/Z/Y/L/R), and WebAudio synthesis into YuzAUD.</p>
    </div>
    <div class="feed-item">
      <h3>02. Graphics &amp; Hardware Acceleration Pipeline</h3>
      <p>Supports WebGL2, accelerated 2D canvas, and GPU rasterization pipelines in both local Chromium Embedded Framework (CEF) mode and static EdgeOne Pages webview mode.</p>
    </div>
    <div class="feed-item">
      <h3>03. Fast 4G Network Throttling</h3>
      <p>Switch between Fast 4G (4 Mbps down / 3 Mbps up / 20 ms RTT), Slow 3G, Offline, and Unthrottled profiles directly from the browser toolbar.</p>
    </div>
    <div class="feed-item">
      <h3>04. End of Portal Feed</h3>
      <p>You scrolled cleanly to the bottom of the Mandarin Browser Portal! Click any bookmark or enter a website URL above to browse the web.</p>
    </div>
  </div>

  <script>
    function isEmbeddedSrcDoc() {
      try { return window.location.protocol === 'about:' && window.parent !== window; } catch { return false; }
    }

    function portalNav(ev, target) {
      if (isEmbeddedSrcDoc()) {
        ev.preventDefault();
        window.parent.postMessage({ type: 'mandarin-navigate', url: target }, '*');
        return false;
      }
      return true;
    }

    function handleSearchSubmit(ev) {
      if (isEmbeddedSrcDoc()) {
        ev.preventDefault();
        var q = document.getElementById('portal-search-q').value || '';
        var url = 'https://www.bing.com/search?q=' + encodeURIComponent(q.trim());
        window.parent.postMessage({ type: 'mandarin-navigate', url: url }, '*');
        return false;
      }
      return true;
    }

    function playTestTone() {
      const out = document.getElementById('audio-out');
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) {
        if (out) out.textContent = 'WebAudio unavailable';
        return;
      }
      const ctx = new AC();
      if (ctx.state === 'suspended') {
        ctx.resume().catch(function(){});
      }
      [440, 554.37, 659.25].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.value = freq;
        gain.gain.value = 0.22;
        osc.connect(gain);
        gain.connect(ctx.destination);
        const t = ctx.currentTime + idx * 0.09;
        osc.start(t);
        osc.stop(t + 0.16);
      });
      if (out) out.textContent = 'Streaming WebAudio synth -> YuzAUD PCM';
      if (isEmbeddedSrcDoc()) {
        window.parent.postMessage({ type: 'mandarin-audio', freq: 554.37, durationMs: 180, label: 'Portal Synth Chime' }, '*');
      }
    }

    function playHtml5AudioWave() {
      const out = document.getElementById('audio-out');
      try {
        var sampleRate = 22050;
        var numSamples = Math.floor(sampleRate * 0.45);
        var buf = new ArrayBuffer(44 + numSamples * 2);
        var view = new DataView(buf);
        function writeStr(off, s) {
          for (var i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
        }
        writeStr(0, 'RIFF');
        view.setUint32(4, 36 + numSamples * 2, true);
        writeStr(8, 'WAVEfmt ');
        view.setUint32(16, 16, true);
        view.setUint16(20, 1, true);
        view.setUint16(22, 1, true);
        view.setUint32(24, sampleRate, true);
        view.setUint32(28, sampleRate * 2, true);
        view.setUint16(32, 2, true);
        view.setUint16(34, 16, true);
        writeStr(36, 'data');
        view.setUint32(40, numSamples * 2, true);
        for (var i = 0; i < numSamples; i++) {
          var freq = i < numSamples / 2 ? 523.25 : 659.25;
          var env = Math.min(1, i / 400) * Math.min(1, (numSamples - i) / 600);
          var sample = Math.sin((2 * Math.PI * freq * i) / sampleRate) * 0.45 * env;
          view.setInt16(44 + i * 2, Math.round(sample * 32767), true);
        }
        var blob = new Blob([buf], { type: 'audio/wav' });
        var url = URL.createObjectURL(blob);
        var el = document.createElement('audio');
        el.src = url;
        el.volume = 0.85;
        el.play().catch(function(){});
        el.onended = function() { URL.revokeObjectURL(url); };
        if (out) out.textContent = 'Playing WAV via <audio> -> YuzAUD PCM';
        if (isEmbeddedSrcDoc()) {
          window.parent.postMessage({ type: 'mandarin-audio', freq: 659.25, durationMs: 220, label: 'HTML5 <audio> WAV Wave' }, '*');
        }
      } catch (err) {
        if (out) out.textContent = 'Audio error: ' + (err && err.message ? err.message : 'failed');
      }
    }

    function triggerSampleReportDownload() {
      const out = document.getElementById('dl-out');
      var sampleText = [
        'MosambiOS 2.4 LTS — Mandarin Browser System Report',
        'Architecture: Kisapu x86-KS + SClemel 3.8-wasm',
        'Audio Pipeline: YuzAUD Virtual PCM Sound Card (22.05kHz / 44.1kHz)',
        'Timestamp: ' + new Date().toISOString()
      ].join('\\n');
      if (isEmbeddedSrcDoc()) {
        window.parent.postMessage({
          type: 'mandarin-download',
          filename: 'mosambi-vm-report.txt',
          mimeType: 'text/plain',
          url: 'portal://download/mosambi-vm-report.txt',
          content: sampleText
        }, '*');
        if (out) out.textContent = 'Saved mosambi-vm-report.txt to M-Disk Downloads';
        return;
      }
      var a = document.createElement('a');
      a.href = '/api/portal/sample-download?t=' + Date.now();
      a.download = 'mosambi-vm-report.txt';
      document.body.appendChild(a);
      a.click();
      a.remove();
      if (out) out.textContent = 'Download triggered: mosambi-vm-report.txt';
    }

    function triggerJsonBlobDownload() {
      const out = document.getElementById('dl-out');
      var payload = JSON.stringify({
        browser: 'Mandarin Browser',
        os: 'MosambiOS 2.4 LTS',
        user: 'citruser',
        exportedAt: new Date().toISOString()
      }, null, 2);
      if (isEmbeddedSrcDoc()) {
        window.parent.postMessage({
          type: 'mandarin-download',
          filename: 'mandarin-config.json',
          mimeType: 'application/json',
          url: 'portal://download/mandarin-config.json',
          content: payload
        }, '*');
        if (out) out.textContent = 'Saved mandarin-config.json to M-Disk Downloads';
        return;
      }
      var blob = new Blob([payload], { type: 'application/json' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = 'mandarin-config.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function() { URL.revokeObjectURL(url); }, 1500);
      if (out) out.textContent = 'Download triggered: mandarin-config.json';
    }

    async function testMediaDevices() {
      const out = document.getElementById('perm-out');
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        if (out) out.textContent = 'MediaDevices API unavailable';
        return;
      }
      if (out) out.textContent = 'Requesting Mic & Webcam...';
      try {
        var stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
        var aTracks = stream.getAudioTracks().map(function(t) { return t.label || 'Virtual Mic'; });
        var vTracks = stream.getVideoTracks().map(function(t) { return t.label || 'Virtual Webcam'; });
        stream.getTracks().forEach(function(t) { t.stop(); });
        if (out) {
          out.textContent = 'Granted: Mic(' + (aTracks[0] || 'ok') + ') · Cam(' + (vTracks[0] || 'ok') + ')';
        }
      } catch (err) {
        if (out) {
          out.textContent = (err && err.name ? err.name + ': ' : 'Denied: ') + (err && err.message ? err.message : 'Blocked');
        }
      }
    }

    function testGeolocation() {
      const out = document.getElementById('perm-out');
      if (!navigator.geolocation) {
        if (out) out.textContent = 'Geolocation API unavailable';
        return;
      }
      if (out) out.textContent = 'Checking Location permission...';
      navigator.geolocation.getCurrentPosition(
        function(pos) {
          if (out) out.textContent = 'Location Allowed: ' + pos.coords.latitude.toFixed(4) + ', ' + pos.coords.longitude.toFixed(4);
        },
        function(err) {
          if (out) out.textContent = 'Location Denied: ' + (err && err.message ? err.message : 'Blocked');
        },
        { timeout: 3000 }
      );
    }

    function triggerPortalFileImport(preferMDisk) {
      var out = document.getElementById('import-out');
      if (isEmbeddedSrcDoc() && preferMDisk) {
        if (out) out.textContent = 'Opening M-Disk File Manager...';
        window.parent.postMessage({ type: 'mandarin-request-mdisk-import', multiple: true, accept: '*/*' }, '*');
        return;
      }
      var input = document.getElementById('portal-file-input');
      if (!input) return;
      input.value = '';
      if (out) out.textContent = 'Waiting for file import...';
      input.click();
    }

    (function initPortalFileInput() {
      var input = document.getElementById('portal-file-input');
      if (!input) return;
      input.addEventListener('change', function() {
        var out = document.getElementById('import-out');
        var files = input.files;
        if (!files || files.length === 0) {
          if (out) out.textContent = 'No file selected';
          return;
        }
        var first = files[0];
        var reader = new FileReader();
        reader.onload = function() {
          var txt = typeof reader.result === 'string' ? reader.result.replace(/\\s+/g, ' ').trim().slice(0, 48) : '';
          if (out) {
            out.textContent = 'Imported ' + files.length + ' file(s): ' + first.name + ' (' + first.size + ' B)' + (txt ? ' · "' + txt + '"' : '');
          }
        };
        reader.onerror = function() {
          if (out) out.textContent = 'Imported ' + files.length + ' file(s): ' + first.name + ' (' + first.size + ' B)';
        };
        try {
          reader.readAsText(first);
        } catch {
          if (out) out.textContent = 'Imported ' + files.length + ' file(s): ' + first.name + ' (' + first.size + ' B)';
        }
      });

      window.addEventListener('message', function(evt) {
        if (evt.data && evt.data.type === 'mandarin-mdisk-file-selected' && Array.isArray(evt.data.files)) {
          var out = document.getElementById('import-out');
          var first = evt.data.files[0];
          if (out && first) {
            var preview = (first.previewText || '').replace(/\\s+/g, ' ').trim().slice(0, 48);
            out.textContent = 'Imported ' + evt.data.files.length + ' file(s): ' + first.name + ' (' + (first.byteSize || 0) + ' B)' + (preview ? ' · "' + preview + '"' : '');
          }
        }
      });
    })();

    async function runSpeedBench() {
      const out = document.getElementById('bench-out');
      out.textContent = 'Measuring 128 KB payload...';
      const t0 = performance.now();
      try {
        if (!isEmbeddedSrcDoc()) {
          const res = await fetch('/api/portal/bench-payload?t=' + Date.now());
          const ct = (res.headers.get('content-type') || '').toLowerCase();
          if (res.ok && ct.includes('application/octet-stream')) {
            const buf = await res.arrayBuffer();
            const dt = Math.max(1, performance.now() - t0);
            const mbps = ((buf.byteLength * 8) / (dt / 1000) / 1000000).toFixed(2);
            out.textContent = Math.round(buf.byteLength / 1024) + ' KB in ' + Math.round(dt) + ' ms (~' + mbps + ' Mbps)';
            return;
          }
        }
      } catch {}
      // Synthetic 128 KB Fast 4G simulation in static mode
      const buf = new Uint8Array(128 * 1024);
      for (let i = 0; i < buf.length; i += 64) buf[i] = i & 255;
      setTimeout(() => {
        const dt = Math.max(25, Math.round(performance.now() - t0 + 210));
        const mbps = ((buf.byteLength * 8) / (dt / 1000) / 1000000).toFixed(2);
        out.textContent = '128 KB in ' + dt + ' ms (~' + mbps + ' Mbps · Static)';
      }, 210);
    }

    (function initGl() {
      const canvas = document.getElementById('gl-preview');
      const info = document.getElementById('gl-info');
      const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
      if (!gl) {
        info.textContent = '2D fallback active (WebGL disabled)';
        return;
      }
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      const renderer = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
      info.textContent = 'Browser WebGL Renderer: ' + renderer;

      const vs = 'attribute vec2 p; varying vec2 uv; void main(){ uv = p*0.5+0.5; gl_Position = vec4(p,0.0,1.0); }';
      const fs = 'precision mediump float; varying vec2 uv; uniform float t; void main(){ float w = sin(uv.x*9.0 + t)*0.5+0.5; vec3 c = mix(vec3(0.17,0.0,0.12), vec3(0.91,0.33,0.12), w*uv.y); gl_FragColor = vec4(c, 1.0); }';
      const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
      const pr = gl.createProgram();
      gl.attachShader(pr, sh(gl.VERTEX_SHADER, vs));
      gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, fs));
      gl.linkProgram(pr);
      gl.useProgram(pr);
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, -1,1, 1,1]), gl.STATIC_DRAW);
      const loc = gl.getAttribLocation(pr, 'p');
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      const uT = gl.getUniformLocation(pr, 't');
      function loop(now) {
        gl.uniform1f(uT, now * 0.002);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        requestAnimationFrame(loop);
      }
      requestAnimationFrame(loop);
    })();
  </script>
</body>
</html>`;

export const CITRUS_RUNNER_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Citrus Runner 2D — Mosambi Arcade</title>
  <style>
    body {
      margin: 0;
      background: #141418;
      color: #f4f4f5;
      font-family: Ubuntu, system-ui, sans-serif;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      height: 100vh;
      overflow: hidden;
    }
    .bar {
      width: 860px;
      max-width: 95vw;
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 10px;
      font-size: 14px;
    }
    .btn {
      background: #E95420;
      color: #fff;
      border: none;
      border-radius: 6px;
      padding: 6px 12px;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      text-decoration: none;
    }
    canvas {
      max-width: 95vw;
      border-radius: 12px;
      border: 1px solid rgba(255,255,255,0.16);
      background: #1f0a1a;
      cursor: pointer;
    }
    .hint { margin-top: 8px; font-size: 12px; color: #a1a1aa; }
  </style>
</head>
<body>
  <div class="bar">
    <div><strong>Citrus Runner 2D</strong> · Score: <span id="score">0</span> · Best: <span id="best">0</span></div>
    <div>
      <button class="btn" onclick="jump()">Jump / Boost</button>
      <a class="btn" style="background:#32323a;margin-left:6px;" href="/portal" onclick="return goPortal(event)">Back to Portal</a>
    </div>
  </div>
  <canvas id="game" width="860" height="420"></canvas>
  <div class="hint">Click canvas or press Space / Up / W to jump over crates and collect citrus orbs!</div>
  <script>
    function goPortal(ev) {
      try {
        if (window.location.protocol === 'about:' && window.parent !== window) {
          ev.preventDefault();
          window.parent.postMessage({ type: 'mandarin-navigate', url: 'portal://home' }, '*');
          return false;
        }
      } catch {}
      return true;
    }
    const canvas = document.getElementById('game');
    const ctx = canvas.getContext('2d');
    const scoreEl = document.getElementById('score');
    const bestEl = document.getElementById('best');
    let audioCtx = null;
    function beep(freq, dur) {
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        if (!audioCtx) audioCtx = new AC();
        const o = audioCtx.createOscillator();
        const g = audioCtx.createGain();
        o.type = 'sine';
        o.frequency.value = freq;
        g.gain.value = 0.14;
        o.connect(g); g.connect(audioCtx.destination);
        o.start();
        o.stop(audioCtx.currentTime + dur);
      } catch {}
    }

    let py = 320, vy = 0, score = 0, best = 0, speed = 5.5, alive = true, tick = 0;
    const obstacles = [];
    const orbs = [];

    function reset() {
      py = 320; vy = 0; score = 0; speed = 5.5; alive = true;
      obstacles.length = 0; orbs.length = 0;
      beep(520, 0.08);
    }

    function jump() {
      if (!alive) { reset(); return; }
      if (py >= 316) {
        vy = -12.5;
        beep(660, 0.09);
      }
    }

    canvas.addEventListener('pointerdown', jump);
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Space' || e.code === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
        e.preventDefault();
        jump();
      }
    });

    function frame() {
      tick++;
      ctx.fillStyle = '#1d0b1a';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      ctx.fillStyle = '#30142a';
      ctx.fillRect(0, 356, canvas.width, 64);
      ctx.fillStyle = '#E95420';
      ctx.fillRect(0, 356, canvas.width, 3);

      if (alive) {
        vy += 0.62;
        py += vy;
        if (py > 320) { py = 320; vy = 0; }
        speed = Math.min(11, 5.5 + score * 0.004);
        score++;
        if (score > best) best = score;

        if (tick % 85 === 0) {
          obstacles.push({ x: canvas.width + 20, w: 28, h: 36 + (tick % 3) * 10 });
        }
        if (tick % 60 === 30) {
          orbs.push({ x: canvas.width + 20, y: 240 + Math.sin(tick) * 45 });
        }

        for (let i = obstacles.length - 1; i >= 0; i--) {
          const ob = obstacles[i];
          ob.x -= speed;
          if (ob.x < -40) obstacles.splice(i, 1);
          if (ob.x < 134 && ob.x + ob.w > 98 && py + 36 > 356 - ob.h) {
            alive = false;
            beep(180, 0.25);
          }
        }

        for (let i = orbs.length - 1; i >= 0; i--) {
          const orb = orbs[i];
          orb.x -= speed;
          if (Math.hypot(orb.x - 116, orb.y - (py + 18)) < 28) {
            score += 50;
            beep(880, 0.08);
            orbs.splice(i, 1);
          } else if (orb.x < -20) {
            orbs.splice(i, 1);
          }
        }
      }

      for (const orb of orbs) {
        ctx.fillStyle = '#26A269';
        ctx.beginPath();
        ctx.arc(orb.x, orb.y, 11, 0, Math.PI * 2);
        ctx.fill();
      }
      for (const ob of obstacles) {
        ctx.fillStyle = '#E01B24';
        ctx.fillRect(ob.x, 356 - ob.h, ob.w, ob.h);
      }
      ctx.fillStyle = '#E95420';
      ctx.beginPath();
      ctx.arc(116, py + 18, 18, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(123, py + 13, 3.5, 0, Math.PI * 2);
      ctx.fill();

      if (!alive) {
        ctx.fillStyle = 'rgba(0,0,0,0.55)';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 26px Ubuntu, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('Game Over — Click or Press Space to Restart', canvas.width / 2, 200);
      }

      scoreEl.textContent = String(score);
      bestEl.textContent = String(best);
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  </script>
</body>
</html>`;

export const WEBGL_ORBIT_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>WebGL Orbit — Mosambi Arcade</title>
  <style>
    body {
      margin: 0;
      background: #121216;
      color: #f4f4f5;
      font-family: Ubuntu, system-ui, sans-serif;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      height: 100vh;
      overflow: hidden;
    }
    .bar {
      width: 860px;
      max-width: 95vw;
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 10px;
      font-size: 14px;
    }
    .btn {
      background: #E95420;
      color: #fff;
      border: none;
      border-radius: 6px;
      padding: 6px 12px;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      text-decoration: none;
    }
    .stage { position: relative; width: 860px; max-width: 95vw; height: 420px; }
    canvas { position: absolute; inset: 0; width: 100%; height: 100%; border-radius: 12px; border: 1px solid rgba(255,255,255,0.16); }
    .hint { margin-top: 8px; font-size: 12px; color: #a1a1aa; }
  </style>
</head>
<body>
  <div class="bar">
    <div><strong>WebGL Orbit</strong> · Hits: <span id="hits">0</span> · Accuracy Pulse</div>
    <a class="btn" style="background:#32323a;" href="/portal" onclick="return goPortal(event)">Back to Portal</a>
  </div>
  <div class="stage">
    <canvas id="gl" width="860" height="420"></canvas>
    <canvas id="hud" width="860" height="420" style="cursor:crosshair;"></canvas>
  </div>
  <div class="hint">Click the glowing orbital targets to score hits with WebGL shader backdrop &amp; WebAudio synth!</div>
  <script>
    function goPortal(ev) {
      try {
        if (window.location.protocol === 'about:' && window.parent !== window) {
          ev.preventDefault();
          window.parent.postMessage({ type: 'mandarin-navigate', url: 'portal://home' }, '*');
          return false;
        }
      } catch {}
      return true;
    }
    const glCanvas = document.getElementById('gl');
    const hud = document.getElementById('hud');
    const hctx = hud.getContext('2d');
    const hitsEl = document.getElementById('hits');
    const gl = glCanvas.getContext('webgl2') || glCanvas.getContext('webgl');

    let audioCtx = null;
    function chime(freq) {
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        if (!audioCtx) audioCtx = new AC();
        const o = audioCtx.createOscillator();
        const g = audioCtx.createGain();
        o.type = 'triangle';
        o.frequency.value = freq;
        g.gain.value = 0.14;
        o.connect(g); g.connect(audioCtx.destination);
        o.start();
        o.stop(audioCtx.currentTime + 0.11);
      } catch {}
    }

    if (gl) {
      const vs = 'attribute vec2 p; varying vec2 uv; void main(){ uv = p; gl_Position = vec4(p,0.0,1.0); }';
      const fs = 'precision mediump float; varying vec2 uv; uniform float t; void main(){ float d = length(uv); float r = sin(d*14.0 - t*2.5)*0.5+0.5; vec3 col = mix(vec3(0.06,0.04,0.10), vec3(0.91,0.33,0.12), r * 0.25 * smoothstep(1.3, 0.1, d)); gl_FragColor = vec4(col, 1.0); }';
      const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
      const pr = gl.createProgram();
      gl.attachShader(pr, sh(gl.VERTEX_SHADER, vs));
      gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, fs));
      gl.linkProgram(pr);
      gl.useProgram(pr);
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, -1,1, 1,1]), gl.STATIC_DRAW);
      const loc = gl.getAttribLocation(pr, 'p');
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      window._glUniformT = gl.getUniformLocation(pr, 't');
      window._gl = gl;
    }

    let hits = 0;
    let angle = 0;
    const target = { x: 430, y: 210, r: 24 };
    hud.addEventListener('pointerdown', (e) => {
      const r = hud.getBoundingClientRect();
      const x = ((e.clientX - r.left) / r.width) * hud.width;
      const y = ((e.clientY - r.top) / r.height) * hud.height;
      if (Math.hypot(x - target.x, y - target.y) <= target.r + 12) {
        hits++;
        hitsEl.textContent = String(hits);
        chime(520 + (hits % 6) * 90);
        target.x = 90 + ((hits * 197) % 680);
        target.y = 70 + ((hits * 131) % 280);
      } else {
        chime(240);
      }
    });

    function loop(now) {
      angle += 0.025;
      if (window._gl && window._glUniformT) {
        window._gl.uniform1f(window._glUniformT, now * 0.0015);
        window._gl.drawArrays(window._gl.TRIANGLE_STRIP, 0, 4);
      }
      hctx.clearRect(0, 0, hud.width, hud.height);
      const ox = target.x + Math.cos(angle) * 44;
      const oy = target.y + Math.sin(angle) * 24;
      hctx.strokeStyle = 'rgba(233,84,32,0.5)';
      hctx.beginPath();
      hctx.arc(target.x, target.y, target.r + 10, 0, Math.PI * 2);
      hctx.stroke();

      hctx.fillStyle = '#E95420';
      hctx.beginPath();
      hctx.arc(target.x, target.y, target.r, 0, Math.PI * 2);
      hctx.fill();

      hctx.fillStyle = '#26A269';
      hctx.beginPath();
      hctx.arc(ox, oy, 7, 0, Math.PI * 2);
      hctx.fill();
      requestAnimationFrame(loop);
    }
    requestAnimationFrame(loop);
  </script>
</body>
</html>`;
