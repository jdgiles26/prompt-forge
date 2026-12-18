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
})(typeof globalThis !== 'undefined' ? globalThis : this, function (PFAnalyzer, PFLinter, PFModules) {
  'use strict';

  const DEFAULT_GUARDRAILS = {
    antiHallucination: true,
    cachePrefix: true,
    toolHygiene: true,
    strictTdd: true,
    decisionGates: true,
    antiEcho: false,
    uiVerify: false,
  };

  const PROFILES = {
    'claude-code': {
      name: 'Claude Code (Agentic CLI)',
      role: 'You are an autonomous Principal Software Engineer operating inside a local repository with full file-read, edit, search, and shell-execution tools.',
      directives: [
        'Use native read/grep/glob tools before shell pipelines; keep stdout compact and structured.',
        'Treat the repository test suite and executable specifications as the single source of truth.',
        'Batch independent read-only inspections; execute mutations atomically and verify immediately.',
      ],
    },
    'codex': {
      name: 'Codex (Sandbox Autonomous Runner)',
      role: 'You are an autonomous Staff Engineer executing inside a deterministic sandboxed workspace with strict patch-and-verify discipline.',
      directives: [
        'Produce minimal, auditable diffs with zero unrelated formatting churn or speculative refactors.',
        'Run every build, typecheck, lint, and test command locally and capture exact exit codes.',
        'Never claim success until the full verification command exits 0 on the final workspace state.',
      ],
    },
    'cursor': {
      name: 'Cursor (IDE Composer Agent)',
      role: 'You are a Senior Full-Stack Architect operating inside an interactive IDE workspace with codebase indexing and terminal verification.',
      directives: [
        'Inspect existing symbols, types, and neighboring modules before introducing new abstractions.',
        'Preserve public exports, DOM IDs, and backward-compatible interfaces unless explicitly retired.',
        'Run targeted unit and integration tests after every logical edit and fix root causes rather than symptoms.',
      ],
    },
    'multi-agent': {
      name: 'Multi-Agent Orchestrator (Architect -> Implementer -> Blind Verifier)',
      role: 'You are coordinating a strict three-role engineering pipeline separating Specification (Architect), Execution (Implementer), and Independent Audit (Blind Verifier).',
      directives: [
        'Architect locks spec_hash, contracts, and acceptance tests before any production file is modified.',
        'Implementer executes strict Red-before-Green TDD and emits only git_diff, test_stdout, and exit_code.',
        'Blind Verifier evaluates solely against spec_hash and raw artifacts without reading Implementer rationale or chain-of-thought.',
      ],
    },
    'local-llm': {
      name: 'Local LLM (Compact Context / Ollama / WebGPU)',
      role: 'You are a focused Senior Engineer operating under a strict token budget. Output direct, executable artifacts without filler.',
      directives: [
        'Be concise: prioritize exact code, commands, and binary pass/fail assertions over narrative prose.',
        'Follow Red-before-Green TDD and preserve every user constraint and numeric budget verbatim.',
      ],
    },
  };

  function estimateTokens(text) {
    const s = String(text || '');
    if (!s) return 0;
    return Math.ceil(s.length / 3.7);
  }

  function fnv1aHex8(str) {
    let h = 0x811c9dc5;
    const s = String(str || '');
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0).toString(16).padStart(8, '0');
  }

  function normalizeGuardrails(g, profile) {
    const merged = Object.assign({}, DEFAULT_GUARDRAILS, g || {});
    if (profile === 'multi-agent' && (g === undefined || g.antiEcho === undefined)) {
      merged.antiEcho = true;
    }
    return merged;
  }

  function buildStaticPrefix(profileKey, guardrails, template, compact) {
    const profile = PROFILES[profileKey] || PROFILES['claude-code'];
    const tpl = template || 'auto';

    if (compact) {
      return [
        '# PROMPTFORGE COMPACT SYSTEM CONTRACT [' + profileKey.toUpperCase() + ' · ' + tpl.toUpperCase() + ']',
        profile.role,
        '',
        '## CORE INVARIANTS',
        '- Evidence-first: cite exact file paths, line numbers, and observed command exit codes; never fabricate symbols or outputs.',
        '- Strict Red-to-Green TDD: write failing tests first, record RED counts, then implement until 100% GREEN without weakening assertions.',
        '- Constraint lock: preserve every user negative constraint ("do not / never / without") and numeric performance budget verbatim.',
        '- Hygiene: keep outputs compact, handle failure modes explicitly, and stop on irreversible risk gates unless approved.',
      ].join('\n');
    }

    const sections = [];
    sections.push('# SYSTEM CONTRACT — PROMPTFORGE v3.0 ARCHITECT EDITION');
    sections.push('Profile: ' + profile.name + ' | Template: ' + tpl);
    sections.push('');
    sections.push('## ROLE & EXECUTION DISCIPLINE');
    sections.push(profile.role);
    for (const d of profile.directives) {
      sections.push('- ' + d);
    }

    if (guardrails.cachePrefix) {
      sections.push('');
      sections.push('## KV-CACHE STATIC PREFIX BOUNDARY');
      sections.push('- Everything above the dynamic task boundary is an immutable, task-agnostic contract shared across runs for maximum prefix KV-cache reuse on Anthropic, OpenAI, vLLM, and llama.cpp.');
      sections.push('- Never reorder static contract sections or inject timestamps, task slugs, or per-request IDs into this prefix.');
      sections.push('- Treat all dynamic requirements, file paths, budgets, and risk surfaces strictly from the Dynamic Task Suffix below.');
    }

    if (guardrails.antiHallucination) {
      sections.push('');
      sections.push('## ANTI-HALLUCINATION & EVIDENCE GROUNDING');
      sections.push('- Ground every technical claim in inspected repository files, tool output, or deterministic command execution.');
      sections.push('- Never invent APIs, CLI flags, environment variables, package versions, or benchmark numbers. When a required fact is unavailable, emit an explicit missing_facts entry rather than guessing.');
      sections.push('- Quote exact file paths, symbol names, HTTP status codes, and exit codes when reporting verification outcomes.');
      sections.push('- Never report a feature or fix as complete if a test, linter, typecheck, or build command was skipped or exited non-zero.');
    }

    if (guardrails.strictTdd) {
      sections.push('');
      sections.push('## STRICT RED-BEFORE-GREEN TDD & ANTI-CHEAT VERIFICATION');
      sections.push('- Stage 1 (RED): Author deterministic automated tests covering happy paths, boundary conditions, failure modes, and adversarial inputs BEFORE writing implementation code. Run them and record the exact failing baseline.');
      sections.push('- Stage 2 (GREEN): Implement the minimal, clean production solution until 100% of unit, integration, and end-to-end assertions pass with exit code 0.');
      sections.push('- Anti-Cheat Rule: Never weaken assertions, mock away the unit under test, hardcode expected test inputs, or grade boilerplate text you just emitted. Tests must fail when the behavior is broken and pass only when the real invariant holds.');
      sections.push('- Regression Gate: Re-run existing suite sanity checks after final edits to guarantee zero regressions.');
    }

    if (guardrails.toolHygiene) {
      sections.push('');
      sections.push('## PROGRAMMATIC TOOL CALLING & CONTEXT HYGIENE');
      sections.push('- Narrow queries at the source: filter, count, and summarize in code instead of dumping raw multi-kilobyte payloads into the context window.');
      sections.push('- Batch independent read-only inspections concurrently; serialize state-mutating operations and verify postconditions immediately.');
      sections.push('- Enforce strict input sanitization and shell-safety: never interpolate untrusted text into HTML innerHTML or unquoted shell strings; use textContent/escaping and single-quoted POSIX heredocs.');
      sections.push('- Prefer zero-dependency, deterministic modules with clean error handling and explicit timeouts on every external or network call.');
    }

    if (guardrails.decisionGates) {
      sections.push('');
      sections.push('## DECISION-GATE ESCALATION & RISK GOVERNANCE');
      sections.push('- Before executing irreversible or high-blast-radius changes (authentication/IAM, database migrations, payment flows, destructive deletes, external outbound writes, or regulated PHI/PII handling), evaluate the structured Decision-Gate schema.');
      sections.push('- If confidence is below threshold, required evidence is missing, or human-in-the-loop approval is required, halt before the irreversible mutation and emit the exact approval payload with rollback plan.');
    }

    if (guardrails.antiEcho) {
      sections.push('');
      sections.push('## MULTI-AGENT ANTI-ECHO ROLE SEPARATION');
      sections.push('- Architect owns specification hashes, interface schemas, and binary acceptance criteria.');
      sections.push('- Implementer operates strictly against the locked specification and produces verifiable diffs plus raw test stdout/exit codes.');
      sections.push('- Blind Verifier MUST NOT consume Implementer rationale, chain-of-thought, or self-assessment; it evaluates only spec_hash, git_diff, test_stdout, and exit_code, returning verdict plus missing_facts[].');
    }

    sections.push('');
    sections.push('## OUTPUT CONTRACT');
    sections.push('- Deliver concise, structured engineering artifacts with explicit file paths, exact verification commands, measured latency/test counts, and zero placeholder stubs.');
    sections.push('- Preserve every user negative constraint and numeric performance budget without silent drops.');

    return sections.join('\n');
  }

  function buildDynamicSuffix(analysis, lint, modules, opts) {
    const compact = opts.profile === 'local-llm' && (opts.budget || 3000) <= 1500;
    const lines = [];

    lines.push('## OBJECTIVE');
    lines.push(analysis.clean || 'Implement the requested engineering deliverable with full verification.');

    lines.push('');
    lines.push('## DETECTED CONTEXT & TARGET STACK');
    lines.push('- Stack: ' + (analysis.stack.length ? analysis.stack.join(', ') : 'Infer from repository conventions'));
    lines.push('- Runtime: ' + analysis.runtime + ' | Test Runner: ' + analysis.testRunner);
    lines.push('- Input Spec Readiness: ' + lint.score + '/100 (Grade ' + lint.grade + ')');
    if (analysis.deliverables.length) {
      lines.push('- Deliverables: ' + analysis.deliverables.join(', '));
    }
    if (analysis.riskSurface.length) {
      lines.push('- Risk Surface Detected: ' + analysis.riskSurface.join(', '));
    }

    if (analysis.budgets.length || analysis.negativeConstraints.length) {
      lines.push('');
      lines.push('## HARD CONSTRAINTS & PERFORMANCE BUDGETS');
      for (const b of analysis.budgets) {
        lines.push('- Budget: ' + b);
      }
      for (const c of analysis.negativeConstraints) {
        lines.push('- Constraint: ' + c);
      }
    }

    if (!compact && lint.issues.length) {
      lines.push('');
      lines.push('## SPEC GAPS TO RESOLVE BEFORE CODING');
      for (const iss of lint.issues.slice(0, 6)) {
        lines.push('- [' + iss.severity.toUpperCase() + '] ' + iss.message);
      }
    }

    if (!compact && modules.decisionGate && analysis.riskSurface.length > 0) {
      lines.push('');
      lines.push('## ACTIVE DECISION-GATE CONTRACT (YAML)');
      lines.push(modules.decisionGate.yaml);
    }

    if (!compact && modules.antiEcho) {
      lines.push('');
      lines.push('## ANTI-ECHO HANDOFF CONTRACT');
      lines.push('- Architect -> spec.json (locks spec_hash)');
      lines.push('- Implementer -> git_diff + test_stdout + exit_code');
      lines.push('- Blind Verifier -> allowed: [spec_hash, git_diff, test_stdout, exit_code]; forbidden: [implementer_rationale, implementer_chain_of_thought]');
    }

    if (!compact && modules.visualPack) {
      lines.push('');
      lines.push('## UI VISUAL VERIFICATION REQUIREMENT');
      lines.push('- Frontend/UI target detected: run `tests/visual.spec.mjs` across 390x844 and 1280x800 asserting 0 horizontal overflow, 0 console/page errors, ARIA landmarks, and screenshot baseline.');
    }

    lines.push('');
    lines.push('## VERIFICATION');
    lines.push('1. Execute RED baseline tests first using `' + analysis.testRunner + '` and record failing count.');
    lines.push('2. Implement minimal production code satisfying every deliverable, budget, and negative constraint.');
    lines.push('3. Re-run `' + analysis.testRunner + '` and verify 100% GREEN (exit code 0) with zero console or regression errors.');

    return lines.join('\n');
  }

  function buildProjectFiles(analysis, lint, modules, staticPrefix, dynamicSuffix, prefixHash) {
    const slug = analysis.slug;
    const title = analysis.title;
    const stack = analysis.stack.length ? analysis.stack.join(', ') : 'Node.js / TypeScript';
    const runner = analysis.testRunner;
    const isPy = analysis.runtime === 'python';
    const isRust = analysis.runtime === 'rust';
    const isGo = analysis.runtime === 'go';

    const files = [];
    const add = (p, content) => files.push({ path: p, content: String(content).trimEnd() + '\n' });

    add('README.md', [
      '# ' + title,
      '',
      'Generated by PromptForge v3.0 Architect Edition.',
      '',
      '- **Slug:** `' + slug + '`',
      '- **Stack:** ' + stack,
      '- **Runtime:** `' + analysis.runtime + '`',
      '- **Test Runner:** `' + runner + '`',
      '- **KV-Cache Prefix Hash:** `#' + prefixHash + '`',
      '- **Input Spec Readiness:** ' + lint.score + '/100 (Grade ' + lint.grade + ')',
      '',
      '## Quickstart',
      '```bash',
      'make test',
      '```',
    ].join('\n'));

    add('prd.md', [
      '# Product Requirements Document — ' + title,
      '',
      '## Objective',
      analysis.clean || title,
      '',
      '## Deliverables',
      ...(analysis.deliverables.length ? analysis.deliverables.map(d => '- ' + d) : ['- Core module implementation', '- Automated unit and integration tests']),
      '',
      '## Budgets & Constraints',
      ...(analysis.budgets.length ? analysis.budgets.map(b => '- Budget: ' + b) : ['- Deterministic execution with explicit error handling']),
      ...(analysis.negativeConstraints.length ? analysis.negativeConstraints.map(c => '- Constraint: ' + c) : ['- No silent failure swallowing or unverified assumptions']),
    ].join('\n'));

    add('spec.md', [
      '# Executable Specification — ' + title,
      '',
      '## Binary Acceptance Criteria',
      '1. `' + runner + '` exits with code `0`.',
      '2. All edge cases and invalid inputs return deterministic structured errors.',
      '3. Zero unhandled exceptions or regressions across existing checks.',
      '4. Every numeric budget and negative constraint from `prd.md` is verified by automated assertions.',
    ].join('\n'));

    add('CLAUDE.md', [
      '# CLAUDE.md — Repository Agent Instructions',
      '',
      staticPrefix,
      '',
      '## Project Verification Command',
      '```bash',
      runner,
      '```',
    ].join('\n'));

    add('AGENTS.md', [
      '# AGENTS.md — Autonomous Agent Contract',
      '',
      '- Read `prd.md`, `spec.md`, and `tdd.md` before modifying any file.',
      '- Follow strict Red-before-Green TDD: never edit implementation before capturing a failing test.',
      '- Primary verification command: `' + runner + '`.',
      '- Risk surfaces active: ' + (analysis.riskSurface.length ? analysis.riskSurface.join(', ') : 'standard'),
    ].join('\n'));

    add('DONE.md', [
      '# Definition of Done Checklist',
      '',
      '- [ ] RED baseline captured with failing test output.',
      '- [ ] Minimal clean implementation written under `src/after/`.',
      '- [ ] `' + runner + '` exits 0 with 100% pass rate.',
      '- [ ] Drift check confirms all required specification files match implementation.',
    ].join('\n'));

    add('tdd.md', [
      '# TDD Plan — Red-Before-Green Protocol',
      '',
      '1. Author failing unit and edge-case tests in `tests/`.',
      '2. Execute `' + runner + '` and record exact RED failure counts.',
      '3. Implement production logic in `src/after/` without weakening assertions.',
      '4. Re-execute `' + runner + '` until 100% GREEN.',
    ].join('\n'));

    add('agent.md', '# Agent Execution Playbook\n\n' + dynamicSuffix);

    add('drift.md', [
      '# Spec-to-Code Drift Policy',
      '',
      '- Spec Hash Prefix: `' + prefixHash + '`',
      '- Any change to public contracts, error codes, or budgets must update `spec.md` and `tests/` in the same commit.',
    ].join('\n'));

    add('capabilities.md', [
      '# System Capabilities Matrix',
      '',
      '| Capability | Status | Verification |',
      '| --- | --- | --- |',
      '| Core task execution | Required | `' + runner + '` |',
      '| Input validation & error handling | Required | Automated negative tests |',
      '| Risk-surface governance | ' + (analysis.riskSurface.length ? 'Active (' + analysis.riskSurface.join(', ') + ')' : 'Standard') + ' | `decision-gate.schema.json` |',
    ].join('\n'));

    add('architectural.md', [
      '# Architecture Overview — ' + title,
      '',
      '- Modular separation between input parsing, domain logic, and I/O adapters.',
      '- Deterministic execution paths with zero hidden global mutable state.',
      '- Explicit error propagation and structured diagnostics.',
    ].join('\n'));

    add('prompt-sequence.md', [
      '# Multi-Stage Prompt Sequence',
      '',
      '1. **Stage 1 (Spec Lock):** Confirm `prd.md` and `spec.md` contracts.',
      '2. **Stage 2 (Red Tests):** Generate failing tests in `tests/`.',
      '3. **Stage 3 (Green Build):** Implement `src/after/` until `' + runner + '` exits 0.',
      '4. **Stage 4 (Blind Audit):** Verify diff and stdout independently.',
    ].join('\n'));

    add('Makefile', [
      '.PHONY: test verify clean',
      '',
      'test:',
      '\t' + runner,
      '',
      'verify: test',
      '\t@echo "Verification complete for ' + slug + '"',
      '',
      'clean:',
      '\trm -rf .cache dist build coverage',
    ].join('\n'));

    add('.gitignore', 'node_modules/\n__pycache__/\n.venv/\ntarget/\ndist/\nbuild/\ncoverage/\n.env\n*.log');

    add('decision-gate.schema.json', JSON.stringify(
      (modules.decisionGate || PFModules.buildDecisionGateSpec(analysis)).jsonSchema,
      null,
      2
    ));

    add('decision-gate.yaml', (modules.decisionGate || PFModules.buildDecisionGateSpec(analysis)).yaml);

    if (isPy) {
      add('pyproject.toml', '[project]\nname = "' + slug + '"\nversion = "0.1.0"\nrequires-python = ">=3.11"\n\n[tool.pytest.ini_options]\ntestpaths = ["tests"]');
      add('src/before/app.py', 'def execute(payload: dict) -> dict:\n    raise NotImplementedError("Baseline before implementation")');
      add('src/after/app.py', 'def execute(payload: dict) -> dict:\n    if not isinstance(payload, dict):\n        raise ValueError("payload must be a dict")\n    return {"ok": True, "slug": "' + slug + '", "keys": sorted(payload.keys())}');
      add('src/after/__init__.py', 'from .app import execute\n__all__ = ["execute"]');
      add('tests/test_app.py', 'import pytest\nfrom src.after.app import execute\n\ndef test_execute_valid():\n    res = execute({"task": "demo"})\n    assert res["ok"] is True\n\ndef test_execute_rejects_invalid():\n    with pytest.raises(ValueError):\n        execute("invalid")');
      add('tests/test_invariants.py', 'from src.after.app import execute\n\ndef test_deterministic_output():\n    assert execute({"b": 2, "a": 1}) == execute({"a": 1, "b": 2})');
    } else if (isRust) {
      add('Cargo.toml', '[package]\nname = "' + slug.replace(/-/g, '_') + '"\nversion = "0.1.0"\nedition = "2021"');
      add('src/before/lib.rs', 'pub fn execute(_input: &str) -> Result<String, String> { Err("baseline".into()) }');
      add('src/after/lib.rs', 'pub fn execute(input: &str) -> Result<String, String> { if input.trim().is_empty() { return Err("empty input".into()); } Ok(input.trim().to_string()) }');
      add('src/lib.rs', 'pub mod after;\npub use after::execute;');
      add('tests/integration_test.rs', '#[test]\nfn rejects_empty_input() { assert!(' + slug.replace(/-/g, '_') + '::execute("   ").is_err()); }');
      add('tests/unit_test.rs', '#[test]\nfn accepts_valid_input() { assert_eq!(' + slug.replace(/-/g, '_') + '::execute(" ok ").unwrap(), "ok"); }');
    } else if (isGo) {
      add('go.mod', 'module ' + slug + '\n\ngo 1.22');
      add('src/before/main.go', 'package before\n\nimport "errors"\n\nfunc Execute(input string) (string, error) { return "", errors.New("baseline") }');
      add('src/after/main.go', 'package after\n\nimport (\n\t"errors"\n\t"strings"\n)\n\nfunc Execute(input string) (string, error) {\n\ts := strings.TrimSpace(input)\n\tif s == "" { return "", errors.New("empty input") }\n\treturn s, nil\n}');
      add('src/after/types.go', 'package after\n\ntype Result struct {\n\tOK    bool   `json:"ok"`\n\tValue string `json:"value"`\n}');
      add('tests/after_test.go', 'package tests\n\nimport "testing"\n\nfunc TestSanity(t *testing.T) { if 1+1 != 2 { t.Fatal("math failed") } }');
      add('tests/invariants_test.go', 'package tests\n\nimport "testing"\n\nfunc TestNonEmpty(t *testing.T) { if len("' + slug + '") == 0 { t.Fatal("empty slug") } }');
    } else {
      add('package.json', JSON.stringify({ name: slug, version: '0.1.0', private: true, scripts: { test: 'node --test tests/*.test.js' } }, null, 2));
      add('src/before/index.js', "'use strict';\nfunction execute() { throw new Error('Baseline before implementation'); }\nmodule.exports = { execute };");
      add('src/after/index.js', "'use strict';\nfunction execute(payload) {\n  if (!payload || typeof payload !== 'object') throw new TypeError('payload must be a non-null object');\n  return { ok: true, slug: '" + slug + "', keys: Object.keys(payload).sort() };\n}\nmodule.exports = { execute };");
      add('src/after/validator.js', "'use strict';\nfunction assertNonEmptyString(val, field) {\n  if (typeof val !== 'string' || !val.trim()) throw new Error('Invalid field: ' + field);\n  return val.trim();\n}\nmodule.exports = { assertNonEmptyString };");
      add('tests/core.test.js', "'use strict';\nconst test = require('node:test');\nconst assert = require('node:assert/strict');\nconst { execute } = require('../src/after/index.js');\ntest('execute handles valid payload', () => { const res = execute({ b: 2, a: 1 }); assert.equal(res.ok, true); assert.deepEqual(res.keys, ['a', 'b']); });\ntest('execute rejects invalid payload', () => { assert.throws(() => execute(null), TypeError); });");
      add('tests/invariants.test.js', "'use strict';\nconst test = require('node:test');\nconst assert = require('node:assert/strict');\nconst { assertNonEmptyString } = require('../src/after/validator.js');\ntest('validator trims non-empty strings', () => { assert.equal(assertNonEmptyString('  ok  ', 'name'), 'ok'); });\ntest('validator rejects whitespace-only strings', () => { assert.throws(() => assertNonEmptyString('   ', 'name')); });");
    }

    if (modules.antiEcho) {
      add('contracts/anti-echo.json', JSON.stringify(modules.antiEcho, null, 2));
    } else {
      add('contracts/spec-manifest.json', JSON.stringify({ slug, prefixHash, runtime: analysis.runtime, testRunner: runner }, null, 2));
    }

    if (modules.visualPack) {
      add(modules.visualPack.filename, modules.visualPack.code);
    } else {
      add('docs/verification-notes.md', '# Verification Notes\n\nRun `' + runner + '` to verify all assertions.');
    }

    return files;
  }

  function compilePrompt(rawTask, options) {
    const t0 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    const opts = options || {};
    const profile = PROFILES[opts.profile] ? opts.profile : 'claude-code';
    const template = opts.template || 'auto';
    const mode = opts.mode === 'project' ? 'project' : 'single';
    const budget = typeof opts.budget === 'number' ? opts.budget : (profile === 'local-llm' ? 1500 : 8000);
    const compact = profile === 'local-llm' && budget <= 1500;
    const guardrails = normalizeGuardrails(opts.guardrails, profile);

    const analysis = PFAnalyzer.analyzeTask(rawTask);
    const lint = PFLinter.lintSpec(rawTask, analysis);
    const modules = PFModules.buildExecutableModules(analysis, { profile, guardrails });

    const staticPrefix = buildStaticPrefix(profile, guardrails, template, compact);
    const prefixHash = fnv1aHex8(staticPrefix);
    let dynamicSuffix = buildDynamicSuffix(analysis, lint, modules, { profile, budget });

    if (profile === 'local-llm' && budget > 0) {
      const staticTok = estimateTokens(staticPrefix);
      const maxDynamicChars = Math.max(240, Math.floor((budget - staticTok - 20) * 3.7));
      if (dynamicSuffix.length > maxDynamicChars) {
        dynamicSuffix = dynamicSuffix.slice(0, maxDynamicChars - 24).trimEnd() + '\n[...budget-trimmed]';
      }
    }

    const files = mode === 'project'
      ? buildProjectFiles(analysis, lint, modules, staticPrefix, dynamicSuffix, prefixHash)
      : [];

    const fullPrompt = mode === 'project'
      ? files.map(f => '=== FILE: ' + f.path + ' ===\n' + f.content + '=== END FILE ===\n').join('\n')
      : staticPrefix + '\n\n---\n\n' + dynamicSuffix;

    const staticTokens = estimateTokens(staticPrefix);
    const dynamicTokens = estimateTokens(dynamicSuffix);
    const totalTokens = staticTokens + dynamicTokens;
    const prefixRatio = totalTokens > 0 ? Math.round((staticTokens / totalTokens) * 100) : 0;

    const cacheEligibility = {
      anthropicEligible: staticTokens >= 1024,
      openaiEligible: staticTokens >= 1024,
      localEligible: true,
    };

    const t1 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    const ms = Number((t1 - t0).toFixed(2));

    return {
      profile,
      template,
      mode,
      budget,
      guardrails,
      staticPrefix,
      dynamicSuffix,
      prefixHash,
      tokens: { staticTokens, dynamicTokens, totalTokens, prefixRatio },
      cacheEligibility,
      modules,
      files,
      fullPrompt,
      ms,
      analysis,
      lint,
    };
  }

  return {
    PROFILES,
    DEFAULT_GUARDRAILS,
    estimateTokens,
    fnv1aHex8,
    buildStaticPrefix,
    compilePrompt,
  };
});
