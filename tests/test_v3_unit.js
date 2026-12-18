#!/usr/bin/env node
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const os = require('os');

const ROOT = path.resolve(__dirname, '..');
let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    passed++;
    console.log('  PASS:', name);
  } catch (err) {
    failed++;
    console.log('  FAIL:', name, '->', err && err.message ? err.message : err);
  }
}

console.log('=== PromptForge v3.0 Tier-1 Unit & Adversarial Tests ===');

test('1. Honest Input Spec Linter & Anti-Cheat (vague < 35, full >= 85, [FILL:] = 0 pts)', () => {
  const analyzer = require(path.join(ROOT, 'engine/pf-analyzer.js'));
  const linter = require(path.join(ROOT, 'engine/pf-linter.js'));

  const vagueInput = 'make an app';
  const vagueRes = linter.lintSpec(vagueInput, analyzer.analyzeTask(vagueInput));
  assert.strictEqual(typeof vagueRes.score, 'number');
  assert.ok(vagueRes.score < 35, 'Expected vague 3-word input to score < 35, got ' + vagueRes.score);
  assert.ok(Array.isArray(vagueRes.issues) && vagueRes.issues.length >= 4, 'Expected >= 4 lint issues for vague input');

  const patch = vagueRes.patches && vagueRes.patches.find(p => p.snippet && p.snippet.includes('[FILL:'));
  assert.ok(patch, 'Expected at least one auto-patch with [FILL: ...] slot');
  const patchedText = linter.applyPatch(vagueInput, patch);
  const patchedRes = linter.lintSpec(patchedText, analyzer.analyzeTask(patchedText));
  assert.ok(patchedRes.score <= vagueRes.score, 'Unresolved [FILL: ...] must award 0 pts (got ' + patchedRes.score + ' vs ' + vagueRes.score + ')');

  const richInput = [
    'Build a TypeScript Node.js REST API service using Express and PostgreSQL.',
    'Deliverables: src/server.ts, src/routes/orders.ts, tests/orders.test.ts (vitest).',
    'Performance budget: p95 latency under 50ms, memory under 256MB, bundle under 5MB.',
    'Error handling: return HTTP 400 on invalid JSON payload, HTTP 429 on rate limit, retry DB timeout up to 3 times with exponential backoff.',
    'Acceptance criteria: vitest exits 0 with >= 90% branch coverage; curl /health returns 200 {"ok":true}.',
    'Non-goals: do not build a frontend UI, never store plaintext passwords, without external SaaS billing APIs.'
  ].join('\n');
  const richRes = linter.lintSpec(richInput, analyzer.analyzeTask(richInput));
  assert.ok(richRes.score >= 85, 'Expected fully specified input to score >= 85, got ' + richRes.score);
});

test('2. True Two-Stage KV-Cache Prefix Stability (byte-identical staticPrefix & 8-hex hash)', () => {
  const compiler = require(path.join(ROOT, 'engine/pf-compiler.js'));
  const opts = {
    profile: 'claude-code',
    template: 'auto',
    mode: 'single',
    guardrails: {
      antiHallucination: true,
      cachePrefix: true,
      toolHygiene: true,
      strictTdd: true,
      decisionGates: true,
      antiEcho: false,
      uiVerify: false,
    },
  };
  const taskA = 'Build a Rust CLI CSV parser with cargo test running under 20ms latency.';
  const taskB = 'Build a Next.js SaaS billing dashboard with Stripe webhooks and vitest.';
  const resA = compiler.compilePrompt(taskA, opts);
  const resB = compiler.compilePrompt(taskB, opts);

  assert.strictEqual(resA.staticPrefix, resB.staticPrefix, 'staticPrefix MUST be byte-identical across unrelated tasks');
  assert.strictEqual(resA.prefixHash, resB.prefixHash, 'prefixHash MUST be identical for identical staticPrefix');
  assert.match(resA.prefixHash, /^[0-9a-f]{8}$/, 'prefixHash must be 8 lowercase hex chars');

  for (const forbidden of ['Rust', 'CSV', 'Stripe', 'Next.js', '20ms']) {
    assert.ok(!resA.staticPrefix.includes(forbidden), 'staticPrefix leaked task token: ' + forbidden);
    assert.ok(!resB.staticPrefix.includes(forbidden), 'staticPrefix leaked task token: ' + forbidden);
  }
  assert.ok(resA.tokens.staticTokens > 0 && resA.tokens.dynamicTokens > 0);
  assert.strictEqual(resA.cacheEligibility.anthropicEligible, resA.tokens.staticTokens >= 1024);
  assert.strictEqual(resA.cacheEligibility.openaiEligible, resA.tokens.staticTokens >= 1024);
  assert.strictEqual(resA.cacheEligibility.localEligible, true);
});

