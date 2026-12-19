// Pure Node unit tests for PromptForgeEngine (Dec 18, 2026)
const assert = require('node:assert/strict');
const E = require('./prompt-forge-engine.js');

let passed = 0;
function run(name, fn) {
  fn();
  passed++;
  console.log('  ✓ ' + name);
}

console.log('── PromptForgeEngine Unit Tests ──');

run('detects Python/FastAPI/PostgreSQL/Redis/HIPAA stack & pytest runner', () => {
  const a = E.analyzeTask('Build a FastAPI HIPAA service with PostgreSQL and Redis under 120ms p95 and never log PHI.');
  assert.equal(a.stack.primaryLang, 'python');
  assert.equal(a.stack.runner.cmd, 'pytest -v --tb=short');
  assert.ok(a.budgets.some(b => /120ms/i.test(b)));
  assert.ok(a.negatives.some(n => /never log PHI/i.test(n)));
  assert.equal(a.hasSecurity, true);
});

run('detects Rust/Tokio/ML-KEM-768/ESP32 stack & cargo test runner', () => {
  const a = E.analyzeTask('Implement a Rust Tokio zero-trust mTLS router using ML-KEM-768 for ESP32 under 16MB RAM without OpenSSL.');
  assert.equal(a.stack.primaryLang, 'rust');
  assert.equal(a.stack.runner.cmd, 'cargo test -- --nocapture');
  assert.ok(a.negatives.some(n => /without OpenSSL/i.test(n)));
  assert.equal(a.hasOffline, true);
});

run('detects TypeScript/React/WebGPU stack & vitest runner', () => {
  const a = E.analyzeTask('Build a TypeScript React WebGPU dashboard with Transformers.js and zero cloud calls.');
  assert.equal(a.stack.primaryLang, 'typescript');
  assert.equal(a.stack.runner.cmd, 'npx vitest run');
  assert.equal(a.hasOffline, true);
});

run('compile single prompt runs in < 50ms and scores 100/100 A+ with all guardrails', () => {
  const res = E.compile('Build a Go gRPC billing worker with PostgreSQL advisory locks under 50ms.', {
    mode: 'single', targetAgent: 'codex', template: 'performance',
  });
  assert.ok(res.ms < 50, 'expected <50ms, got ' + res.ms);
  assert.equal(res.quality.score, 100);
  assert.equal(res.quality.grade, 'A+');
  assert.match(res.output, /go test -v -race/);
  assert.match(res.output, /Codex/);
});

run('toggling guardrails off reduces score and removes sections accurately', () => {
  const res = E.compile('Build a Python CLI tool.', {
    mode: 'single',
    guardrails: { antiHallucination: false, cachePrefix: false, progTools: false, strictTdd: false, decisionGates: false, antiEcho: false },
  });
  assert.ok(!/UNVERIFIED — INSPECT FIRST/.test(res.output));
  assert.ok(!/CACHE-FRIENDLY PREFIX/.test(res.output));
  assert.ok(!/DECISION-GATE/.test(res.output));
  assert.ok(res.quality.score < 60, 'expected lower score when guardrails disabled, got ' + res.quality.score);
});

run('project package generates JS/Node package for TypeScript/JS task and Python package for Python task', () => {
  const jsPkg = E.compile('Build a Node.js webhook service with HMAC verification.', { mode: 'project' }).output;
  assert.ok(jsPkg.includes('=== FILE: package.json ==='));
  assert.ok(jsPkg.includes('=== FILE: src/after/main.js ==='));
  assert.ok(jsPkg.includes('=== FILE: tests/test_main.js ==='));

  const pyPkg = E.compile('Build a Python FastAPI triage API.', { mode: 'project' }).output;
  assert.ok(pyPkg.includes('=== FILE: requirements.txt ==='));
  assert.ok(pyPkg.includes('=== FILE: src/after/main.py ==='));
  assert.ok(pyPkg.includes('=== FILE: tests/test_main.py ==='));
});

run('refinement injects new constraints into compiled output', () => {
  const res = E.compile('Build an Express API.', { mode: 'single', refinement: 'Enforce SOC2 audit logs and cap memory at 128MB.' });
  assert.match(res.output, /SOC2/);
  assert.match(res.output, /128MB/);
});


run('analyzeCachePrefix returns realistic token counts and cache hit ratio', () => {
  const res = E.compile('Build a FastAPI HIPAA service with PostgreSQL and Redis under 120ms p95.', { mode: 'single' });
  const c = E.analyzeCachePrefix(res.output);
  assert.ok(c.totalTokens > 300, 'expected >300 tokens');
  assert.ok(c.cacheHitRatio >= 50 && c.cacheHitRatio <= 96, 'expected 50-96% cache ratio, got ' + c.cacheHitRatio);
});

run('compareProfiles computes score/token deltas and distinct lines between claude-code and local-llm', () => {
  const cmp = E.compareProfiles('Build a Go gRPC service with PostgreSQL.', 'claude-code', 'local-llm', { mode: 'single' });
  assert.equal(cmp.a.profile, 'claude-code');
  assert.equal(cmp.b.profile, 'local-llm');
  assert.ok(cmp.delta.uniqueToA.length >= 2 && cmp.delta.uniqueToB.length >= 2);
});

run('lintMcpManifest flags destructive tools, missing descriptions, and generates tailored tool fragment', () => {
  const rep = E.lintMcpManifest(E.SAMPLE_MCP_MANIFEST);
  assert.equal(rep.valid, true);
  assert.equal(rep.toolCount, 6);
  assert.ok(rep.destructiveTools.includes('delete_production_db'));
  assert.ok(rep.destructiveTools.includes('deploy_production_release'));
  assert.ok(rep.issues.some(i => i.tool === 'bulk_query_analytics'));
  assert.match(rep.promptFragment, /delete_production_db/);
  assert.match(rep.promptFragment, /MCP TOOL-CHAINING/);
});

console.log('Unit tests complete: ' + passed + ' passed, 0 failed');

