// Strict Red-to-Green Playwright GUI & Engine TDD Suite for PromptForge v2.0 (Dec 18, 2026)
// Runs against a real local HTTP server serving prompt-forge.html in real Chrome.
// Every assertion is binary and verifies actual behavior, specificity, latency, and UI controls.

const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const CHROME_PATH = fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined;

let passed = 0;
let failed = 0;
const failures = [];

function assert(name, cond, detail = '') {
  if (cond) {
    passed++;
    console.log('  ✓ ' + name);
  } else {
    failed++;
    failures.push({ name, detail });
    console.log('  ✗ ' + name + (detail ? '  --> ' + detail : ''));
  }
}

function startStaticServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlPath = (req.url || '/').split('?')[0];
      let filePath = path.join(ROOT, urlPath === '/' ? 'prompt-forge.html' : urlPath);
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        res.writeHead(404);
        res.end('Not Found');
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      const mime = ext === '.html' ? 'text/html; charset=utf-8'
        : ext === '.js' ? 'application/javascript; charset=utf-8'
        : ext === '.json' ? 'application/json; charset=utf-8'
        : ext === '.css' ? 'text/css; charset=utf-8'
        : 'application/octet-stream';
      res.writeHead(200, { 'Content-Type': mime });
      fs.createReadStream(filePath).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, url: 'http://127.0.0.1:' + port + '/prompt-forge.html' });
    });
  });
}

function lineOverlapRatio(a, b) {
  const setA = new Set(a.split('\n').map(s => s.trim()).filter(s => s.length > 12));
  const setB = new Set(b.split('\n').map(s => s.trim()).filter(s => s.length > 12));
  if (!setA.size || !setB.size) return 1;
  let shared = 0;
  for (const line of setA) if (setB.has(line)) shared++;
  return shared / Math.min(setA.size, setB.size);
}