test('3. Token Budget Enforcement for local-llm profile (compact <= 1500 tok)', () => {
  const compiler = require(path.join(ROOT, 'engine/pf-compiler.js'));
  const task = 'Build a Python FastAPI microservice for invoice PDF extraction with pytest, handling corrupt PDFs with HTTP 422, under 120ms latency, without external paid APIs.';
  const fullRes = compiler.compilePrompt(task, { profile: 'claude-code', mode: 'single' });
  const compactRes = compiler.compilePrompt(task, { profile: 'local-llm', mode: 'single', budget: 1500 });

  assert.ok(compactRes.tokens.totalTokens <= 1500, 'Expected local-llm compact totalTokens <= 1500, got ' + compactRes.tokens.totalTokens);
  assert.ok(compactRes.tokens.totalTokens < fullRes.tokens.totalTokens, 'local-llm compact must be smaller than claude-code');
});

test('4. Complete Project Package Mode (>=23 files, 0 TODO stubs, Single <5ms & Project <25ms P95)', () => {
  const compiler = require(path.join(ROOT, 'engine/pf-compiler.js'));
  const task = 'Build a TypeScript Node.js CLI task scheduler with vitest, SQLite persistence, retry on failure, under 50ms startup, never mutating user files outside workspace.';

  const singleTimes = [];
  for (let i = 0; i < 20; i++) {
    const t0 = performance.now();
    compiler.compilePrompt(task, { profile: 'claude-code', mode: 'single' });
    singleTimes.push(performance.now() - t0);
  }
  singleTimes.sort((a, b) => a - b);
  const singleP95 = singleTimes[Math.floor(singleTimes.length * 0.95)];
  console.log('    [metric] Node Single Prompt P95:', singleP95.toFixed(2) + 'ms');
  assert.ok(singleP95 < 5, 'Single prompt P95 compile must be < 5ms, got ' + singleP95.toFixed(2) + 'ms');

  const projectTimes = [];
  let projRes;
  for (let i = 0; i < 15; i++) {
    const t0 = performance.now();
    projRes = compiler.compilePrompt(task, { profile: 'claude-code', mode: 'project' });
    projectTimes.push(performance.now() - t0);
  }
  projectTimes.sort((a, b) => a - b);
  const projectP95 = projectTimes[Math.floor(projectTimes.length * 0.95)];
  console.log('    [metric] Node Project Package P95:', projectP95.toFixed(2) + 'ms');
  assert.ok(projectP95 < 25, 'Project package P95 compile must be < 25ms, got ' + projectP95.toFixed(2) + 'ms');

  assert.ok(Array.isArray(projRes.files) && projRes.files.length >= 23, 'Expected >= 23 files, got ' + (projRes.files && projRes.files.length));
  const paths = new Set(projRes.files.map(f => f.path));
  for (const reqFile of ['README.md', 'prd.md', 'spec.md', 'CLAUDE.md', 'AGENTS.md', 'DONE.md', 'tdd.md', 'agent.md', 'drift.md', 'capabilities.md', 'architectural.md', 'prompt-sequence.md', 'Makefile', '.gitignore']) {
    assert.ok(paths.has(reqFile), 'Missing required project file: ' + reqFile);
  }
  for (const f of projRes.files) {
    assert.ok(!/\bTODO\b/.test(f.content), 'Found forbidden TODO stub in ' + f.path);
  }
});

