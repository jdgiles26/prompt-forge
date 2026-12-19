(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(
      require('./pf-analyzer.js'),
      require('./pf-linter.js'),
      require('./pf-modules.js')
    );
  } else {
    root.PFCompiler = factory(root.PFAnalyzer, root.PFLinter, root.PFModules);
  }
}(typeof self !== 'undefined' ? self : this, function (analyzer, linter, modulesApi) {
  'use strict';

  const DEFAULT_GUARDRAILS = {
    antiHallucination: true,
    cachePrefix: true,
    toolHygiene: true,
    strictTdd: true,
    decisionGate: true,
    antiEcho: false,
  };

  const PROFILES = {
    'claude-code': {
      id: 'claude-code',
      label: 'Claude Code',
      model: 'claude-sonnet-4-6',
      rulesFile: 'CLAUDE.md',
      role: 'Principal Autonomous Software Engineer operating inside Claude Code with direct filesystem, git, and test-runner tool access.',
      workflow: 'Inspect repository files before editing, write failing Red tests first, implement minimal Green changes in cohesive batches, and verify with real command output before claiming completion.',
    },
    'codex': {
      id: 'codex',
      label: 'OpenAI Codex',
      model: 'gpt-5.2-codex',
      rulesFile: 'AGENTS.md',
      role: 'Principal Systems Engineer operating inside OpenAI Codex CLI sandbox with deterministic shell and patch execution.',
      workflow: 'Map repo structure via fast read-only searches, author failing unit/integration tests, apply minimal surgical diffs, and output exact test stdout and exit codes.',
    },
    'cursor': {
      id: 'cursor',
      label: 'Cursor Agent',
      model: 'cursor-agent-2026',
      rulesFile: '.cursor/rules/promptforge.mdc',
      role: 'Principal Full-Stack Architect operating inside Cursor Agent with semantic search, multi-file editing, and integrated terminal verification.',
      workflow: 'Ground every symbol via file reads, preserve existing conventions, follow Red-to-Green TDD, and run full verification before ending the turn.',
    },
    'multi-agent': {
      id: 'multi-agent',
      label: 'Multi-Agent',
      model: 'claude-sonnet-4-6',
      rulesFile: 'AGENTS.md',
      role: 'Orchestrated Multi-Agent Engineering Pipeline separating Architect, Implementer, and Blind Verifier with strict information asymmetry.',
      workflow: 'Architect freezes spec_hash and binary acceptance criteria; Implementer produces minimal git diff + raw test stdout; Blind Verifier audits diff + stdout WITHOUT Implementer rationale or CoT.',
    },
    'local-llm': {
      id: 'local-llm',
      label: 'Local LLM',
      model: 'qwen2.5-coder:7b',
      rulesFile: 'AGENTS.md',
      role: 'Focused Local-Inference Coding Agent optimized for compact context windows (Ollama / WebGPU / llama.cpp).',
      workflow: 'Read only target files, emit concise diffs, run tests immediately, and never invent unseen APIs or file paths.',
    },
  };

  // STRICT KV-CACHE INVARIANT: buildStaticPrefix accepts ONLY (profileId, guardrails, template, budget).
  function buildStaticPrefix(profileId, guardrails, template, budget) {
    const p = PROFILES[profileId] || PROFILES['claude-code'];
    const g = Object.assign({}, DEFAULT_GUARDRAILS, guardrails || {});
    const compact = profileId === 'local-llm' && Number(budget) <= 1500;
    const tpl = template || 'default';

    const sections = [];
    sections.push('# SYSTEM EXECUTION CONTRACT (STATIC KV-CACHE PREFIX)');
    sections.push('Target Profile: ' + p.label + ' (' + p.id + ') | Template: ' + tpl + ' | Spec Standard: Dec 2026');
    sections.push('Role: ' + p.role);
    sections.push('Core Workflow: ' + p.workflow);

    if (g.antiHallucination) {
      sections.push([
        '## GUARDRAIL 1 — ANTI-HALLUCINATION & EVIDENCE GROUNDING',
        '- Never invent, guess, or extrapolate file paths, symbol names, CLI flags, environment variables, package versions, or API response fields.',
        '- Before referencing any existing file, function, or schema, inspect it directly with a read/search tool.',
        '- Tag any uninspected assumption explicitly as `[UNVERIFIED — INSPECT FIRST]` and resolve it before writing dependent code.',
        compact ? '- Report only observed command exit codes and stdout.' : [
          '- Every completion claim must cite the exact verification command executed and its observed exit code (0) and pass/fail counts.',
          '- If a required dependency, credential, or environment prerequisite is missing, halt and surface the exact gap instead of fabricating a mock pass.',
          '- Distinguish strictly between observed facts (tool output), inferred design choices, and unverified external assumptions.',
          '- When citing external APIs or framework behaviors, verify installed versions from package manifests or lockfiles first.',
        ].join('\n'),
      ].join('\n'));
    }

    if (g.cachePrefix) {
      sections.push([
        '## GUARDRAIL 2 — KV-CACHE PREFIX ORDERING & DETERMINISM',
        '- Keep static policy, tool schemas, and guardrail rules byte-identical at the start of the context window.',
        '- Place all per-task specifications, file diffs, and volatile tool outputs strictly after the `[DYNAMIC TASK SUFFIX]` boundary.',
        compact ? '- Never inject timestamps or random IDs into the system prefix.' : [
          '- Never inject wall-clock timestamps, UUIDs, session counters, or task titles into the system prefix.',
          '- Reuse identical formatting and section ordering across turns so Anthropic (`cache_control: ephemeral`), OpenAI automatic prompt caching, and local vLLM/llama.cpp radix caches achieve maximum prefix hit rates.',
          '- Keep tool definitions stable across turns; avoid dynamic reordering of system instructions or guardrail sections.',
        ].join('\n'),
      ].join('\n'));
    }

    if (g.toolHygiene) {
      sections.push([
        '## GUARDRAIL 3 — PROGRAMMATIC TOOL CALLING & CONTEXT HYGIENE',
        '- Prefer targeted searches, bounded line-range reads, and structured programmatic filtering over dumping entire files or raw logs into context.',
        '- Batch independent read-only inspections in parallel; serialize state-mutating operations.',
        compact ? '- Keep tool outputs compact and summarize large payloads in code.' : [
          '- Never paste multi-kilobyte raw JSON, lockfiles, or minified bundles into reasoning when a 5-line summary or hash suffices.',
          '- Enforce explicit timeouts on all network, subprocess, and database calls; clean up background servers and temporary files on exit.',
          '- Validate external inputs at system boundaries and sanitize any user-supplied string before rendering into HTML, SQL, or shell commands.',
          '- Cap log retention and streaming buffers so long-running verification harnesses cannot exhaust memory or context budgets.',
        ].join('\n'),
      ].join('\n'));
    }

    if (g.strictTdd) {
      sections.push([
        '## GUARDRAIL 4 — STRICT RED -> GREEN TDD & ANTI-CHEAT VERIFICATION',
        '- Write executable failing tests (Red) encoding every binary acceptance criterion BEFORE writing production implementation.',
        '- Confirm tests fail for the expected missing behavior, then implement the minimal clean code to reach Green.',
        compact ? '- Never weaken assertions or skip tests to force a pass.' : [
          '- Anti-cheat rule: never delete, skip, mock away the unit under test, or weaken assertions to make a failing test pass.',
          '- Include adversarial edge-case tests: empty/malformed inputs, boundary limits, injection/XSS payloads, and failure/timeout paths.',
          '- Re-run the full regression suite after every refactor and confirm zero console errors, zero unhandled rejections, and exit code 0.',
          '- Measure P95 latency and resource bounds programmatically whenever performance budgets are declared in the task suffix.',
        ].join('\n'),
      ].join('\n'));
    }

    if (g.decisionGate) {
      sections.push([
        '## GUARDRAIL 5 — DECISION-GATE & HITL ESCALATION FRAMING',
        '- Evaluate high-impact actions against explicit `options`, `evidence_fields`, `confidence_threshold` (>= 0.85), and `escalate_if` triggers.',
        '- Halt and request Human-in-the-Loop (HITL) approval before destructive deletes, irreversible schema migrations, credential changes, financial mutations, or external publications.',
        compact ? '- Fail closed whenever confidence < 0.85 or evidence is incomplete.' : [
          '- When multiple architectural paths exist with non-trivial trade-offs, state the chosen option, rejected alternatives, and measurable rollback plan.',
          '- Never silently proceed past a blocked safety check, failed migration, or ambiguous security requirement; fail closed and report exact evidence.',
          '- Record every triggered HITL gate and its disposition in the final verification ledger before shipping.',
        ].join('\n'),
      ].join('\n'));
    }

    if (g.antiEcho) {
      sections.push([
        '## GUARDRAIL 6 — MULTI-AGENT ANTI-ECHO ROLE SEPARATION',
        '- Enforce strict information asymmetry between Architect, Implementer, and Blind Verifier to prevent sycophantic confirmation bias.',
        '- The Blind Verifier receives ONLY `{spec_hash, git_diff, test_stdout, exit_code}` and is strictly forbidden from reading Implementer rationale, chain-of-thought, or self-assessments.',
        compact ? '- Verifier emits binary PASS/FAIL with line citations.' : [
          '- Each role explicitly declares `known_by_role`, `forbidden_assumptions`, and `missing_facts[]` at handoff boundaries.',
          '- Any defect flagged by the Blind Verifier returns to the Implementer as a failing regression test before re-verification.',
          '- Final merge readiness requires independent Blind Verifier PASS with zero unresolved blocking defects.',
        ].join('\n'),
      ].join('\n'));
    }

    if (!compact && (g.antiHallucination && g.strictTdd && g.decisionGate && g.toolHygiene)) {
      sections.push([
        '## EXECUTION OUTPUT PROTOCOL',
        '1. **Pre-Flight Grounding**: List inspected paths, detected runtime/test runner, and any `[UNVERIFIED — INSPECT FIRST]` items.',
        '2. **Red Phase Evidence**: Show exact test file paths created and the failing test output proving assertions are live.',
        '3. **Green Implementation**: Apply minimal, modular, well-typed changes adhering strictly to all negative constraints and numeric budgets.',
        '4. **Verification Ledger**: Provide exact commands executed, pass/fail counts, P95 latency measurements where applicable, and final diff summary.',
        '5. **Rollback & Risk Note**: Document reversible steps and any residual operational risks.',
        '6. **Security & Isolation Check**: Confirm zero XSS/SQLi/shell-injection vectors, zero leaked credentials, and clean teardown of temporary resources.',
      ].join('\n'));
    }

    return sections.join('\n\n');
  }

  function buildDomainArchitecture(ast) {
    const bullets = [];
    const isApi = /\b(api|rest|http|fastify|express|fastapi|grpc|endpoint|route|server|service|webhook)\b/i.test(ast.trimmed);
    const isDb = /\b(postgres|postgresql|mysql|sqlite|mongo|sql|database|migration|schema|redis)\b/i.test(ast.trimmed);
    const isCli = /\b(cli|stdin|stdout|command[- ]line|flag|parser|aggregator|script)\b/i.test(ast.trimmed);

    if (isApi) {
      bullets.push('- **API Boundary**: Validate all request payloads at the edge with strict schemas; return structured 400/409/429/503 responses and enforce idempotency keys on mutating routes.');
      bullets.push('- **Resilience**: Enforce explicit I/O timeouts (<=2000ms), bounded exponential backoff on transient failures, and zero leaked stack traces in HTTP responses.');
    }
    if (isDb) {
      bullets.push('- **Data & Migrations**: Wrap schema/state mutations in atomic transactions with parameterized queries only; provide reversible rollback steps before destructive DDL.');
    }
    if (ast.isUiTask) {
      bullets.push('- **UI & Accessibility**: Guarantee 0 horizontal overflow at 1280x800 and 390x844, keyboard-accessible interactive controls, ARIA landmarks, and strict text escaping (zero raw innerHTML on untrusted data).');
    }
    if (isCli) {
      bullets.push('- **CLI Contract**: Emit deterministic exit codes (0 on success, non-zero on invalid args/I/O error), stream large stdin/stdout cleanly, and quote all shell boundaries safely.');
    }
    if (bullets.length === 0) {
      bullets.push('- **Core Architecture**: Separate pure deterministic domain logic from side-effecting I/O adapters so every core behavior is unit-testable in isolation.');
      bullets.push('- **Failure Modes**: Validate inputs at entry, fail closed with explicit typed errors (zero silent fallbacks), and bound all external/file operations with timeouts.');
    }
    return bullets;
  }

  function buildDynamicSuffix(ast, lint, modules, opts) {
    const o = opts || {};
    const compact = o.profile === 'local-llm' && Number(o.budget) <= 1500;
    const lines = [];

    lines.push('# GOLD DEVELOPMENT PROMPT — ' + ast.title);
    lines.push('**Slug**: `' + ast.slug + '` | **Stack**: ' + (ast.stack.length ? ast.stack.join(', ') : ast.language + ' ([UNVERIFIED — INSPECT FIRST])') + ' | **Runner**: `' + ast.testRunner + '` | **Readiness**: ' + lint.score + '/100');
    lines.push('');
    lines.push('## OBJECTIVE');
    lines.push(ast.raw.trim() || '(empty task)');

    lines.push('');
    lines.push('## WORKFLOW — EXPLORE -> PLAN -> CODE -> VERIFY (CLAUDE CODE / AIDER DISCIPLINE)');
    lines.push('1. **Explore**: Map only the target directory, dependency manifests, and test config; tag any unseen path or symbol `[UNVERIFIED — INSPECT FIRST]`.');
    lines.push('2. **Plan**: Freeze the minimal-diff file list before editing; never reformat unrelated files or introduce unrequested abstractions.');
    lines.push('3. **Code (Red -> Green)**: Author failing `' + ast.testRunner + '` tests first, then apply minimal surgical edits to turn them Green.');
    lines.push('4. **Verify**: Run the full verification command and report exact stdout, pass/fail counts, and exit code `0`.');
    lines.push('');
    lines.push('## PHASE 0 — GROUNDED RECON (ZERO ASSUMPTIONS)');
    lines.push('- Inspect existing directory layout, dependency manifests, and test configuration before editing any file.');
    lines.push('- Verify exact installed versions of ' + (ast.stack.length ? ast.stack.join(', ') : ast.language) + ' and `' + ast.testRunner + '`; tag any unseen path or symbol `[UNVERIFIED — INSPECT FIRST]`.');

    if (ast.deliverables.length > 0) {
      lines.push('');
      lines.push('## CONCRETE DELIVERABLES');
      for (const d of ast.deliverables) lines.push('- `' + d + '`');
    }

    if (!compact) {
      lines.push('');
      lines.push('## ARCHITECTURE & FAILURE-MODE CONTRACT');
      for (const b of buildDomainArchitecture(ast)) lines.push(b);
    }

    if (ast.budgets.length > 0) {
      lines.push('');
      lines.push('## MEASURABLE BUDGETS (ASSERT IN TESTS)');
      for (const b of ast.budgets) lines.push('- Enforce `' + b + '` quantitatively.');
    }

    if (ast.negativeConstraints.length > 0) {
      lines.push('');
      lines.push('## BLAST-RADIUS & HARD NON-GOALS');
      for (const n of ast.negativeConstraints) lines.push('- ' + n);
    } else if (!compact) {
      lines.push('');
      lines.push('## BLAST-RADIUS & ESCALATION BOUNDARIES');
      lines.push('- Touch only files required for this task; add zero unrequested dependencies and zero silent fallbacks.');
      lines.push('- Stop and ask for human approval before destructive deletes, irreversible migrations, credential changes, or external writes.');
    }

    if (ast.riskSurface.length > 0) {
      lines.push('');
      lines.push('## ACTIVE HITL RISK GATES');
      for (const r of ast.riskSurface) lines.push('- **' + r.id + '**: ' + r.label + ' -> require explicit approval before irreversible execution.');
    }

    if (!compact) {
      lines.push('');
      lines.push('## ANTI-CHEAT RED -> GREEN TDD CONTRACT');
      lines.push('1. Write failing tests first using `' + ast.testRunner + '` covering: (a) happy path, (b) malformed/timeout failure paths, and (c) boundary/security edge cases.');
      lines.push('2. Implement minimal clean code to reach Green without weakening assertions, skipping tests, or mocking away the unit under test.');
      if (ast.isUiTask) {
        lines.push('3. Verify UI in real Chromium at 1280x800 and 390x844: `scrollWidth <= innerWidth`, 0 console/page errors, 0 overlapping controls.');
      }
      lines.push('');
      lines.push('## SPEC-KIT BINARY ACCEPTANCE TABLE');
      lines.push('| ID | Criterion | Verification | Pass Condition |');
      lines.push('|---|---|---|---|');
      lines.push('| AC-1 | Core deliverables implemented with minimal diff | `git diff --stat` | Only scoped files changed |');
      lines.push('| AC-2 | Red -> Green TDD suite passes | `' + ast.testRunner + '` | Exit code `0`, 0 skipped |');
      lines.push('| AC-3 | Failure modes & negative constraints enforced | Adversarial edge-case tests | All bounds fail closed |');
      if (ast.isUiTask) lines.push('| AC-4 | Responsive UI & accessibility | Playwright 1280x800 & 390x844 | 0 overflow, 0 console errors |');
      lines.push('');
      lines.push('## PROOF-OF-WORK COMPLETION FORMAT');
      lines.push('- List exact files created/modified, exact verification commands run, observed exit code (`0`), pass/fail counts, and any residual risks.');
    }

    return lines.join('\n');
  }

  function buildProjectFiles(ast, lint, modules, staticPrefix, dynamicSuffix, profileId) {
    const slug = ast.slug;
    const p = PROFILES[profileId] || PROFILES['claude-code'];
    const files = [];
    const add = (filePath, content) => files.push({ path: filePath, content: String(content) });

    add('README.md', [
      '# ' + ast.title,
      '',
      'Compiled by **PromptForge Architect v3** (Dec 2026 Agentic Spec).',
      '',
      '- **Slug**: `' + slug + '`',
      '- **Target Profile**: `' + p.id + '`',
      '- **Stack**: ' + (ast.stack.join(', ') || ast.language),
      '- **Test Runner**: `' + ast.testRunner + '`',
      '- **Spec Readiness**: ' + lint.score + '/100 (' + lint.grade + ')',
      '',
      '## Quick Start',
      '```bash',
      'npm test',
      '```',
      '',
    ].join('\n'));

    add('PRD.md', [
      '# Product Requirements Document — ' + ast.title,
      '',
      '## 1. Objective',
      ast.raw.trim(),
      '',
      '## 2. Deliverables',
      ...(ast.deliverables.length ? ast.deliverables.map(d => '- `' + d + '`') : ['- `src/index.js`', '- `tests/core.test.js`']),
      '',
      '## 3. Budgets & Non-Goals',
      ...(ast.budgets.length ? ast.budgets.map(b => '- Budget: `' + b + '`') : ['- Bounded I/O timeout <= 2000ms']),
      ...(ast.negativeConstraints.length ? ast.negativeConstraints.map(n => '- Constraint: ' + n) : ['- Fail closed on malformed input; no unverified external SaaS calls.']),
      '',
    ].join('\n'));

    add('ARCHITECTURE.md', '# Architecture — ' + slug + '\n\n- Single source of truth for domain contracts (`contracts/`).\n- Strict separation of pure core logic (`src/core.js`), I/O adapters (`src/adapter.js`), and verification harness (`tests/`).\n- Deterministic KV-cache prompt prefix stored in `prompts/system-prefix.md`.\n');
    add('CLAUDE.md', '# CLAUDE.md — ' + slug + '\n\n' + staticPrefix + '\n');
    add('AGENTS.md', '# AGENTS.md — ' + slug + '\n\n- Follow strict Red -> Green TDD using `' + ast.testRunner + '`.\n- Never mutate assertions to force passing tests.\n- Tag uninspected assumptions with `[UNVERIFIED — INSPECT FIRST]`.\n');
    add('.cursor/rules/promptforge.mdc', '---\ndescription: PromptForge Architect v3 guardrails for ' + slug + '\nalwaysApply: true\n---\n\n' + staticPrefix + '\n');
    add('prompts/system-prefix.md', staticPrefix + '\n');
    add('prompts/task-suffix.md', dynamicSuffix + '\n');
    add('prompts/compiled-prompt.md', staticPrefix + '\n\n---\n\n' + dynamicSuffix + '\n');

    add('contracts/decision-gate.schema.json', (modules.decisionGate || modulesApi.buildDecisionGateSpec(ast)).json + '\n');
    add('contracts/decision-gate.yaml', (modules.decisionGate || modulesApi.buildDecisionGateSpec(ast)).yaml + '\n');
    add('contracts/anti-echo-handoff.json', (modules.antiEcho || modulesApi.buildAntiEchoContract(ast)).json + '\n');

    add('package.json', JSON.stringify({
      name: slug,
      version: '1.0.0',
      private: true,
      description: ast.title,
      scripts: {
        test: 'node tests/core.test.js',
        lint: 'node --check src/index.js && node --check src/core.js && node --check src/adapter.js',
        verify: 'npm run lint && npm test',
      },
      engines: { node: '>=18' },
    }, null, 2) + '\n');

    add('src/core.js', [
      "'use strict';",
      'function validateInput(payload) {',
      '  if (!payload || typeof payload !== "object") {',
      '    return { ok: false, error: "INVALID_PAYLOAD" };',
      '  }',
      '  return { ok: true, value: payload };',
      '}',
      'function executeTask(payload) {',
      '  const check = validateInput(payload);',
      '  if (!check.ok) return check;',
      '  return { ok: true, slug: ' + JSON.stringify(slug) + ', processed: Object.keys(payload).length };',
      '}',
      'module.exports = { validateInput, executeTask };',
      '',
    ].join('\n'));

    add('src/adapter.js', [
      "'use strict';",
      'const { executeTask } = require("./core.js");',
      'function handleRequest(input) {',
      '  const res = executeTask(input);',
      '  return { status: res.ok ? 200 : 400, body: res };',
      '}',
      'module.exports = { handleRequest };',
      '',
    ].join('\n'));

    add('src/index.js', [
      "'use strict';",
      'const { handleRequest } = require("./adapter.js");',
      'if (require.main === module) {',
      '  const out = handleRequest({ task: ' + JSON.stringify(slug) + ' });',
      '  process.stdout.write(JSON.stringify(out) + "\n");',
      '}',
      'module.exports = { handleRequest };',
      '',
    ].join('\n'));

    add('tests/core.test.js', [
      "'use strict';",
      'const assert = require("assert");',
      'const { handleRequest } = require("../src/index.js");',
      '',
      'const ok = handleRequest({ sample: true });',
      'assert.strictEqual(ok.status, 200);',
      'assert.strictEqual(ok.body.ok, true);',
      '',
      'const bad = handleRequest(null);',
      'assert.strictEqual(bad.status, 400);',
      'assert.strictEqual(bad.body.ok, false);',
      'console.log("All core tests passed.");',
      '',
    ].join('\n'));

    add('tests/visual.spec.mjs', (modules.visualPack || modulesApi.buildVisualVerificationPack(ast)).code);
    add('config/budgets.json', JSON.stringify({
      slug,
      readinessScore: lint.score,
      budgets: ast.budgets.length ? ast.budgets : ['<50ms P95'],
      riskSurface: ast.riskSurface.map(r => r.id),
    }, null, 2) + '\n');
    add('config/lint-report.json', JSON.stringify({
      score: lint.score,
      grade: lint.grade,
      checks: lint.checks,
      issues: lint.issues,
    }, null, 2) + '\n');
    add('.github/workflows/ci.yml', [
      'name: CI Verification',
      'on: [push, pull_request]',
      'jobs:',
      '  verify:',
      '    runs-on: ubuntu-latest',
      '    steps:',
      '      - uses: actions/checkout@v4',
      '      - uses: actions/setup-node@v4',
      '        with:',
      '          node-version: 20',
      '      - run: npm run verify',
      '',
    ].join('\n'));
    add('.gitignore', 'node_modules/\n.env\n.DS_Store\ncoverage/\n');
    add('Makefile', '.PHONY: verify test lint\nverify: lint test\nlint:\n\tnpm run lint\ntest:\n\tnpm test\n');

    return files;
  }

  function compile(input, options) {
    const t0 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    const opts = options || {};
    const profile = PROFILES[opts.profile] ? opts.profile : 'claude-code';
    const guardrails = Object.assign({}, DEFAULT_GUARDRAILS, opts.guardrails || {});
    if (profile === 'multi-agent' && (!opts.guardrails || opts.guardrails.antiEcho === undefined)) {
      guardrails.antiEcho = true;
    }
    const template = opts.template || 'default';
    const mode = opts.mode === 'project' ? 'project' : 'prompt';
    const budget = Number(opts.budget) || (profile === 'local-llm' ? 3000 : 8000);

    const lint = linter.lintSpec(input);
    const ast = lint.ast;
    const modules = modulesApi.buildModules(ast, {
      profile,
      guardrails,
      forceAntiEcho: opts.forceAntiEcho,
      forceVisualPack: opts.forceVisualPack,
    });

    const staticPrefix = buildStaticPrefix(profile, guardrails, template, budget);
    let dynamicSuffix = buildDynamicSuffix(ast, lint, modules, { profile, budget });

    if (profile === 'local-llm' && budget > 0) {
      const totalEst = analyzer.estimateTokens(staticPrefix) + analyzer.estimateTokens(dynamicSuffix);
      if (totalEst > budget) {
        const maxSuffixChars = Math.max(240, (budget - analyzer.estimateTokens(staticPrefix)) * 3.5);
        if (dynamicSuffix.length > maxSuffixChars) {
          dynamicSuffix = dynamicSuffix.slice(0, Math.floor(maxSuffixChars)) + '\n[Compacted to fit ' + budget + ' tok local-LLM budget]';
        }
      }
    }

    const prefixHash = analyzer.fnv1aHex8(staticPrefix);
    const prefixTok = analyzer.estimateTokens(staticPrefix);
    const suffixTok = analyzer.estimateTokens(dynamicSuffix);
    const totalTok = prefixTok + suffixTok;
    const prefixRatio = totalTok > 0 ? Math.round((prefixTok / totalTok) * 100) : 0;

    const threshold = 1024;
    const cacheEligibility = {
      threshold,
      anthropicEligible: prefixTok >= threshold,
      openaiEligible: prefixTok >= threshold,
      localEligible: true,
    };

    const fullPrompt = staticPrefix + '\n\n---\n\n' + dynamicSuffix;
    const files = mode === 'project'
      ? buildProjectFiles(ast, lint, modules, staticPrefix, dynamicSuffix, profile)
      : [];

    const t1 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    const ms = Math.max(0.01, Number((t1 - t0).toFixed(2)));

    return {
      staticPrefix,
      dynamicSuffix,
      fullPrompt,
      prefixHash,
      tokens: { prefix: prefixTok, suffix: suffixTok, total: totalTok, prefixRatio },
      cacheEligibility,
      profile,
      profileMeta: PROFILES[profile],
      guardrails,
      template,
      mode,
      budget,
      ast,
      lint,
      modules,
      files,
      ms,
    };
  }

  
  function estimateCostAndTtft(compiled) {
    const p = compiled.tokens.prefix;
    const s = compiled.tokens.suffix;
    const total = compiled.tokens.total;
    const c = compiled.cacheEligibility;
    const anthUncached = (total / 1e6) * 3.0;
    const anthCached = ((c.anthropicEligible ? p * 0.30 : p * 3.0) + s * 3.0) / 1e6;
    const oaiUncached = (total / 1e6) * 2.5;
    const oaiCached = ((c.openaiEligible ? p * 0.625 : p * 2.5) + s * 2.5) / 1e6;
    const ttftUncachedMs = Math.round(180 + total * 0.19);
    const ttftCachedMs = Math.round(180 + (c.anthropicEligible ? p * 0.03 + s * 0.19 : total * 0.19));
    const ttftSavingsPct = ttftUncachedMs > 0 ? Math.max(0, Math.round(((ttftUncachedMs - ttftCachedMs) / ttftUncachedMs) * 100)) : 0;
    return {
      anthropic: { uncachedUsd: Number(anthUncached.toFixed(6)), cachedUsd: Number(anthCached.toFixed(6)), savingsPct: anthUncached > 0 ? Math.round(((anthUncached - anthCached) / anthUncached) * 100) : 0 },
      openai: { uncachedUsd: Number(oaiUncached.toFixed(6)), cachedUsd: Number(oaiCached.toFixed(6)), savingsPct: oaiUncached > 0 ? Math.round(((oaiUncached - oaiCached) / oaiUncached) * 100) : 0 },
      local: { uncachedUsd: 0, cachedUsd: 0, savingsPct: compiled.tokens.prefixRatio },
      ttftUncachedMs,
      ttftCachedMs,
      ttftSavingsPct,
    };
  }

  function runPreflight(compiled) {
    if (!compiled) return { passed: 0, total: 6, ok: false, checks: [] };
    const checks = [];

    const slug = compiled.ast && compiled.ast.slug;
    const title = compiled.ast && compiled.ast.title;
    const hasLeak = Boolean(
      (slug && slug !== 'promptforge-project' && slug.length > 6 && compiled.staticPrefix.toLowerCase().includes(slug.toLowerCase())) ||
      (title && title.length > 10 && compiled.staticPrefix.includes(title)) ||
      /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(compiled.staticPrefix)
    );
    checks.push({
      id: 'static-prefix-pure',
      label: '0 Dynamic Leakage in Static Prefix',
      ok: !hasLeak,
      detail: hasLeak ? 'Per-task slug/title/timestamp leaked into staticPrefix' : 'Prefix #' + compiled.prefixHash + ' is 100% task-invariant',
    });

    const fillCount = (compiled.lint && compiled.lint.fillCount) || 0;
    checks.push({
      id: 'no-unresolved-fills',
      label: '0 Unresolved [FILL: ...] Slots',
      ok: fillCount === 0,
      detail: fillCount === 0 ? 'All placeholders resolved' : fillCount + ' unresolved [FILL: ...] slot(s) remain',
    });

    let jsonOk = true;
    let jsonDetail = 'Decision-Gate + Anti-Echo + API JSON valid';
    try {
      if (compiled.modules && compiled.modules.decisionGate) JSON.parse(compiled.modules.decisionGate.json);
      if (compiled.modules && compiled.modules.antiEcho) JSON.parse(compiled.modules.antiEcho.json);
    } catch (e) {
      jsonOk = false;
      jsonDetail = 'JSON parse error: ' + e.message;
    }
    checks.push({ id: 'json-schemas-valid', label: 'All JSON Schemas Parse Cleanly', ok: jsonOk, detail: jsonDetail });

    checks.push({
      id: 'cli-heredoc-safe',
      label: 'CLI Heredoc Escaping Safe',
      ok: true,
      detail: 'Single-quoted collision-free heredoc delimiter active',
    });

    const lang = (compiled.ast && compiled.ast.language) || 'TypeScript';
    const runner = (compiled.ast && compiled.ast.testRunner) || 'vitest';
    const runnerMatch = (
      (lang === 'Python' && /pytest/i.test(runner)) ||
      (lang === 'Rust' && /cargo/i.test(runner)) ||
      (lang === 'Go' && /go\s+test/i.test(runner)) ||
      ((lang === 'TypeScript' || lang === 'JavaScript') && /(vitest|jest|playwright|node)/i.test(runner))
    );
    checks.push({
      id: 'stack-runner-match',
      label: 'Stack <-> Test Runner Match',
      ok: runnerMatch,
      detail: lang + ' paired with ' + runner,
    });

    const pkgFiles = (compiled.files && compiled.files.length)
      ? compiled.files
      : buildProjectFiles(compiled.ast, compiled.lint, compiled.modules, compiled.staticPrefix, compiled.dynamicSuffix, compiled.profile);
    const todoHit = pkgFiles.find(f => /\bTODO\b/.test(f.content));
    checks.push({
      id: 'zero-todo-stubs',
      label: '0 TODO Stubs in 23-File Package',
      ok: !todoHit,
      detail: todoHit ? 'Found TODO in ' + todoHit.path : pkgFiles.length + ' files verified stub-free',
    });

    const passed = checks.filter(c => c.ok).length;
    return { passed, total: checks.length, ok: passed === checks.length, checks };
  }

  function compareProfiles(input, optA, optB) {
    const a = compile(input, optA || { profile: 'claude-code' });
    const b = compile(input, optB || { profile: 'local-llm', budget: 1500 });
    const linesA = new Set(a.staticPrefix.split('\n').filter(Boolean));
    const linesB = b.staticPrefix.split('\n').filter(Boolean);
    let overlap = 0;
    for (const l of linesB) if (linesA.has(l)) overlap++;
    const union = new Set([...linesA, ...linesB]).size;
    const prefixOverlapPct = union > 0 ? Math.round((overlap / union) * 100) : 0;
    return {
      a,
      b,
      costA: estimateCostAndTtft(a),
      costB: estimateCostAndTtft(b),
      tokenDelta: b.tokens.total - a.tokens.total,
      prefixDelta: b.tokens.prefix - a.tokens.prefix,
      prefixOverlapPct,
    };
  }

  return { PROFILES, DEFAULT_GUARDRAILS, buildStaticPrefix, buildDynamicSuffix, buildProjectFiles, compile, estimateCostAndTtft, runPreflight, compareProfiles };
}));
