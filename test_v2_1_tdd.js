// Strict Red-to-Green Playwright GUI & Engine TDD Suite for PromptForge v2.1 (Production Final)
// Covers: A/B Profile Comparator, MCP Tool-Schema Linter & Injector, Live Token & KV-Cache Prefix Analyzer,
// Persistent Prompt Library + Shareable URL Hash State, Cmd/Ctrl+K Command Palette, and Cross-Tab Zero-Error Regression.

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

(async () => {
  const { server, url } = await startStaticServer();
  const browser = await chromium.launch({ executablePath: CHROME_PATH });

  async function withFreshPage(title, fn, hash = '') {
    console.log('\n── ' + title + ' ──');
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    page.setDefaultTimeout(2500);
    const errors = [];
    page.on('pageerror', e => errors.push('pageerror: ' + e.message));
    page.on('console', m => {
      if (m.type() === 'error') errors.push('console.error: ' + m.text());
    });
    try {
      await page.goto(url + hash, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(300);
      await fn(page, errors);
    } catch (e) {
      assert('unexpected exception in ' + title, false, e.message);
    } finally {
      await ctx.close();
    }
  }

  // T10: Cross-Tab Zero-Error Regression (FORGE -> ASSEMBLY LINE -> AGENT FORGE -> FORGE)
  await withFreshPage('T10 Cross-Tab Zero-Error Regression', async (page, errors) => {
    await page.click('#tab-assembly');
    await page.waitForTimeout(250);
    assert('Assembly Line tab opens cleanly', await page.locator('#view-assembly:not(.hidden)').count() === 1);
    await page.click('#tab-agentforge');
    await page.waitForTimeout(250);
    assert('Agent Forge tab opens cleanly', await page.locator('#view-agentforge:not(.hidden)').count() === 1);
    await page.click('#tab-forge');
    await page.waitForTimeout(150);
    assert('Zero console/page errors across all 3 tabs', errors.length === 0, errors.join(' | '));
  });

  // T11: Live Token & KV-Cache Prefix Analyzer (#cachePill)
  await withFreshPage('T11 Live Token & KV-Cache Prefix Analyzer', async (page, errors) => {
    await page.fill('#taskInput', 'Build a Python FastAPI service with PostgreSQL and Redis under 100ms p95.');
    await page.click('#forgeBtn');
    await page.waitForFunction(() => (document.getElementById('outputContent')?.dataset?.raw || '').length > 500);
    assert('PromptForgeEngine.analyzeCachePrefix exists', await page.evaluate(() => typeof window.PromptForgeEngine?.analyzeCachePrefix === 'function'));
    const pillText = await page.evaluate(() => {
      const el = document.getElementById('cachePill');
      if (!el || getComputedStyle(el).display === 'none') return '';
      return el.textContent || '';
    });
    assert('#cachePill visible with CACHE % and token estimate', /CACHE\s+\d+%/i.test(pillText) && /tok/i.test(pillText), 'got: ' + pillText);
    assert('zero errors during cache prefix analysis', errors.length === 0, errors.join(' | '));
  });

  // T12: Side-by-Side A/B Profile & Guardrail Comparator
  await withFreshPage('T12 Side-by-Side A/B Profile Comparator', async (page, errors) => {
    await page.fill('#taskInput', 'Build a Go gRPC billing worker with PostgreSQL advisory locks and idempotent retries.');
    await page.click('#forgeBtn');
    await page.waitForFunction(() => (document.getElementById('outputContent')?.dataset?.raw || '').length > 500);
    await page.click('#compareBtn');
    await page.waitForSelector('#compareModal.visible');
    await page.selectOption('#cmpProfileA', 'claude-code');
    await page.selectOption('#cmpProfileB', 'local-llm');
    await page.click('#runCompareBtn');
    await page.waitForTimeout(150);
    const cmpText = await page.locator('#compareBody').textContent();
    assert('Comparator renders side-by-side profiles (Claude Code vs Compact Local LLM)',
      /Claude Code/i.test(cmpText || '') && /Local LLM/i.test(cmpText || ''));
    assert('Comparator displays Score delta & Token delta & structural diff',
      /SCORE/i.test(cmpText || '') && /TOK/i.test(cmpText || '') && /DIFF|UNIQUE/i.test(cmpText || ''));
    await page.click('#cmpUseBBtn');
    await page.waitForTimeout(150);
    const appliedRaw = await page.evaluate(() => document.getElementById('outputContent').dataset.raw || '');
    assert('Clicking Use B applies Local LLM profile to main output', /Compact Local LLM/i.test(appliedRaw));
    assert('zero errors during A/B comparison', errors.length === 0, errors.join(' | '));
  });

  // T13: MCP Tool-Schema Importer & Context-Hygiene Linter
  await withFreshPage('T13 MCP Tool-Schema Importer & Context-Hygiene Linter', async (page, errors) => {
    await page.fill('#taskInput', 'Build an automated GitHub triage and deployment orchestrator agent in TypeScript.');
    await page.click('#mcpLinterBtn');
    await page.waitForSelector('#mcpModal.visible');
    await page.click('#mcpLoadSampleBtn');
    const sampleVal = await page.inputValue('#mcpInput');
    assert('Sample MCP manifest loads valid JSON with tools', sampleVal.includes('"tools"') && sampleVal.includes('delete_production_db'));
    await page.click('#mcpLintBtn');
    await page.waitForTimeout(150);
    const rep = await page.locator('#mcpReport').textContent();
    assert('Linter flags destructive tools & missing description & token cost',
      /delete_production_db/i.test(rep || '') && /destructive|HITL/i.test(rep || '') && /tok/i.test(rep || ''));
    await page.click('#mcpInjectBtn');
    await page.waitForTimeout(200);
    const raw = await page.evaluate(() => document.getElementById('outputContent').dataset.raw || '');
    assert('Injecting MCP schema embeds exact tool names & HITL gate into forged prompt',
      /delete_production_db/.test(raw) && /MCP TOOL-CHAINING|CONTEXT HYGIENE/i.test(raw));
    assert('zero errors during MCP lint & inject', errors.length === 0, errors.join(' | '));
  });

  // T14: Persistent Prompt Library + Shareable URL Hash State
  await withFreshPage('T14 Persistent Prompt Library & Shareable URL State', async (page, errors) => {
    const task = 'Implement a Rust ML-KEM-768 zero-trust edge proxy for ESP32 under 12MB RAM.';
    await page.fill('#taskInput', task);
    await page.selectOption('#targetAgentSel', 'codex');
    await page.uncheck('#gr-antiEcho');
    await page.click('#forgeBtn');
    await page.waitForFunction(() => (document.getElementById('outputContent')?.dataset?.raw || '').length > 500);

    // Save to Library
    await page.click('#savePromptBtn');
    await page.waitForSelector('#libraryModal.visible');
    const libCount = await page.locator('#libraryBody .lib-item').count();
    assert('Saved prompt appears in Persistent Library (>= 1)', libCount >= 1);
    await page.keyboard.press('Escape');

    // Generate Share Link & verify URL hash round-trip in a brand new page
    await page.click('#shareLinkBtn');
    await page.waitForTimeout(150);
    const shareHash = await page.evaluate(() => window.location.hash);
    assert('Share Link encodes #pf= state into URL hash', shareHash.startsWith('#pf=') && shareHash.length > 20, 'hash=' + shareHash.slice(0, 40));

    // Open fresh page with that exact hash and verify full state restoration
    const ctx2 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page2 = await ctx2.newPage();
    page2.setDefaultTimeout(2500);
    await page2.goto(url + shareHash, { waitUntil: 'domcontentloaded' });
    await page2.waitForTimeout(350);
    const restoredTask = await page2.inputValue('#taskInput');
    const restoredProfile = await page2.inputValue('#targetAgentSel');
    const restoredAntiEcho = await page2.locator('#gr-antiEcho').isChecked();
    const restoredOut = await page2.evaluate(() => document.getElementById('outputContent').dataset.raw || '');
    assert('Share URL restores exact task input', restoredTask === task);
    assert('Share URL restores targetAgent=codex & antiEcho=false', restoredProfile === 'codex' && restoredAntiEcho === false);
    assert('Share URL auto-forges prompt on load', /ML-KEM-768/.test(restoredOut) && !/ANTI-ECHO/i.test(restoredOut));
    await ctx2.close();
    assert('zero errors in Library & Share Link flow', errors.length === 0, errors.join(' | '));
  });

  // T15: Keyboard-First Command Palette (Ctrl/Cmd+K)
  await withFreshPage('T15 Keyboard-First Command Palette (Ctrl+K)', async (page, errors) => {
    await page.keyboard.press('Control+k');
    await page.waitForSelector('#cmdModal.visible');
    await page.fill('#cmdSearch', 'MCP');
    await page.waitForTimeout(100);
    const visibleItems = await page.locator('#cmdList .cmd-item').count();
    assert('Command Palette filters actions on query "MCP" (>= 1)', visibleItems >= 1);
    await page.keyboard.press('Enter');
    await page.waitForSelector('#mcpModal.visible');
    assert('Pressing Enter executes selected command (opens MCP Linter)', await page.locator('#mcpModal.visible').count() === 1);
    await page.keyboard.press('Escape');
    assert('zero errors in Command Palette flow', errors.length === 0, errors.join(' | '));
  });

  await browser.close();
  server.close();

  console.log('\n════════════════════════════════════════');
  console.log('PromptForge v2.1 TDD Results: ' + passed + ' passed, ' + failed + ' failed');
  if (failures.length) {
    console.log('Failures:');
    for (const f of failures) console.log('  - ' + f.name + (f.detail ? ': ' + f.detail : ''));
  }
  console.log('════════════════════════════════════════');
  process.exit(failed > 0 ? 1 : 0);
})();