test('5. Gated Executable Modules (Decision-Gate JSON Schema, Blind-Verifier, Runnable Playwright UI Pack)', () => {
  const analyzer = require(path.join(ROOT, 'engine/pf-analyzer.js'));
  const modules = require(path.join(ROOT, 'engine/pf-modules.js'));

  const riskyTask = 'Migrate PostgreSQL auth IAM table and process Stripe payments with HIPAA PHI audit logs and destructive purge endpoint.';
  const riskyAnalysis = analyzer.analyzeTask(riskyTask);
  const dg = modules.buildDecisionGateSpec(riskyAnalysis);
  assert.strictEqual(dg.jsonSchema.$schema, 'https://json-schema.org/draft/2020-12/schema');
  assert.ok(dg.jsonSchema.properties.options && dg.jsonSchema.properties.evidence_fields);
  assert.ok(dg.jsonSchema.properties.confidence_threshold && dg.jsonSchema.properties.escalate_if);
  assert.ok(dg.jsonSchema.properties.hitl_approval_gates);
  assert.ok(dg.detectedRisks.length >= 3, 'Expected >= 3 detected risk surfaces, got ' + dg.detectedRisks.join(','));
  assert.ok(typeof dg.yaml === 'string' && dg.yaml.includes('hitl_approval_gates'));

  const localMods = modules.buildExecutableModules(riskyAnalysis, { profile: 'local-llm', guardrails: {} });
  assert.strictEqual(localMods.antiEcho, null, 'Anti-Echo should be omitted by default on local-llm');

  const multiMods = modules.buildExecutableModules(riskyAnalysis, { profile: 'multi-agent', guardrails: {} });
  assert.ok(multiMods.antiEcho, 'Anti-Echo must be enabled on multi-agent profile');
  assert.ok(multiMods.antiEcho.contracts.architect && multiMods.antiEcho.contracts.implementer && multiMods.antiEcho.contracts.blind_verifier);
  const bv = multiMods.antiEcho.contracts.blind_verifier;
  assert.ok(bv.forbidden_inputs.some(x => /rationale|chain_of_thought/i.test(x)), 'Blind verifier must forbid implementer rationale/CoT');
  for (const field of ['spec_hash', 'git_diff', 'test_stdout', 'exit_code']) {
    assert.ok(bv.allowed_inputs.includes(field), 'Blind verifier missing allowed input: ' + field);
  }
  assert.ok(bv.output_schema.properties.missing_facts, 'Blind verifier must include missing_facts[]');

  const cliAnalysis = analyzer.analyzeTask('Build a Go CLI log aggregator that reads stdin and writes JSONL.');
  const cliMods = modules.buildExecutableModules(cliAnalysis, { profile: 'claude-code', guardrails: {} });
  assert.strictEqual(cliMods.visualPack, null, 'Visual pack must NOT activate on pure CLI backend task');

  const uiAnalysis = analyzer.analyzeTask('Build a React responsive dashboard web UI with dark theme and mobile navigation.');
  const uiMods = modules.buildExecutableModules(uiAnalysis, { profile: 'claude-code', guardrails: {} });
  assert.ok(uiMods.visualPack && uiMods.visualPack.filename === 'tests/visual.spec.mjs');
  assert.ok(uiMods.visualPack.code.includes('390') && uiMods.visualPack.code.includes('1280'));
  assert.ok(uiMods.visualPack.code.includes('toHaveScreenshot'));
  assert.ok(uiMods.visualPack.code.includes('VLM_ENDPOINT') && uiMods.visualPack.code.includes('VLM_MODEL'));

  const tmpFile = path.join(os.tmpdir(), 'pf-visual-check-' + Date.now() + '.mjs');
  fs.writeFileSync(tmpFile, uiMods.visualPack.code, 'utf8');
  try {
    execFileSync('node', ['--check', tmpFile], { stdio: 'pipe' });
  } finally {
    fs.unlinkSync(tmpFile);
  }
});

test('6. Multi-Format Exporters & Shell-Injection-Safe CLI (bash -n on adversarial input)', () => {
  const compiler = require(path.join(ROOT, 'engine/pf-compiler.js'));
  const exporters = require(path.join(ROOT, 'engine/pf-exporters.js'));

  const adversarialTask = "Build a parser handling $(rm -rf /), `id`, 'single', \"double\", and literal PROMPTFORGE_EOF inside input.";
  const compiled = compiler.compilePrompt(adversarialTask, { profile: 'claude-code', mode: 'single' });

  const xml = exporters.toClaudeXml(compiled);
  assert.ok(xml.includes('<system_prefix>') && xml.includes('<task>'));

  const anthropic = JSON.parse(exporters.toAnthropicJson(compiled));
  assert.strictEqual(anthropic.system[0].cache_control.type, 'ephemeral');
  assert.strictEqual(anthropic.system[0].text, compiled.staticPrefix);
  assert.strictEqual(anthropic.messages[0].content, compiled.dynamicSuffix);

  const openai = JSON.parse(exporters.toOpenAiJson(compiled));
  assert.strictEqual(openai.messages[0].role, 'system');
  assert.strictEqual(openai.messages[0].content, compiled.staticPrefix);
  assert.strictEqual(openai.messages[1].content, compiled.dynamicSuffix);

  const repoRules = exporters.toRepoRules(compiled);
  assert.ok(repoRules.includes('CLAUDE.md') || repoRules.includes('AGENTS.md'));

  const cli = exporters.toCliCommand(compiled);
  assert.ok(cli.includes("claude -p \"$(cat <<'"), 'CLI must use single-quoted heredoc');
  assert.ok(cli.includes('codex'), 'CLI must include codex equivalent');
  execFileSync('bash', ['-n'], { input: cli, stdio: ['pipe', 'pipe', 'pipe'] });
});