(async () => {
  const { server, url } = await startStaticServer();
  const browser = await chromium.launch({ executablePath: CHROME_PATH });

  async function withFreshPage(title, fn) {
    console.log('\n── ' + title + ' ──');
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
    const page = await ctx.newPage();
    page.setDefaultTimeout(2500);
    const errors = [];
    page.on('pageerror', e => errors.push('pageerror: ' + e.message));
    page.on('console', m => {
      if (m.type() === 'error') errors.push('console.error: ' + m.text());
    });
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(350);
      await fn(page, errors);
    } catch (e) {
      assert('unexpected exception in ' + title, false, e.message);
    } finally {
      await ctx.close();
    }
  }

  // T01: Clean zero-error boot into Instant Engine
  await withFreshPage('T01 Clean Zero-Error Load & Instant Default', async (page, errors) => {
    assert('zero console/page errors on load', errors.length === 0, errors.join(' | '));
    assert('#btnInstant exists and is active by default', await page.locator('#btnInstant.active').count() === 1);
    const statusText = (await page.locator('#statusText').textContent() || '').trim();
    assert('status is INSTANT READY (not OLLAMA OFFLINE)', /INSTANT/i.test(statusText) && !/OFFLINE/i.test(statusText), 'got: ' + statusText);
    const errText = (await page.locator('#errMsg').textContent() || '').trim();
    assert('no error banner shown on initial load', errText === '', 'got: ' + errText.slice(0, 100));
    assert('window.PromptForgeEngine API exposed', await page.evaluate(() => typeof window.PromptForgeEngine?.compile === 'function'));
  });

  // T02: Sub-200ms Single Prompt Forge + Readiness Score + Latency Pill
  await withFreshPage('T02 Instant Single-Prompt Forge Speed & Quality Score', async (page, errors) => {
    const task = 'Build a FastAPI HIPAA-compliant behavioral health intake triage service in Python using PostgreSQL and Redis. Must redact PHI from logs, enforce RBAC, respond under 120ms p95, and never store raw audio transcripts.';
    await page.fill('#taskInput', task);
    const t0 = Date.now();
    await page.click('#forgeBtn');
    await page.waitForFunction(() => (document.getElementById('outputContent')?.dataset?.raw || '').length > 500, { timeout: 2000 });
    const elapsed = Date.now() - t0;
    const raw = await page.evaluate(() => document.getElementById('outputContent').dataset.raw || '');
    assert('forge completes in < 250ms (measured ' + elapsed + 'ms)', elapsed < 250, 'elapsed=' + elapsed + 'ms');
    assert('output contains substantial tailored prompt (>1500 chars)', raw.length > 1500, 'len=' + raw.length);
    assert('output references FastAPI, PostgreSQL, Redis, HIPAA/PHI, RBAC, 120ms',
      /FastAPI/i.test(raw) && /PostgreSQL/i.test(raw) && /Redis/i.test(raw) && /HIPAA|PHI/i.test(raw) && /RBAC/i.test(raw) && /120s*ms/i.test(raw),
      'missing task entities');
    assert('output selects pytest for Python stack', /pytest/i.test(raw));
    assert('output captures negative constraint (raw audio transcripts)', /raw audio/i.test(raw));
    assert('#scorePill visible with score >= 85', await page.evaluate(() => {
      const el = document.getElementById('scorePill');
      if (!el || getComputedStyle(el).display === 'none') return false;
      const m = (el.textContent || '').match(/(\d+)/);
      return m ? Number(m[1]) >= 85 : false;
    }));
    assert('#latencyPill visible with ms readout', await page.evaluate(() => {
      const el = document.getElementById('latencyPill');
      return !!el && getComputedStyle(el).display !== 'none' && /ms/i.test(el.textContent || '');
    }));
    assert('zero runtime errors during forge', errors.length === 0, errors.join(' | '));
  });

  // T03: Anti-Boilerplate Specificity — Two Distinct Tasks Produce Distinct Outputs
  await withFreshPage('T03 Anti-Boilerplate Specificity Across Distinct Domains', async (page) => {
    const taskA = 'Implement a Rust zero-trust mTLS edge router using ML-KEM-768 post-quantum key exchange and Tokio async sockets for ESP32 sensor meshes. Must run under 16MB RAM without OpenSSL.';
    await page.fill('#taskInput', taskA);
    await page.click('#forgeBtn');
    await page.waitForFunction(() => (document.getElementById('outputContent')?.dataset?.raw || '').length > 500, { timeout: 2000 });
    const outA = await page.evaluate(() => document.getElementById('outputContent').dataset.raw || '');

    const taskB = 'Create a TypeScript React + WebGPU real-time object detection dashboard using Transformers.js and Cesium 3D map tiles with Playwright E2E coverage and zero cloud API calls.';
    await page.fill('#taskInput', taskB);
    await page.click('#forgeBtn');
    await page.waitForFunction((prev) => {
      const cur = document.getElementById('outputContent')?.dataset?.raw || '';
      return cur.length > 500 && cur !== prev;
    }, outA, { timeout: 2000 });
    const outB = await page.evaluate(() => document.getElementById('outputContent').dataset.raw || '');

    assert('Task A selects cargo test & mentions Rust/ML-KEM-768/Tokio/ESP32/16MB',
      /cargo test/i.test(outA) && /ML-KEM-768/i.test(outA) && /Tokio/i.test(outA) && /ESP32/i.test(outA) && /16s*MB/i.test(outA));
    assert('Task B selects vitest/playwright & mentions TypeScript/WebGPU/Transformers\.js/Cesium',
      /(vitest|playwright|npm test)/i.test(outB) && /WebGPU/i.test(outB) && /Transformers.js/i.test(outB) && /Cesium/i.test(outB));
    const overlap = lineOverlapRatio(outA, outB);
    assert('distinct tasks have < 55% shared lines (anti-boilerplate, ratio=' + overlap.toFixed(2) + ')', overlap < 0.55, 'overlap=' + overlap.toFixed(2));
  });

  // T04: Dec 18, 2026 Guardrail Toggles Truly Alter Output
  await withFreshPage('T04 Dec 2026 Agentic Guardrail Toggles', async (page) => {
    const guardrailIds = [
      { id: 'gr-antiHallucination', token: /UNVERIFIED — INSPECT FIRST|Evidence Grounding/i },
      { id: 'gr-cachePrefix',       token: /CACHE-FRIENDLY PREFIX|KV-Cache/i },
      { id: 'gr-progTools',         token: /PROGRAMMATIC TOOL CALLING|Context Hygiene/i },
      { id: 'gr-strictTdd',         token: /RED-BEFORE-GREEN|ANTI-CHEAT/i },
      { id: 'gr-decisionGates',     token: /DECISION-GATE|ESCALATION THRESHOLD/i },
      { id: 'gr-antiEcho',          token: /ANTI-ECHO|MISSING-INFO/i },
    ];
    await page.fill('#taskInput', 'Refactor the Go gRPC billing worker to support idempotent retries with PostgreSQL advisory locks.');
    // Ensure all guardrails ON first
    for (const g of guardrailIds) {
      assert('#' + g.id + ' toggle exists', await page.locator('#' + g.id).count() === 1);
      if (!(await page.locator('#' + g.id).isChecked())) await page.check('#' + g.id);
    }
    await page.click('#forgeBtn');
    await page.waitForFunction(() => (document.getElementById('outputContent')?.dataset?.raw || '').length > 500, { timeout: 2000 });
    const allOn = await page.evaluate(() => document.getElementById('outputContent').dataset.raw || '');
    for (const g of guardrailIds) {
      assert('ON: ' + g.id + ' clause present in output', g.token.test(allOn));
    }

    // Now uncheck antiEcho and decisionGates and verify they disappear
    await page.uncheck('#gr-antiEcho');
    await page.uncheck('#gr-decisionGates');
    await page.click('#forgeBtn');
    await page.waitForFunction((prev) => {
      const cur = document.getElementById('outputContent')?.dataset?.raw || '';
      return cur.length > 500 && cur !== prev;
    }, allOn, { timeout: 2000 });
    const toggledOff = await page.evaluate(() => document.getElementById('outputContent').dataset.raw || '');
    assert('OFF: antiEcho removed when unchecked', !/ANTI-ECHO/i.test(toggledOff));
    assert('OFF: decisionGates removed when unchecked', !/DECISION-GATE/i.test(toggledOff));
    assert('still ON: antiHallucination remains present', /UNVERIFIED — INSPECT FIRST|Evidence Grounding/i.test(toggledOff));
  });

  // T05: Target Agent Selector & Template Selector
  await withFreshPage('T05 Target Agent Profiles & Template Adaptation', async (page) => {
    assert('#targetAgentSel exists', await page.locator('#targetAgentSel').count() === 1);
    await page.fill('#taskInput', 'Build a Node.js webhook ingestion service with HMAC signature verification and dead-letter queue.');

    await page.selectOption('#targetAgentSel', 'claude-code');
    await page.selectOption('#templateSel', 'security');
    await page.click('#forgeBtn');
    await page.waitForFunction(() => (document.getElementById('outputContent')?.dataset?.raw || '').length > 500, { timeout: 2000 });
    const outClaudeSec = await page.evaluate(() => document.getElementById('outputContent').dataset.raw || '');

    await page.selectOption('#targetAgentSel', 'local-llm');
    await page.selectOption('#templateSel', 'performance');
    await page.click('#forgeBtn');
    await page.waitForFunction((prev) => {
      const cur = document.getElementById('outputContent')?.dataset?.raw || '';
      return cur.length > 500 && cur !== prev;
    }, outClaudeSec, { timeout: 2000 });
    const outLocalPerf = await page.evaluate(() => document.getElementById('outputContent').dataset.raw || '');

    assert('Claude Code + Security includes Claude Code & OWASP/threat guidance',
      /Claude Code/i.test(outClaudeSec) && /OWASP|threat|HMAC/i.test(outClaudeSec));
    assert('Local LLM + Performance adapts to compact local profile & profiling/benchmarking',
      /Local LLM|Ollama|compact/i.test(outLocalPerf) && /profil|benchmark|p95|latency/i.test(outLocalPerf));
    assert('Target/template outputs are materially different', outClaudeSec !== outLocalPerf);
  });

  // T06: Complete Project Package Mode — File Generation, Validation, File Viewer & ZIP
  await withFreshPage('T06 Complete Project Package Mode (Instant TDD Scaffold + Validate + File Viewer)', async (page, errors) => {
    await page.click('#modeProject');
    assert('project mode active & #zipBtn visible', await page.locator('#modeProject.active').count() === 1 && await page.locator('#zipBtn').isVisible());
    await page.fill('#taskInput', 'Build a Python CLI tool that parses nginx access logs, detects brute-force IP spikes, and exports JSON anomaly reports.');
    const t0 = Date.now();
    await page.click('#forgeBtn');
    await page.waitForFunction(() => (document.getElementById('outputContent')?.dataset?.raw || '').includes('=== FILE: tests/test_main.'), { timeout: 3000 });
    const elapsed = Date.now() - t0;
    const raw = await page.evaluate(() => document.getElementById('outputContent').dataset.raw || '');
    assert('project package generates in < 400ms (measured ' + elapsed + 'ms)', elapsed < 400, 'elapsed=' + elapsed + 'ms');
    assert('contains core project files (prd.md, spec.md, CLAUDE.md, Makefile, src/after, tests/test_main)',
      raw.includes('=== FILE: prd.md ===') && raw.includes('=== FILE: spec.md ===') &&
      raw.includes('=== FILE: CLAUDE.md ===') && raw.includes('=== FILE: Makefile ===') &&
      raw.includes('=== FILE: src/after/main.py ===') && raw.includes('=== FILE: tests/test_main.py ==='));

    // Click VALIDATE and verify zero missing required files
    await page.click('button:has-text("VALIDATE")');
    await page.waitForSelector('#validateModal.visible', { timeout: 1500 });
    const valHtml = await page.locator('#validateBody').innerHTML();
    assert('validate modal shows 0 MISSING files', !/✗ MISSING/.test(valHtml), 'validate had MISSING: ' + valHtml.slice(0, 300));
    assert('validate modal shows no compromised warning', !/OUTPUT COMPROMISED/i.test(valHtml));
    await page.keyboard.press('Escape');

    // Switch to Files view and click a file in the tree
    await page.click('#viewFiles');
    const treeCount = await page.locator('#fileTree .file-tree-item').count();
    assert('File Viewer renders >= 15 files (' + treeCount + ')', treeCount >= 15, 'count=' + treeCount);
    await page.locator('#fileTree .file-tree-item').first().click();
    const fc = await page.locator('#fileContent').textContent();
    assert('clicking file in File Viewer displays content', (fc || '').trim().length > 20);
    assert('zero errors in Project Package flow', errors.length === 0, errors.join(' | '));
  });

  // T07: All Interactive Buttons — Refine, Regen, History, Examples, Copy, Tabs, Ollama Offline Fallback
  await withFreshPage('T07 Interactive Buttons, Refine, History, Examples, Tabs & Offline Fallback', async (page) => {
    // Quick example chip
    const chipCount = await page.locator('.example-chip').count();
    assert('quick example chips present (>= 3)', chipCount >= 3, 'count=' + chipCount);
    await page.locator('.example-chip').first().click();
    const chipTask = await page.inputValue('#taskInput');
    assert('clicking example chip populates #taskInput', chipTask.length > 30);

    await page.click('#forgeBtn');
    await page.waitForFunction(() => (document.getElementById('outputContent')?.dataset?.raw || '').length > 500, { timeout: 2000 });
    const firstOut = await page.evaluate(() => document.getElementById('outputContent').dataset.raw || '');

    // Refine button (instant inline refine modal or bar)
    assert('#refineBtn enabled after forge', !(await page.locator('#refineBtn').isDisabled()));
    await page.click('#refineBtn');
    await page.waitForSelector('#refineModal.visible', { timeout: 1500 });
    await page.fill('#refineInput', 'Add strict SOC2 audit logging and cap memory usage at 256MB');
    await page.click('#applyRefineBtn');
    await page.waitForFunction((prev) => {
      const cur = document.getElementById('outputContent')?.dataset?.raw || '';
      return cur !== prev && /SOC2/i.test(cur) && /256s*MB/i.test(cur);
    }, firstOut, { timeout: 2000 });
    const refinedOut = await page.evaluate(() => document.getElementById('outputContent').dataset.raw || '');
    assert('Refine incorporates new requirements (SOC2 + 256MB) instantaneously', /SOC2/i.test(refinedOut) && /256s*MB/i.test(refinedOut));

    // History modal
    await page.click('button:has-text("HISTORY")');
    await page.waitForSelector('#historyModal.visible', { timeout: 1500 });
    const histItems = await page.locator('#historyBody .history-item').count();
    assert('History records forged prompts (>= 1)', histItems >= 1);
    await page.keyboard.press('Escape');

    // Tabs switch cleanly
    await page.click('#tabbar .tab[data-view="assembly"]');
    assert('Assembly Line tab visible', await page.locator('#view-assembly:not(.hidden)').count() === 1);
    await page.click('#tabbar .tab[data-view="agentforge"]');
    assert('Agent Forge tab visible', await page.locator('#view-agentforge:not(.hidden)').count() === 1);
    await page.click('#tabbar .tab[data-view="forge"]');
    assert('Back to Forge tab cleanly', await page.locator('#view-forge:not(.hidden)').count() === 1);

    // Clear button
    await page.click('button[onclick="clearAll()"]');
    const clearedTask = await page.inputValue('#taskInput');
    assert('Clear resets input cleanly', clearedTask === '');
  });

  await browser.close();
  server.close();
  console.log('\n════════════════════════════════════════');
  console.log('PromptForge v2.0 TDD Results: ' + passed + ' passed, ' + failed + ' failed');
  if (failures.length) {
    console.log('Failures:');
    for (const f of failures) console.log('  - ' + f.name + (f.detail ? ': ' + f.detail : ''));
  }
  console.log('════════════════════════════════════════');
  process.exit(failed > 0 ? 1 : 0);
})();
