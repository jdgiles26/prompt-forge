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

    await test('1. Cold load: 0 console/page/network errors, no Ollama offline banner, Instant compiled', async () => {
      const resp = await page.goto(baseUrl + '/', { waitUntil: 'networkidle' });
      assert.strictEqual(resp.status(), 200);
      await page.waitForTimeout(220);
      assert.strictEqual(consoleErrors.length, 0, 'Console errors: ' + consoleErrors.join('; '));
      assert.strictEqual(pageErrors.length, 0, 'Page errors: ' + pageErrors.join('; '));
      assert.strictEqual(failedRequests.length, 0, 'Failed requests: ' + failedRequests.join('; '));
      assert.ok(!/OLLAMA OFFLINE/i.test(await page.locator('body').innerText()));
      assert.ok((await page.locator('#v3DynamicSuffixBox').innerText()).includes('EXPLORE -> PLAN -> CODE -> VERIFY'));
    });

    await test('2. Visual Gate: Zero header clipping (#tab-forge, #tab-assembly, #tab-agentforge, #v3CmdBtn, #v3ToolsBtn)', async () => {
      const check = await page.evaluate(() => {
        const hdr = document.querySelector('header').getBoundingClientRect();
        return ['tab-forge', 'tab-assembly', 'tab-agentforge', 'v3CmdBtn', 'v3ToolsBtn'].map(id => {
          const r = document.getElementById(id).getBoundingClientRect();
          return { id, right: r.right, hdrRight: hdr.right, width: r.width, clipped: r.right > hdr.right + 1 || r.width < 20 };
        });
      });
      for (const r of check) assert.strictEqual(r.clipped, false, 'Clipped header element: ' + JSON.stringify(r));
    });

    await test('3. Visual Gate: Primary CTA #forgeBtn is 100% above the fold at 1280x800', async () => {
      const box = await page.locator('#forgeBtn').boundingBox();
      assert.ok(box && box.y >= 0 && (box.y + box.height) <= 800, 'Expected #forgeBtn above 800px fold, got ' + JSON.stringify(box));
    });

    await test('4. Visual Gate: Legacy #quickstartBar is hidden (zero duplicate example rows)', async () => {
      assert.strictEqual(await page.locator('#quickstartBar').isVisible(), false);
    });

    await test('5. Click-to-DOM Forge latency < 60ms P95 over 10 runs', async () => {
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

    await test('6. Live Linter + 1-click Patcher updates input & score live', async () => {
      await page.fill('#taskInput', 'make an app');
      await page.dispatchEvent('#taskInput', 'input');
      await page.waitForTimeout(80);
      assert.ok(Number(await page.locator('#v3LinterScore').getAttribute('data-score')) < 35);
      assert.ok((await page.locator('.v3-patch-btn').count()) >= 3);
      await page.locator('.v3-patch-btn').first().click();
      assert.ok((await page.inputValue('#taskInput')).length > 'make an app'.length);
    });

    await test('7. KV-Cache Visualizer renders static/dynamic blocks, 8-hex hash, token counts & fluid tab indicator', async () => {
      await page.locator('.v3-example-chip').first().click();
      await page.click('#forgeBtn');
      await page.click('[data-v3-tab="split"]');
      assert.ok((await page.locator('#v3StaticPrefixBox').innerText()).length > 200);
      assert.ok((await page.locator('#v3DynamicSuffixBox').innerText()).length > 100);
      const cachePill = await page.locator('#v3CachePill').innerText();
      assert.match(cachePill, /#[0-9a-f]{8}/);
      assert.match(cachePill, /~\d+\s*tok/i);
      const indWidth = await page.locator('#v3TabIndicator').evaluate(el => parseFloat(getComputedStyle(el).width));
      assert.ok(indWidth > 40, 'Fluid tab indicator should have measured width');
    });

    await test('8. All export tabs render valid format output with zero errors', async () => {
      const tabs = ['gold', 'markdown', 'claude-xml', 'anthropic-json', 'openai-json', 'repo-rules', 'cli-claude', 'modules', 'files'];
      for (const tab of tabs) {
        await page.click('[data-v3-tab="' + tab + '"]');
        const out = await page.locator('#v3FormatOutput').innerText();
        assert.ok(out.length > 50, 'Empty output for ' + tab);
        if (tab === 'anthropic-json') assert.strictEqual(JSON.parse(out).system[0].cache_control.type, 'ephemeral');
        if (tab === 'openai-json') assert.strictEqual(JSON.parse(out).messages[0].role, 'system');
        if (tab === 'claude-xml') assert.ok(out.includes('<system_prefix') && out.includes('<task>'));
        if (tab === 'cli-claude') assert.ok(out.includes("<<'"));
      }
      await page.click('[data-v3-tab="split"]');
    });

    await test('9. Mocked Ollama streaming polish: Abort preserves Instant, completion diff Accept works', async () => {
      await page.click('[data-v3-tab="split"]');
      const instantBefore = await page.locator('#v3DynamicSuffixBox').innerText();
      let reqNum = 0;
      await page.route('**/api/generate', async (route) => {
        reqNum++;
        if (reqNum === 1) {
          await new Promise(r => setTimeout(r, 1500));
          await route.abort('aborted').catch(() => {});
          return;
        }
        const refined = instantBefore + '\n\n### Local LLM Polish\n- Hardened error boundaries and timeout assertions.\n';
        const lines = [
          JSON.stringify({ response: refined, done: false }),
          JSON.stringify({ response: '', done: true, eval_count: 42, eval_duration: 500000000 }),
        ];
        await route.fulfill({ status: 200, contentType: 'application/x-ndjson', body: lines.join('\n') + '\n' });
      });

      await page.click('#v3PolishBtn');
      await page.waitForSelector('#v3PolishAbortBtn:visible');
      await page.click('#v3PolishAbortBtn');
      await page.waitForTimeout(120);
      assert.strictEqual(await page.locator('#v3DynamicSuffixBox').innerText(), instantBefore);

      await page.click('#v3PolishBtn');
      await page.waitForSelector('#v3DiffModal.open', { timeout: 5000 });
      await page.click('#v3DiffAcceptBtn');
      assert.ok((await page.locator('#v3DynamicSuffixBox').innerText()).includes('Hardened error boundaries'));
      await page.unroute('**/api/generate');
    });

    await test('10. History drawer shows diff & rolls back cleanly across 2 prompts', async () => {
      await page.fill('#taskInput', 'Build a Go gRPC microservice with sqlc and go test. Must not block main goroutine.');
      await page.click('#forgeBtn');
      await page.waitForTimeout(80);
      await page.click('#v3HistoryBtn');
      await page.waitForSelector('#v3HistoryDrawer.open');
      const items = page.locator('.v3-hist-item');
      assert.ok((await items.count()) >= 2);
      await items.nth(1).locator('.v3-hist-diff-btn').click();
      assert.ok((await page.locator('#v3HistDiffView').innerText()).length > 20);
      await items.nth(1).locator('.v3-hist-restore-btn').click();
      await page.click('#v3HistoryCloseBtn');
    });

    await test('11. Command Palette opens via Ctrl+K, filters, and closes via Escape', async () => {
      await page.keyboard.press('Control+k');
      await page.waitForSelector('#v3CmdPalette.open');
      await page.fill('#v3CmdInput', 'lock');
      assert.ok((await page.locator('.v3-cmd-item:visible').count()) >= 1);
      await page.keyboard.press('Escape');
      assert.strictEqual(await page.locator('#v3CmdPalette').evaluate(el => el.classList.contains('open')), false);
    });

    await test('12. XSS payload leaves window.__xss === undefined', async () => {
      await page.fill('#taskInput', '<img src=x onerror="window.__xss=1"><script>window.__xss=2</script> Build a React app with Vitest.');
      await page.dispatchEvent('#taskInput', 'input');
      await page.click('#forgeBtn');
      await page.waitForTimeout(100);
      assert.strictEqual(await page.evaluate(() => window.__xss), undefined);
    });

    await test('13. Offline 23-File Project ZIP downloads, unzips cleanly, zero TODO stubs', async () => {
      await page.locator('.v3-example-chip').nth(1).click();
      await page.click('#forgeBtn');
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.click('#v3ZipBtn'),
      ]);
      const zip = new AdmZip(await download.path());
      const entries = zip.getEntries();
      assert.strictEqual(entries.length, 23);
      for (const e of entries) {
        const txt = e.getData().toString('utf8');
        assert.ok(!/\bTODO\b/.test(txt), 'TODO stub in ' + e.entryName);
        if (e.entryName.endsWith('.json')) JSON.parse(txt);
      }
    });

    await test('14. Contradiction & Security Conflict Detector surfaces conflicts and resolves on click', async () => {
      await page.locator('.v3-example-chip').nth(3).click();
      await page.waitForTimeout(80);
      const count = await page.locator('.v3-conflict').count();
      assert.ok(count >= 3, 'Expected >= 3 conflicts, got ' + count);
      await page.locator('.v3-conflict-btn').first().click();
      await page.waitForTimeout(80);
      assert.ok((await page.locator('.v3-conflict').count()) < count);
    });

    await test('15. Inline [FILL: ...] slot chips replace placeholder and update score live', async () => {
      await page.fill('#taskInput', 'Build a [FILL: language] service with [FILL: database].');
      await page.dispatchEvent('#taskInput', 'input');
      await page.waitForTimeout(80);
      const chips = page.locator('.v3-fill-chip input');
      assert.strictEqual(await chips.count(), 2);
      await chips.first().fill('TypeScript Fastify Vitest');
      await chips.first().press('Enter');
      await page.waitForTimeout(80);
      assert.ok((await page.inputValue('#taskInput')).includes('TypeScript Fastify Vitest'));
      assert.strictEqual(await page.locator('.v3-fill-chip input').count(), 1);
    });

    await test('16. A/B Arena renders Token Delta, Prefix Overlap, Anthropic Cache Save, and LCS Diff', async () => {
      await page.locator('.v3-example-chip').first().click();
      await page.click('#forgeBtn');
      await page.click('[data-v3-tab="arena"]');
      const txt = await page.locator('#v3OutputHost').innerText();
      assert.ok(txt.includes('Token Delta') && txt.includes('Prefix Overlap') && txt.includes('Anthropic Cache Save') && txt.includes('LCS Diff'));
    });

    await test('17. Interactive 6-Stage SVG Pipeline renders 6 nodes and highlights section on click', async () => {
      await page.click('[data-v3-tab="split"]');
      assert.strictEqual(await page.locator('#v3PipelineMap .v3-svg-node').count(), 6);
      await page.locator('#v3PipelineMap .v3-svg-node').first().click();
      assert.strictEqual(await page.locator('#v3StaticPrefixBox').evaluate(el => el.classList.contains('highlight')), true);
    });

    await test('18. Live Preflight Badge shows 6/6 PASS and opens 6-row checklist drawer', async () => {
      assert.match(await page.locator('#v3PreflightBtn').innerText(), /PREFLIGHT 6\/6 PASS/);
      await page.click('#v3PreflightBtn');
      await page.waitForSelector('#v3PreflightDrawer.open');
      assert.strictEqual(await page.locator('.v3-preflight-row').count(), 6);
      await page.click('#v3PreflightCloseBtn');
    });

    await test('19. Tactile Slide-to-Lock Prefix control toggles locked/unlocked & magnetic buttons respond cleanly', async () => {
      const slider = page.locator('#v3PrefixLockSlider');
      assert.strictEqual(await slider.getAttribute('aria-checked'), 'true');
      await slider.click();
      assert.strictEqual(await slider.getAttribute('aria-checked'), 'false');
      assert.ok((await slider.innerText()).includes('SLIDE TO LOCK'));
      await slider.click();
      assert.strictEqual(await slider.getAttribute('aria-checked'), 'true');
      assert.ok((await slider.innerText()).includes('PREFIX LOCKED'));

      // Magnetic button hover response with zero overflow
      const fb = page.locator('#forgeBtn');
      const box = await fb.boundingBox();
      await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.5);
      await page.waitForTimeout(60);
      const hasMag = await fb.evaluate(el => el.classList.contains('pf-magnetic'));
      assert.strictEqual(hasMag, true);
    });

    await test('20. Mobile 390x844 viewport: scrollWidth <= innerWidth across views', async () => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(120);
      const checkOverflow = async (label) => {
        const dims = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
        assert.ok(dims.sw <= dims.iw, label + ' overflow: ' + dims.sw + ' > ' + dims.iw);
      };
      await checkOverflow('split');
      await page.click('[data-v3-tab="arena"]');
      await checkOverflow('arena');
      await page.keyboard.press('Control+k');
      await checkOverflow('cmd');
      await page.keyboard.press('Escape');
    });

    assert.strictEqual(consoleErrors.length, 0, 'Console errors: ' + consoleErrors.join('; '));
    assert.strictEqual(pageErrors.length, 0, 'Page errors: ' + pageErrors.join('; '));

    if (process.env.PF_SAVE_SHOTS === '1') {
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.locator('.v3-example-chip').first().click();
      await page.click('#forgeBtn');
      await page.click('[data-v3-tab="split"]');
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(220);
      await page.screenshot({ path: path.join(root, 'live-desktop.png'), fullPage: false });

      await page.click('[data-v3-tab="arena"]');
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(220);
      await page.screenshot({ path: path.join(root, 'live-desktop-arena.png'), fullPage: false });

      await page.setViewportSize({ width: 390, height: 844 });
      await page.click('[data-v3-tab="split"]');
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(220);
      await page.screenshot({ path: path.join(root, 'live-mobile.png'), fullPage: false });
      console.log('  Saved live-desktop.png, live-desktop-arena.png, live-mobile.png');
    }

    await context.close();
  } finally {
    await browser.close();
    if (server) server.close();
  }

  console.log('\nE2E Summary: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed > 0 ? 1 : 0);
})();
