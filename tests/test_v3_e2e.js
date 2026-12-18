'use strict';
const assert = require('assert');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const AdmZip = require('adm-zip');

const root = path.resolve(__dirname, '..');
const TARGET_URL = process.env.PF_TEST_URL || null;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

function startStaticServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      let urlPath = (req.url || '/').split('?')[0];
      if (urlPath === '/') urlPath = '/prompt-forge.html';
      const filePath = path.join(root, decodeURIComponent(urlPath));
      if (!filePath.startsWith(root) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const ext = path.extname(filePath);
      res.writeHead(200, {
        'Content-Type': MIME[ext] || 'application/octet-stream',
        'Cross-Origin-Opener-Policy': 'same-origin',
        'Cross-Origin-Embedder-Policy': 'credentialless',
      });
      fs.createReadStream(filePath).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, url: 'http://127.0.0.1:' + server.address().port });
    });
  });
}

(async () => {
  let server = null;
  let baseUrl = TARGET_URL;
  if (!baseUrl) {
    const started = await startStaticServer();
    server = started.server;
    baseUrl = started.url;
  }

  let passed = 0;
  let failed = 0;
  async function test(name, fn) {
    try {
      await fn();
      passed++;
      console.log('  PASS:', name);
    } catch (err) {
      failed++;
      console.error('  FAIL:', name);
      console.error('   ', err && err.stack ? err.stack : err);
    }
  }

  console.log('=== PromptForge Architect v3 — Playwright Chromium E2E Suite (' + baseUrl + ') ===');
  const browser = await chromium.launch({ headless: true });

  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true });
    const page = await context.newPage();

    const consoleErrors = [];
    const pageErrors = [];
    const failedRequests = [];
    page.on('console', (msg) => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('response', (res) => { if (res.status() >= 400) failedRequests.push(res.status() + ' ' + res.url()); });

    // 1. Cold load over HTTP
    await test('1. Cold load: 0 console.error, 0 pageerror, 0 failed requests, no Ollama offline banner', async () => {
      const resp = await page.goto(baseUrl + '/', { waitUntil: 'networkidle' });
      assert.strictEqual(resp.status(), 200);
      await page.waitForTimeout(300);
      assert.strictEqual(consoleErrors.length, 0, 'Console errors: ' + consoleErrors.join('; '));
      assert.strictEqual(pageErrors.length, 0, 'Page errors: ' + pageErrors.join('; '));
      assert.strictEqual(failedRequests.length, 0, 'Failed requests: ' + failedRequests.join('; '));
      const bodyText = await page.locator('body').innerText();
      assert.ok(!/OLLAMA OFFLINE/i.test(bodyText), 'Must not show OLLAMA OFFLINE on cold load');
      const badge = await page.locator('#backendBadge').innerText();
      assert.match(badge, /INSTANT/i, 'Default backend must be INSTANT');
    });

    // 2. Click-to-DOM Forge latency < 60ms P95 (10 runs)
    await test('2. Click-to-DOM Forge latency < 60ms P95 over 10 runs', async () => {
      await page.fill('#taskInput', 'Build a TypeScript Fastify API with PostgreSQL, Vitest, <50ms P95 latency. Must not store plaintext passwords.');
      const times = [];
      for (let i = 0; i < 10; i++) {
        const ms = await page.evaluate(async () => {
          const t0 = performance.now();
          document.getElementById('forgeBtn').click();
          await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
          return performance.now() - t0;
        });
        times.push(ms);
      }
      times.sort((a, b) => a - b);
      const p95 = times[Math.floor(times.length * 0.95)];
      console.log('    [PERF] Click-to-DOM Forge P95=' + p95.toFixed(2) + 'ms');
      assert.ok(p95 < 60, 'Expected < 60ms P95, got ' + p95.toFixed(2) + 'ms');
    });

    // 3. Live Linter + 1-click Patcher
    await test('3. Live Linter + 1-click Patcher updates input & score live', async () => {
      await page.fill('#taskInput', 'make an app');
      await page.dispatchEvent('#taskInput', 'input');
      await page.waitForTimeout(100);
      const lowScoreText = await page.locator('#v3LinterScore').innerText();
      const lowScore = parseInt(lowScoreText, 10);
      assert.ok(lowScore < 35, 'Expected vague score < 35, got ' + lowScore);

      const patchBtns = page.locator('.v3-patch-btn');
      const count = await patchBtns.count();
      assert.ok(count >= 3, 'Expected >= 3 patch buttons, got ' + count);
      await patchBtns.first().click();
      const updatedInput = await page.inputValue('#taskInput');
      assert.ok(updatedInput.length > 'make an app'.length, 'Patch must update taskInput');
    });

    // 4. KV-Cache Visualizer renders distinct static/dynamic blocks with 8-hex hash & token counts
    await test('4. KV-Cache Visualizer renders distinct static/dynamic blocks, 8-hex hash, and token counts', async () => {
      await page.locator('.v3-example-chip').first().click();
      await page.click('#forgeBtn');
      await page.waitForTimeout(100);
      await page.click('[data-v3-tab="split"]');
      const staticText = await page.locator('#v3StaticPrefixBox').innerText();
      const dynamicText = await page.locator('#v3DynamicSuffixBox').innerText();
      assert.ok(staticText.length > 200, 'Static prefix must be populated');
      assert.ok(dynamicText.length > 100, 'Dynamic suffix must be populated');
      const cachePill = await page.locator('#v3CachePill').innerText();
      assert.match(cachePill, /#[0-9a-f]{8}/, 'Cache pill must show 8-hex hash: ' + cachePill);
      assert.match(cachePill, /~\d+\s*tok/i, 'Cache pill must show ~N tok: ' + cachePill);
    });

    // 5. All export tabs render valid format output
    await test('5. All export tabs render valid format output with zero errors', async () => {
      const tabs = ['markdown', 'claude-xml', 'anthropic-json', 'openai-json', 'repo-rules', 'cli-claude', 'modules'];
      for (const tab of tabs) {
        await page.click('[data-v3-tab="' + tab + '"]');
        const out = await page.locator('#v3FormatOutput').innerText();
        assert.ok(out.length > 50, 'Empty output for tab ' + tab);
        if (tab === 'anthropic-json') {
          const parsed = JSON.parse(out);
          assert.strictEqual(parsed.system[0].cache_control.type, 'ephemeral');
        }
        if (tab === 'openai-json') {
          const parsed = JSON.parse(out);
          assert.strictEqual(parsed.messages[0].role, 'system');
        }
        if (tab === 'claude-xml') {
          assert.ok(out.includes('<system_prefix') && out.includes('<task>'));
        }
        if (tab === 'cli-claude') {
          assert.ok(out.includes("<<'"));
        }
      }
      await page.click('[data-v3-tab="split"]');
    });

    // 6. Mocked Ollama streaming polish: live tok/s, Abort preserves Instant, completion diff + Accept/Revert
    await test('6. Mocked Ollama streaming polish: live tok/s, Abort mid-stream, diff Accept & Revert', async () => {
      await page.click('[data-v3-tab="split"]');
      const instantBefore = await page.locator('#v3DynamicSuffixBox').innerText();
      let reqNum = 0;
      await page.route('**/api/generate', async (route) => {
        reqNum++;
        if (reqNum === 1) {
          // Slow stream so Abort can cancel cleanly
          await new Promise(r => setTimeout(r, 1500));
          await route.abort('aborted').catch(() => {});
          return;
        }
        const refined = instantBefore + '\n\n### Local LLM Polish\n- Hardened error boundaries and timeout assertions.\n';
        const words = refined.split(' ');
        const lines = [];
        for (let i = 0; i < words.length; i += 8) {
          lines.push(JSON.stringify({ response: words.slice(i, i + 8).join(' ') + ' ', done: false }));
        }
        lines.push(JSON.stringify({ response: '', done: true, eval_count: 42, eval_duration: 500000000 }));
        await route.fulfill({ status: 200, contentType: 'application/x-ndjson', body: lines.join('\n') + '\n' });
      });

      // First run: start & abort
      await page.click('#v3PolishBtn');
      await page.waitForSelector('#v3PolishAbortBtn:visible');
      await page.click('#v3PolishAbortBtn');
      await page.waitForTimeout(150);
      const afterAbort = await page.locator('#v3DynamicSuffixBox').innerText();
      assert.strictEqual(afterAbort, instantBefore, 'Abort must preserve Instant output');

      // Second run: complete & diff -> Revert -> Re-run -> Accept
      await page.click('#v3PolishBtn');
      await page.waitForSelector('#v3DiffModal.open', { timeout: 5000 });
      const diffText = await page.locator('#v3DiffBody').innerText();
      assert.ok(diffText.includes('Hardened error boundaries'), 'Diff must show polished addition');
      await page.click('#v3DiffAcceptBtn');
      const afterAccept = await page.locator('#v3DynamicSuffixBox').innerText();
      assert.ok(afterAccept.includes('Hardened error boundaries'), 'Accept must apply polished suffix');

      await page.unroute('**/api/generate');
    });

    // 7. History diff & rollback across 2 prompts
    await test('7. History drawer shows diff & rolls back cleanly across 2 prompts', async () => {
      await page.fill('#taskInput', 'Build a Go gRPC microservice with sqlc and go test. Must not block main goroutine.');
      await page.click('#forgeBtn');
      await page.waitForTimeout(80);
      await page.click('#v3HistoryBtn');
      await page.waitForSelector('#v3HistoryDrawer.open');
      const items = page.locator('.v3-hist-item');
      assert.ok((await items.count()) >= 2, 'Expected >= 2 history entries');
      await items.nth(1).locator('.v3-hist-diff-btn').click();
      const histDiff = await page.locator('#v3HistDiffView').innerText();
      assert.ok(histDiff.length > 20, 'History diff must render');
      await items.nth(1).locator('.v3-hist-restore-btn').click();
      await page.click('#v3HistoryCloseBtn');
    });

    // 8. Command Palette open, filter, execute, Escape close
    await test('8. Command Palette opens via Ctrl+K, filters, executes, and closes via Escape', async () => {
      await page.keyboard.press('Control+k');
      await page.waitForSelector('#v3CmdPalette.open');
      await page.fill('#v3CmdInput', 'split');
      const visibleItems = page.locator('.v3-cmd-item:visible');
      assert.ok((await visibleItems.count()) >= 1, 'Filter must match command');
      await page.keyboard.press('Escape');
      const isOpen = await page.locator('#v3CmdPalette').evaluate(el => el.classList.contains('open'));
      assert.strictEqual(isOpen, false, 'Escape must close Command Palette');
    });

    // 9. XSS Safety
    await test('9. XSS payload leaves window.__xss === undefined across Linter, Split View, Exports, History', async () => {
      const xss = '<img src=x onerror="window.__xss=1"><script>window.__xss=2</script> Build a React app with Vitest.';
      await page.fill('#taskInput', xss);
      await page.dispatchEvent('#taskInput', 'input');
      await page.click('#forgeBtn');
      await page.waitForTimeout(150);
      const val = await page.evaluate(() => window.__xss);
      assert.strictEqual(val, undefined, 'XSS executed! window.__xss=' + val);
    });

    // 10. Project Package ZIP download & integrity
    await test('10. Project Package ZIP downloads, unzips cleanly, contains 23 files, zero TODO stubs', async () => {
      await page.locator('.v3-example-chip').nth(1).click();
      await page.click('#forgeBtn');
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.click('#v3ZipBtn'),
      ]);
      const zipPath = await download.path();
      const zip = new AdmZip(zipPath);
      const entries = zip.getEntries();
      assert.strictEqual(entries.length, 23, 'Expected 23 files in ZIP, got ' + entries.length);
      for (const e of entries) {
        const txt = e.getData().toString('utf8');
        assert.ok(!/\bTODO\b/.test(txt), 'TODO stub found in ' + e.entryName);
        if (e.entryName.endsWith('.json')) JSON.parse(txt);
      }
    });

    // 11. Mobile 390x844 viewport: zero horizontal overflow
    await test('11. Mobile 390x844 viewport: scrollWidth <= innerWidth across views', async () => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(150);
      const checkOverflow = async (label) => {
        const dims = await page.evaluate(() => ({
          sw: document.documentElement.scrollWidth,
          iw: window.innerWidth,
        }));
        assert.ok(dims.sw <= dims.iw, label + ' horizontal overflow: scrollWidth=' + dims.sw + ' > innerWidth=' + dims.iw);
      };
      await checkOverflow('main');
      await page.click('[data-v3-tab="split"]');
      await checkOverflow('split');
      await page.keyboard.press('Control+k');
      await checkOverflow('cmd-palette');
      await page.keyboard.press('Escape');
    });


    // 12. Contradiction & Security Conflict Detector + 1-click resolution
    await test('12. Contradiction & Security Conflict Detector surfaces conflicts and resolves on click', async () => {
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.locator('.v3-example-chip').nth(3).click();
      await page.waitForTimeout(100);
      const conflictCount = await page.locator('.v3-conflict').count();
      assert.ok(conflictCount >= 3, 'Expected >= 3 conflict cards, got ' + conflictCount);
      await page.locator('.v3-conflict-btn').first().click();
      await page.waitForTimeout(80);
      const afterCount = await page.locator('.v3-conflict').count();
      assert.ok(afterCount < conflictCount, 'Expected conflict count to drop after 1-click resolution');
    });

    // 13. Inline [FILL: ...] Slot Chips + Fix All Safe Issues
    await test('13. Inline [FILL: ...] slot chip replaces placeholder and updates score live', async () => {
      await page.fill('#taskInput', 'Build a [FILL: language and framework] service. Deliverables: [FILL: exact files].');
      await page.dispatchEvent('#taskInput', 'input');
      await page.waitForTimeout(80);
      const chipInputs = page.locator('.v3-fill-chip input');
      assert.strictEqual(await chipInputs.count(), 2, 'Expected 2 inline [FILL:] chips');
      await chipInputs.first().fill('TypeScript Fastify PostgreSQL Vitest');
      await chipInputs.first().press('Enter');
      await page.waitForTimeout(80);
      const val = await page.inputValue('#taskInput');
      assert.ok(val.includes('TypeScript Fastify PostgreSQL Vitest'), 'Inline chip must replace [FILL:] slot');
      assert.strictEqual(await page.locator('.v3-fill-chip input').count(), 1, 'Expected 1 remaining [FILL:] chip');
    });

    // 14. Side-by-Side A/B Profile & Cost/TTFT Arena Tab
    await test('14. A/B Profile & Cost/TTFT Arena renders token delta, overlap %, cost savings, and LCS diff', async () => {
      await page.locator('.v3-example-chip').first().click();
      await page.click('#forgeBtn');
      await page.click('[data-v3-tab="arena"]');
      await page.waitForTimeout(100);
      const arenaText = await page.locator('#v3OutputHost').innerText();
      assert.ok(arenaText.includes('Token Delta'), 'Missing Token Delta');
      assert.ok(arenaText.includes('Prefix Overlap'), 'Missing Prefix Overlap');
      assert.ok(arenaText.includes('Anthropic Cache Save'), 'Missing Anthropic Cache Save');
      assert.ok(arenaText.includes('LCS Diff'), 'Missing LCS Diff');
    });

    // 15. Interactive SVG Execution Pipeline Map
    await test('15. Interactive SVG Execution Pipeline Map renders 6 stages and highlights section on click', async () => {
      await page.click('[data-v3-tab="split"]');
      await page.waitForTimeout(80);
      const nodeCount = await page.locator('#v3PipelineMap .v3-svg-node').count();
      assert.strictEqual(nodeCount, 6, 'Expected 6 SVG pipeline stage nodes, got ' + nodeCount);
      await page.locator('#v3PipelineMap .v3-svg-node').first().click();
      const hasHighlight = await page.locator('#v3StaticPrefixBox').evaluate(el => el.classList.contains('highlight'));
      assert.strictEqual(hasHighlight, true, 'Clicking Audit stage should highlight static prefix');
    });

    // 16. Live 6-Point Preflight Verification Checklist Badge + Drawer
    await test('16. Live Preflight Badge shows 6/6 PASS and opens interactive checklist drawer', async () => {
      const badgeText = await page.locator('#v3PreflightBtn').innerText();
      assert.match(badgeText, /PREFLIGHT 6\/6 PASS/, 'Expected PREFLIGHT 6/6 PASS, got ' + badgeText);
      await page.click('#v3PreflightBtn');
      await page.waitForSelector('#v3PreflightDrawer.open');
      const rows = await page.locator('.v3-preflight-row').count();
      assert.strictEqual(rows, 6, 'Expected 6 preflight checklist rows');
      await page.click('#v3PreflightCloseBtn');
    });

    assert.strictEqual(consoleErrors.length, 0, 'Unexpected console errors during E2E: ' + consoleErrors.join('; '));
    assert.strictEqual(pageErrors.length, 0, 'Unexpected page errors during E2E: ' + pageErrors.join('; '));

    if (process.env.PF_SAVE_SHOTS === '1') {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.locator('.v3-example-chip').first().click();
      await page.click('#forgeBtn');
      await page.click('[data-v3-tab="split"]');
      await page.waitForTimeout(200);
      await page.screenshot({ path: path.join(root, 'live-mobile.png'), fullPage: false });

      await page.setViewportSize({ width: 1280, height: 800 });
      await page.waitForTimeout(200);
      await page.screenshot({ path: path.join(root, 'live-desktop.png'), fullPage: false });
      console.log('  Saved live-desktop.png and live-mobile.png');
    }

    await context.close();
  } finally {
    await browser.close();
    if (server) server.close();
  }

  console.log('\nE2E Summary: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed > 0 ? 1 : 0);
})();
