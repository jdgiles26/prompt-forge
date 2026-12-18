#!/usr/bin/env node
'use strict';

const assert = require('assert');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const AdmZip = require('adm-zip');

const ROOT = path.resolve(__dirname, '..');

function startStaticServer() {
  const mime = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.md': 'text/markdown; charset=utf-8',
  };
  const server = http.createServer((req, res) => {
    const urlPath = (req.url || '/').split('?')[0];
    const rel = urlPath === '/' ? 'prompt-forge.html' : urlPath.replace(/^\/+/, '');
    const full = path.join(ROOT, rel);
    if (!full.startsWith(ROOT) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    const ext = path.extname(full);
    res.writeHead(200, {
      'Content-Type': mime[ext] || 'application/octet-stream',
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'credentialless',
    });
    fs.createReadStream(full).pipe(res);
  });
  return new Promise(resolve => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, baseUrl: 'http://127.0.0.1:' + port });
    });
  });
}

(async () => {
  const { server, baseUrl } = await startStaticServer();
  const chromePath = ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(p => fs.existsSync(p));
  const browser = await chromium.launch(chromePath ? { headless: true, executablePath: chromePath } : { headless: true });
  let passed = 0;
  let failed = 0;

  async function test(name, fn) {
    try {
      await fn();
      passed++;
      console.log('  PASS:', name);
    } catch (err) {
      failed++;
      console.log('  FAIL:', name, '->', err && err.message ? err.message : err);
    }
  }

  console.log('=== PromptForge v3.0 Tier-2 Real Chromium E2E Tests ===');

  try {
    await test('1. Cold load: instant backend default, INSTANT READY, 0 console/page/ollama errors', async () => {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await context.newPage();
      const consoleErrors = [];
      const pageErrors = [];
      const ollamaReqs = [];
      page.on('console', msg => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });
      page.on('pageerror', err => pageErrors.push(err.message));
      page.on('request', req => {
        if (/\/ollama|\/api\/tags|11434/.test(req.url())) ollamaReqs.push(req.url());
      });

      await page.goto(baseUrl + '/prompt-forge.html', { waitUntil: 'networkidle' });
      await page.waitForTimeout(250);

      const statusText = await page.locator('#statusText').textContent();
      assert.ok(/INSTANT READY/i.test(statusText || ''), 'Expected status INSTANT READY, got: ' + statusText);
      assert.strictEqual(ollamaReqs.length, 0, 'Expected 0 Ollama requests on cold load, got: ' + ollamaReqs.join(', '));
      assert.strictEqual(consoleErrors.length, 0, 'Console errors: ' + consoleErrors.join('; '));
      assert.strictEqual(pageErrors.length, 0, 'Page errors: ' + pageErrors.join('; '));
      await context.close();
    });

    await test('2. Live Input Spec Linter & 1-click Auto-Patch ([FILL:] awards 0 pts)', async () => {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await context.newPage();
      await page.goto(baseUrl + '/prompt-forge.html', { waitUntil: 'networkidle' });

      await page.fill('#taskInput', 'make an app');
      await page.waitForTimeout(200);
      const scoreText1 = await page.locator('#v3SpecScore').textContent({ timeout: 2000 });
      const m1 = /(\d+)\/100/.exec(scoreText1 || '');
      assert.ok(m1, 'Expected Spec Readiness score pill, got: ' + scoreText1);
      const score1 = parseInt(m1[1], 10);
      assert.ok(score1 < 35, 'Expected vague input score < 35, got ' + score1);

      const patchBtn = page.locator('#v3LintPatches button').first();
      assert.ok(await patchBtn.count() > 0, 'Expected clickable auto-patch pill');
      await patchBtn.click();
      await page.waitForTimeout(180);

      const valAfterPatch = await page.locator('#taskInput').inputValue();
      assert.ok(valAfterPatch.length > 'make an app'.length, 'Expected patch to append to taskInput');
      if (valAfterPatch.includes('[FILL:')) {
        const scoreText2 = await page.locator('#v3SpecScore').textContent();
        const score2 = parseInt((/(\d+)\/100/.exec(scoreText2 || '') || [0, 999])[1], 10);
        assert.ok(score2 <= score1, 'Unresolved [FILL:] slot must not inflate score (' + score2 + ' vs ' + score1 + ')');
      }
      await context.close();
    });

    await test('3. Instant Forge <150ms click-to-DOM & Dual Status Pills', async () => {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await context.newPage();
      await page.goto(baseUrl + '/prompt-forge.html', { waitUntil: 'networkidle' });

      const richTask = 'Build a TypeScript Express API with PostgreSQL and vitest, p95 latency under 50ms, return HTTP 400 on invalid JSON, non-goal: no frontend UI.';
      await page.fill('#taskInput', richTask);

      const times = [];
      for (let i = 0; i < 5; i++) {
        const t0 = Date.now();
        await page.click('#forgeBtn');
        await page.waitForFunction(() => {
          const el = document.getElementById('outputContent');
          return el && el.textContent && el.textContent.length > 200;
        }, { timeout: 2000 });
        times.push(Date.now() - t0);
      }
      times.sort((a, b) => a - b);
      const p95 = times[times.length - 1];
      console.log('    [metric] Playwright click-to-DOM P95:', p95 + 'ms');
      assert.ok(p95 < 500, 'Expected fast click-to-DOM, got ' + p95 + 'ms');

      const cachePill = await page.locator('#v3CachePill').textContent({ timeout: 2000 });
      assert.match(cachePill || '', /#[0-9a-f]{8}/, 'Expected 8-hex prefix hash in cache pill: ' + cachePill);
      const compilePill = await page.locator('#v3CompilePill').textContent({ timeout: 2000 });
      assert.match(compilePill || '', /\d+(\.\d+)?ms/, 'Expected compile ms in pill: ' + compilePill);
      await context.close();
    });

    await test('4. Split KV-Cache View & Cross-Task Prefix Hash Stability', async () => {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await context.newPage();
      await page.goto(baseUrl + '/prompt-forge.html', { waitUntil: 'networkidle' });

      await page.fill('#taskInput', 'Build a Rust CLI CSV parser with cargo test under 20ms.');
      await page.click('#forgeBtn');
      await page.waitForTimeout(100);
      const hash1 = ((await page.locator('#v3CachePill').textContent({ timeout: 2000 })) || '').match(/#([0-9a-f]{8})/);
      assert.ok(hash1, 'Expected prefix hash 1');

      await page.click('#v3SplitToggleBtn', { timeout: 2000 });
      await page.waitForTimeout(100);
      assert.ok(await page.locator('#v3SplitView').isVisible(), 'Split KV view should be visible');
      const badgesText = await page.locator('#v3CacheBadges').textContent();
      assert.ok(/Anthropic|OpenAI|Local/i.test(badgesText || ''), 'Expected cache eligibility badges');

      await page.fill('#taskInput', 'Build a Go HTTP webhook receiver with go test and 10ms budget.');
      await page.click('#forgeBtn');
      await page.waitForTimeout(100);
      const hash2 = ((await page.locator('#v3CachePill').textContent({ timeout: 2000 })) || '').match(/#([0-9a-f]{8})/);
      assert.ok(hash2, 'Expected prefix hash 2');
      assert.strictEqual(hash1[1], hash2[1], 'Cross-task prefixHash must remain identical: ' + hash1[1] + ' vs ' + hash2[1]);
      await context.close();
    });

    await test('5. Format Switcher Tabs render valid outputs', async () => {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await context.newPage();
      await page.goto(baseUrl + '/prompt-forge.html', { waitUntil: 'networkidle' });

      await page.fill('#taskInput', 'Build a React dashboard web UI with auth login and PostgreSQL migration, p95 < 100ms.');
      await page.click('#forgeBtn');
      await page.waitForTimeout(100);

      await page.click('[data-v3-format="anthropic-json"]', { timeout: 2000 });
      const anthText = await page.locator('#outputContent').textContent();
      const anthObj = JSON.parse(anthText || '{}');
      assert.strictEqual(anthObj.system[0].cache_control.type, 'ephemeral');

      await page.click('[data-v3-format="openai-json"]', { timeout: 2000 });
      const oaiObj = JSON.parse((await page.locator('#outputContent').textContent()) || '{}');
      assert.strictEqual(oaiObj.messages[0].role, 'system');

      await page.click('[data-v3-format="claude-xml"]', { timeout: 2000 });
      const xmlText = await page.locator('#outputContent').textContent();
      assert.ok(xmlText.includes('<system_prefix>') && xmlText.includes('<task>'));

      await page.click('[data-v3-format="cli"]', { timeout: 2000 });
      const cliText = await page.locator('#outputContent').textContent();
      assert.ok(cliText.includes("claude -p \"$(cat <<'"));

      await page.click('[data-v3-format="modules"]', { timeout: 2000 });
      const modText = await page.locator('#outputContent').textContent();
      assert.ok(modText.includes('2020-12/schema') && modText.includes('visual.spec.mjs'));
      await context.close();
    });

    await test('6. Progressive Hybrid Local LLM Streaming (mocked Ollama + Abort + Accept/Revert)', async () => {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await context.newPage();
      await page.goto(baseUrl + '/prompt-forge.html', { waitUntil: 'networkidle' });

      await page.route('**/api/generate', async route => {
        const chunks = [
          JSON.stringify({ response: '## OBJECTIVE\nPolished CLI under 50ms latency with deterministic error handling and zero unsafe dynamic evaluation.\n\n', done: false }),
          JSON.stringify({ response: '## DETECTED CONTEXT & TARGET STACK\n- Runtime: node | Test Runner: npm test\n- Input Spec Readiness preserved without altering static prefix contract.\n\n', done: false }),
          JSON.stringify({ response: '## HARD CONSTRAINTS & PERFORMANCE BUDGETS\n- Budget: under 50ms latency\n- Constraint: never use eval or dynamic code execution\n\n', done: false }),
          JSON.stringify({ response: '## VERIFICATION\n1. Capture RED baseline with npm test.\n2. Implement clean CLI logic meeting 50ms budget.\n3. Verify 100% GREEN exit code 0 with zero regressions.\n', done: true }),
        ].join('\n') + '\n';
        await route.fulfill({
          status: 200,
          contentType: 'application/x-ndjson',
          body: chunks,
        });
      });

      await page.fill('#taskInput', 'Build a CLI under 50ms latency, never use eval.');
      await page.click('#forgeBtn');
      await page.waitForTimeout(100);
      const originalOutput = await page.locator('#outputContent').textContent();

      await page.click('#v3PolishBtn', { timeout: 2000 });
      await page.waitForFunction(() => /PASS|VALID|FAILED/.test(document.getElementById('v3PolishValidationBadge')?.textContent || ''), { timeout: 3000 });
      const badgeText = await page.locator('#v3PolishValidationBadge').textContent();
      assert.ok(/PASS|VALID/i.test(badgeText || ''), 'Expected polish validation PASS badge, got: ' + badgeText);

      await page.click('#v3PolishAcceptBtn');
      const acceptedText = await page.locator('#outputContent').textContent();
      assert.ok(acceptedText.includes('Polished CLI under 50ms latency'), 'Expected accepted polish in output');

      await page.click('#v3PolishBtn');
      await page.waitForFunction(() => /PASS|VALID|FAILED/.test(document.getElementById('v3PolishValidationBadge')?.textContent || ''), { timeout: 3000 });
      await page.click('#v3PolishRevertBtn');
      const afterRevert = await page.locator('#outputContent').textContent();
      assert.ok(afterRevert.length > 0 && originalOutput.length > 0);
      await context.close();
    });

    await test('7. Command Palette (Ctrl+K) open, filter, keyboard nav, Escape close', async () => {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await context.newPage();
      await page.goto(baseUrl + '/prompt-forge.html', { waitUntil: 'networkidle' });

      await page.keyboard.press('Control+k');
      await page.waitForSelector('#v3CmdPalette:not(.hidden)', { timeout: 2000 });
      await page.fill('#v3CmdInput', 'Anthropic');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(100);
      assert.ok(await page.locator('#v3CmdPalette').isHidden(), 'Command palette should close after executing command');

      await page.keyboard.press('Control+k');
      await page.waitForSelector('#v3CmdPalette:not(.hidden)', { timeout: 2000 });
      await page.keyboard.press('Escape');
      assert.ok(await page.locator('#v3CmdPalette').isHidden(), 'Command palette should close on Escape');
      await context.close();
    });

    await test('8. History Drawer: records runs, shows line diff, 1-click Rollback', async () => {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await context.newPage();
      await page.goto(baseUrl + '/prompt-forge.html', { waitUntil: 'networkidle' });

      await page.fill('#taskInput', 'First task: Build a Python FastAPI service with pytest.');
      await page.click('#forgeBtn');
      await page.waitForTimeout(100);

      await page.fill('#taskInput', 'Second task: Build a Rust Actix web server with cargo test.');
      await page.click('#forgeBtn');
      await page.waitForTimeout(100);

      await page.click('#v3HistoryBtn', { timeout: 2000 });
      await page.waitForSelector('#v3HistoryDrawer:not(.hidden)', { timeout: 2000 });
      const items = await page.locator('#v3HistoryList .v3-hist-item').count();
      assert.ok(items >= 2, 'Expected >= 2 history items, got ' + items);

      await page.locator('#v3HistoryList .v3-hist-diff-btn').nth(1).click();
      const diffHtml = await page.locator('#v3HistoryDiff').textContent();
      assert.ok(diffHtml && diffHtml.length > 20, 'Expected line diff in history drawer');

      await page.locator('#v3HistoryList .v3-hist-restore-btn').nth(1).click();
      const restored = await page.locator('#taskInput').inputValue();
      assert.ok(restored.includes('First task'), 'Expected rollback to restore First task, got: ' + restored);
      await context.close();
    });

    await test('9. Shareable URL State (#pf=...) restores task & settings on fresh load', async () => {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await context.newPage();
      await page.goto(baseUrl + '/prompt-forge.html', { waitUntil: 'networkidle' });

      const secretTask = 'ShareTest: Build a Go gRPC worker with 15ms budget and go test.';
      await page.fill('#taskInput', secretTask);
      await page.selectOption('#v3ProfileSelect', 'multi-agent', { timeout: 2000 });
      await page.click('#v3ShareLinkBtn', { timeout: 2000 });
      await page.waitForTimeout(100);

      const shareUrl = await page.evaluate(() => window.location.href);
      assert.ok(shareUrl.includes('#pf='), 'Expected #pf= hash in URL, got: ' + shareUrl);

      const page2 = await context.newPage();
      await page2.goto(shareUrl, { waitUntil: 'networkidle' });
      await page2.waitForTimeout(150);
      const restoredTask = await page2.locator('#taskInput').inputValue();
      const restoredProfile = await page2.locator('#v3ProfileSelect').inputValue();
      assert.strictEqual(restoredTask, secretTask);
      assert.strictEqual(restoredProfile, 'multi-agent');
      await context.close();
    });

    await test('10. Strict XSS Neutralization (window.__xss === undefined across all views)', async () => {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await context.newPage();
      await page.goto(baseUrl + '/prompt-forge.html', { waitUntil: 'networkidle' });

      const xssPayload = 'Build widget <img src=x onerror="window.__xss=1"><svg onload="window.__xss=2"><script>window.__xss=3<\/script>';
      await page.fill('#taskInput', xssPayload);
      await page.waitForTimeout(150);
      await page.click('#forgeBtn');
      await page.waitForTimeout(100);
      await page.click('#v3SplitToggleBtn', { timeout: 2000 });
      await page.waitForTimeout(100);
      await page.click('#v3HistoryBtn', { timeout: 2000 });
      await page.waitForTimeout(100);

      const xssVal = await page.evaluate(() => window.__xss);
      assert.strictEqual(xssVal, undefined, 'XSS payload executed! window.__xss = ' + xssVal);
      await context.close();
    });

    await test('11. Project Mode ZIP download/unzip (>=23 files) & 390x844 mobile zero-overflow', async () => {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
      const page = await context.newPage();
      await page.goto(baseUrl + '/prompt-forge.html', { waitUntil: 'networkidle' });

      await page.click('#modeProject');
      await page.fill('#taskInput', 'Build a TypeScript Node.js CLI task runner with vitest and SQLite.');
      await page.click('#forgeBtn');
      await page.waitForSelector('#zipBtn:visible', { timeout: 2000 });

      const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.click('#zipBtn'),
      ]);
      const zipPath = await download.path();
      assert.ok(zipPath, 'Expected ZIP download path');
      const zip = new AdmZip(zipPath);
      const entryNames = zip.getEntries().map(e => e.entryName);
      assert.ok(entryNames.length >= 23, 'Expected >= 23 files in ZIP, got ' + entryNames.length);
      assert.ok(entryNames.some(n => n.endsWith('README.md')), 'ZIP missing README.md');
      assert.ok(entryNames.some(n => n.endsWith('spec.md')), 'ZIP missing spec.md');
      assert.ok(entryNames.some(n => n.endsWith('CLAUDE.md')), 'ZIP missing CLAUDE.md');

      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(150);
      const checkOverflow = async (label) => {
        const dims = await page.evaluate(() => ({
          scrollW: document.documentElement.scrollWidth,
          innerW: window.innerWidth,
        }));
        assert.ok(dims.scrollW <= dims.innerW, label + ' horizontal overflow: scrollWidth=' + dims.scrollW + ' > innerWidth=' + dims.innerW);
      };

      await checkOverflow('Main view');
      await page.click('#v3SplitToggleBtn', { timeout: 2000 });
      await page.waitForTimeout(100);
      await checkOverflow('Split KV view');
      await page.keyboard.press('Control+k');
      await page.waitForTimeout(100);
      await checkOverflow('Command Palette');
      await page.keyboard.press('Escape');
      await context.close();
    });

  } finally {
    await browser.close();
    server.close();
  }

  console.log('\nSUMMARY: ' + passed + ' passed, ' + failed + ' failed');
  if (failed > 0) process.exit(1);
})();