test('7. Shareable URL State (#pf=...) round-trip & malformed input safety', () => {
  const exporters = require(path.join(ROOT, 'engine/pf-exporters.js'));
  const state = {
    task: 'Build a WebGPU shader compiler ⚡ with unicode 🚀 & quotes "test"',
    profile: 'multi-agent',
    guardrails: { antiHallucination: true, strictTdd: true, antiEcho: true },
    template: 'auto',
    mode: 'single',
    budget: 3000,
  };
  const hash = exporters.encodeShareState(state);
  assert.ok(hash.startsWith('#pf='), 'Expected hash starting with #pf=');
  const decoded = exporters.decodeShareState(hash);
  assert.deepStrictEqual(decoded, state);
  assert.strictEqual(exporters.decodeShareState('#pf=!!!invalid_base64!!!'), null);
  assert.strictEqual(exporters.decodeShareState(''), null);
});

test('8. LCS Line Diff & validatePolish invariant checker', () => {
  const diff = require(path.join(ROOT, 'engine/pf-diff.js'));
  const analyzer = require(path.join(ROOT, 'engine/pf-analyzer.js'));

  const hunks = diff.diffLines('line1\nline2\nline3', 'line1\nline2-edited\nline3\nline4');
  assert.ok(hunks.some(h => h.type === 'del' && h.text === 'line2'));
  assert.ok(hunks.some(h => h.type === 'add' && h.text === 'line2-edited'));
  assert.ok(hunks.some(h => h.type === 'add' && h.text === 'line4'));

  const task = 'Build a CLI under 50ms latency, never use eval, without external network calls.';
  const analysis = analyzer.analyzeTask(task);
  const instant = '## OBJECTIVE\nBuild a CLI under 50ms latency.\n## CONSTRAINTS\n- never use eval\n- without external network calls\n## VERIFICATION\nRun tests.';
  const goodPolish = '## OBJECTIVE\nBuild a fast CLI staying under 50ms latency.\n## CONSTRAINTS\n- never use eval\n- without external network calls\n## VERIFICATION\nRun unit tests.';
  const badPolish = '## OBJECTIVE\nBuild a fast CLI.\n## VERIFICATION\nRun tests.';

  const goodCheck = diff.validatePolish(instant, goodPolish, analysis);
  assert.strictEqual(goodCheck.valid, true, 'Expected good polish to pass: ' + JSON.stringify(goodCheck));

  const badCheck = diff.validatePolish(instant, badPolish, analysis);
  assert.strictEqual(badCheck.valid, false, 'Expected polish dropping budgets/constraints to FAIL');
  assert.ok(badCheck.violations.length >= 2, 'Expected >= 2 invariant violations');
});

test('9. Adversarial Fuzz, index.html <500B stub, vercel.json COOP/COEP, facade exports', () => {
  const facade = require(path.join(ROOT, 'prompt-forge-engine.js'));
  assert.ok(facade.analyzeTask && facade.lintSpec && facade.compilePrompt && facade.exporters && facade.diffLines);

  const fuzzInputs = [
    '',
    '   ',
    '<img src=x onerror="window.__xss=1"><script>alert(1)</script>',
    'A'.repeat(50000),
    '$(rm -rf /); `whoami` && || ; \0 \r\n',
  ];
  for (const inp of fuzzInputs) {
    const out = facade.compilePrompt(inp, { profile: 'claude-code', mode: 'single' });
    assert.ok(typeof out.fullPrompt === 'string' && typeof out.prefixHash === 'string');
  }

  const indexPath = path.join(ROOT, 'index.html');
  assert.ok(fs.existsSync(indexPath), 'index.html must exist');
  const indexBytes = fs.statSync(indexPath).size;
  assert.ok(indexBytes < 500, 'index.html must be < 500 bytes stub, got ' + indexBytes);
  const indexContent = fs.readFileSync(indexPath, 'utf8');
  assert.ok(indexContent.includes('prompt-forge.html'), 'index.html must redirect to prompt-forge.html');

  const vercelPath = path.join(ROOT, 'vercel.json');
  assert.ok(fs.existsSync(vercelPath), 'vercel.json must exist');
  const vercelCfg = JSON.parse(fs.readFileSync(vercelPath, 'utf8'));
  const hasRewrite = (vercelCfg.rewrites || []).some(r => r.source === '/' && r.destination === '/prompt-forge.html');
  assert.ok(hasRewrite, 'vercel.json must rewrite / -> /prompt-forge.html');
  const allHeaders = (vercelCfg.headers || []).flatMap(h => h.headers || []);
  assert.ok(allHeaders.some(h => h.key === 'Cross-Origin-Opener-Policy' && h.value === 'same-origin'), 'Missing COOP header');
  assert.ok(allHeaders.some(h => h.key === 'Cross-Origin-Embedder-Policy' && h.value === 'credentialless'), 'Missing COEP credentialless header');
});

console.log('\nSUMMARY: ' + passed + ' passed, ' + failed + ' failed');
if (failed > 0) process.exit(1);