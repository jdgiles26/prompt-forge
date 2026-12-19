// PromptForge v2.0 — Dec 18, 2026 Instant Agentic Prompt & TDD Package Compiler
// Zero-dependency UMD module: runs in browser (<script src='./prompt-forge-engine.js'>) and Node (require).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.PromptForgeEngine = factory();
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const BT = "`";
  const FENCE = "```";

  const TARGET_PROFILES = {
    'claude-code': {
      id: 'claude-code',
      label: 'Claude Code (Anthropic)',
      rolePrefix: 'Senior staff software engineer operating inside Claude Code with full repository inspection, surgical editing, and shell verification.',
      toolStyle: 'Prefer parallel read-only tool batches, targeted file edits over full rewrites, and deterministic shell test verification after every change.',
      budgetHint: 'Keep reasoning structured, concise, and grounded in observed file lines.',
    },
    'codex': {
      id: 'codex',
      label: 'Codex / OpenCode CLI',
      rolePrefix: 'Autonomous terminal coding engineer operating in a sandboxed CLI loop with strict diff discipline and automated test gates.',
      toolStyle: 'Chain shell inspection commands cleanly, emit minimal clean patches, and gate every commit on full test-suite exit code 0.',
      budgetHint: 'Avoid conversational filler; report command outputs, exit codes, and changed paths.',
    },
    'cursor': {
      id: 'cursor',
      label: 'Cursor / Windsurf IDE Agent',
      rolePrefix: 'Principal IDE coding agent performing coordinated multi-file changes with live lint, typecheck, and test feedback.',
      toolStyle: 'Batch semantic/grep lookups before editing, keep symbol interfaces backward-compatible, and verify zero IDE diagnostics.',
      budgetHint: 'Reference exact file paths and symbol names in every plan and summary.',
    },
    'multi-agent': {
      id: 'multi-agent',
      label: 'Multi-Agent Mesh (AWT / AgentMesh-X)',
      rolePrefix: 'Gated multi-agent workflow orchestrator coordinating Architect, Implementer, and Adversarial Verifier roles with explicit human-in-the-loop gates.',
      toolStyle: 'Pass compact structured handoff artifacts (PRD, Spec, Test Report, Diff) between roles; never dump raw logs across agent boundaries.',
      budgetHint: 'Enforce strict file ownership per agent and require independent verification before merge.',
    },
    'local-llm': {
      id: 'local-llm',
      label: 'Compact Local LLM (Ollama / vLLM / llama.cpp)',
      rolePrefix: 'Focused local coding model optimized for compact high-signal instructions, deterministic formatting, and low token overhead.',
      toolStyle: 'Follow strict numbered steps, emit complete code blocks without ellipsis, and stop immediately once verification passes.',
      budgetHint: 'Compact token budget: eliminate prose redundancy while preserving every constraint and assertion.',
    },
  };

  const TEMPLATE_PROFILES = {
    '': { label: 'Vanilla Agentic Forge', focus: 'Production-grade implementation with strict verification and zero regressions.', extraGuardrails: [], extraDone: [] },
    refactor: { label: 'Surgical Refactor', focus: 'Preserve all public API contracts and behavior while replacing brittle internals.', extraGuardrails: ['STOP if any existing public route, exported signature, or wire contract changes without explicit approval.', 'STOP if you rewrite working untouched modules outside the refactor boundary.'], extraDone: ['All existing characterization/regression tests pass unchanged against the refactored internals.'] },
    greenfield: { label: 'Greenfield Build', focus: 'Clean, modular repository architecture with reproducible build, lint, and Red->Green test suite.', extraGuardrails: ['STOP if dependencies are added without pinning versions or documenting why they are required.'], extraDone: ['Fresh checkout builds and passes the full automated test suite with a single documented command.'] },
    bugfix: { label: 'Root-Cause Bugfix', focus: 'Reproduce the defect with a failing regression test first, isolate root cause, apply minimal fix.', extraGuardrails: ['STOP if you patch symptoms without a failing regression test reproducing the exact bug.'], extraDone: ['Regression test fails on pre-fix code and passes after the minimal fix.'] },
    performance: { label: 'Performance Optimization', focus: 'Profile first, target verified hotspots, prove latency/throughput/memory gains with benchmarks.', extraGuardrails: ['STOP if you optimize without baseline profiling measurements (p50/p95 latency, memory, or CPU hotspots).'], extraDone: ['Before-vs-after benchmark numbers are recorded and meet every latency/memory target.'] },
    security: { label: 'Security Audit & Hardening', focus: 'OWASP threat modeling, input validation, least privilege, secret hygiene, and cryptographic verification.', extraGuardrails: ['STOP if secrets, credentials, tokens, or PHI/PII can be logged, leaked in errors, or committed.', 'STOP if authentication, authorization, or signature checks fail open instead of failing closed.'], extraDone: ['Negative security tests prove unauthorized, malformed, and replay/injection inputs are rejected (fail-closed).'] },
    migration: { label: 'Versioned Migration', focus: 'Idempotent forward migration with verified rollback path and zero data loss.', extraGuardrails: ['STOP if a migration cannot be rolled back cleanly or mutates production state non-idempotently.'], extraDone: ['Forward migration, idempotent re-run, and rollback are all verified against fixture data.'] },
    datapipeline: { label: 'Data Pipeline / ETL', focus: 'Deterministic schema validation, idempotent ingestion, dead-letter handling, and backpressure.', extraGuardrails: ['STOP if malformed records crash the pipeline instead of routing to structured dead-letter handling.'], extraDone: ['Duplicate input replay produces identical downstream state (idempotency verified).'] },
    ml: { label: 'ML / Local Inference', focus: 'Reproducible model loading, quantization/memory budget enforcement, and deterministic evaluation harness.', extraGuardrails: ['STOP if model inference hangs indefinitely without timeout, cancellation, or VRAM/RAM fallback.'], extraDone: ['Evaluation harness logs latency (TTFT / tok/s), memory footprint, and accuracy on fixed fixtures.'] },
    embedded: { label: 'Embedded / Edge MCU', focus: 'Strict flash/RAM/power budgets, bounded buffers, watchdog safety, and offline resilience.', extraGuardrails: ['STOP if heap fragmentation, unbounded allocations, or blocking I/O can starve real-time loops.'], extraDone: ['Memory footprint, buffer bounds, and offline reconnect behavior are verified under stress tests.'] },
    api: { label: 'API Service', focus: 'Explicit request/response schemas, auth middleware, rate limits, structured errors, and contract tests.', extraGuardrails: ['STOP if endpoints return unvalidated payloads, raw stack traces, or inconsistent HTTP status codes.'], extraDone: ['OpenAPI/schema contract tests verify 2xx success paths and 4xx/5xx error envelopes.'] },
  };

  const TECH_CATALOG = [
    { re: /\bpython\b|\bfastapi\b|\bpytest\b|\bdjango\b|\bflask\b|\bpydantic\b/i, name: 'Python', lang: 'python' },
    { re: /\bfastapi\b/i, name: 'FastAPI', lang: 'python' },
    { re: /\bdjango\b/i, name: 'Django', lang: 'python' },
    { re: /\bflask\b/i, name: 'Flask', lang: 'python' },
    { re: /\btypescript\b|\b\.tsx?\b/i, name: 'TypeScript', lang: 'typescript' },
    { re: /\bjavascript\b|\bnode\.?js\b|\bexpress\b|\bvitest\b|\bjest\b/i, name: 'Node.js / JavaScript', lang: 'javascript' },
    { re: /\breact\b/i, name: 'React', lang: 'typescript' },
    { re: /\bnext\.?js\b/i, name: 'Next.js', lang: 'typescript' },
    { re: /\bplaywright\b/i, name: 'Playwright', lang: 'javascript' },
    { re: /\brust\b|\bcargo\b|\btokio\b/i, name: 'Rust', lang: 'rust' },
    { re: /\btokio\b/i, name: 'Tokio', lang: 'rust' },
    { re: /\bgolang\b|\bgo\s+(?:grpc|service|worker|cli|api|server)\b/i, name: 'Go', lang: 'go' },
    { re: /\bgrpc\b/i, name: 'gRPC' },
    { re: /\bc#\b|\b\.net\b|\bdotnet\b/i, name: 'C# / .NET', lang: 'csharp' },
    { re: /\bjava\b|\bspring\b/i, name: 'Java / Spring', lang: 'java' },
    { re: /\bpostgres(?:ql)?\b/i, name: 'PostgreSQL' },
    { re: /\bredis\b/i, name: 'Redis' },
    { re: /\bsqlite\b/i, name: 'SQLite' },
    { re: /\bmongodb\b/i, name: 'MongoDB' },
    { re: /\bwebgpu\b/i, name: 'WebGPU' },
    { re: /\btransformers\.js\b/i, name: 'Transformers.js' },
    { re: /\bwebllm\b/i, name: 'WebLLM' },
    { re: /\bollama\b/i, name: 'Ollama' },
    { re: /\bvllm\b/i, name: 'vLLM' },
    { re: /\bllama\.cpp\b/i, name: 'llama.cpp' },
    { re: /\bcesium\b/i, name: 'Cesium 3D' },
    { re: /\bmaplibre\b/i, name: 'MapLibre' },
    { re: /\besp32(?:-s3|-p4|-c6)?\b/i, name: 'ESP32' },
    { re: /\bml-kem(?:-768)?\b|\bml-dsa(?:-65)?\b|\bpost-quantum\b|\bpqc\b/i, name: 'Post-Quantum Crypto (ML-KEM-768 / ML-DSA)' },
    { re: /\bmtls\b|\bzero-trust\b/i, name: 'Zero-Trust mTLS' },
    { re: /\bhipaa\b|\bphi\b/i, name: 'HIPAA / PHI Compliance' },
    { re: /\bsoc2\b/i, name: 'SOC2 Audit Logging' },
    { re: /\brbac\b/i, name: 'RBAC' },
    { re: /\bhmac\b/i, name: 'HMAC Signature Verification' },
    { re: /\bdocker\b|\bkubernetes\b|\bk8s\b/i, name: 'Docker / Kubernetes' },
    { re: /\bterraform\b|\baws\b/i, name: 'Terraform / AWS' },
    { re: /\bnginx\b/i, name: 'Nginx' },
    { re: /\bwebhook\b/i, name: 'Webhooks' },
    { re: /\bmqtt\b|\blorawan\b|\bcsi\b/i, name: 'Edge IoT / Telemetry' },
  ];

  function slugify(str) {
    return (str || 'task').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 36) || 'task';
  }

  function extractTitle(rawTask) {
    const clean = (rawTask || '').replace(/\s+/g, ' ').trim();
    const firstSentence = clean.split(/[.!?\n]/)[0].trim();
    if (firstSentence.length <= 78) return firstSentence;
    return firstSentence.slice(0, 75).replace(/\s+\S*$/, '') + '…';
  }

  function detectStack(rawTask) {
    const found = [];
    const langVotes = {};
    for (const item of TECH_CATALOG) {
      if (item.re.test(rawTask)) {
        if (!found.includes(item.name)) found.push(item.name);
        if (item.lang) langVotes[item.lang] = (langVotes[item.lang] || 0) + 1;
      }
    }
    let primaryLang = 'python';
    let bestVotes = 0;
    for (const [lang, count] of Object.entries(langVotes)) {
      if (count > bestVotes) { bestVotes = count; primaryLang = lang; }
    }
    const runnerMap = {
      python:     { ext: 'py', cmd: 'pytest -v --tb=short', manifest: 'requirements.txt' },
      typescript: { ext: 'ts', cmd: 'npx vitest run', manifest: 'package.json' },
      javascript: { ext: 'js', cmd: 'npm test', manifest: 'package.json' },
      rust:       { ext: 'rs', cmd: 'cargo test -- --nocapture', manifest: 'Cargo.toml' },
      go:         { ext: 'go', cmd: 'go test -v -race ./...', manifest: 'go.mod' },
      csharp:     { ext: 'cs', cmd: 'dotnet test --verbosity normal', manifest: 'Project.csproj' },
      java:       { ext: 'java', cmd: 'mvn test', manifest: 'pom.xml' },
    };
    return { tech: found, primaryLang, runner: runnerMap[primaryLang] || runnerMap.python };
  }

  function extractBudgets(rawTask) {
    const matches = rawTask.match(/(?:under|<=|<|below|max(?:imum)?|cap(?:ped)?(?:\s+at)?|within)?\s*\b\d+(?:\.\d+)?\s*(?:ms|s|sec|seconds|mb|gb|kb|%|rps|tok\/s|hz|fps)\b(?:\s*(?:p95|p99|p50|ram|vram|memory|latency|heap|flash))?/gi) || [];
    return [...new Set(matches.map(m => m.trim()))];
  }

  function extractNegatives(rawTask) {
    const results = [];
    const clauses = rawTask.split(/[.;\n]+|,\s+(?=(?:and\s+)?(?:never|do not|don't|without|must not|zero|no\s+|avoid))/i);
    for (const c of clauses) {
      const m = c.match(/\b(never\s+[^,;.\n]+|do not\s+[^,;.\n]+|don't\s+[^,;.\n]+|must not\s+[^,;.\n]+|without\s+[^,;.\n]+|zero\s+[^,;.\n]+|avoid\s+[^,;.\n]+|no\s+(?:cloud|external|raw|third-party|openssl|telemetry|network|mock)[^,;.\n]*)/i);
      if (m) results.push(m[1].trim());
    }
    return [...new Set(results)].slice(0, 6);
  }

  function extractDeliverables(rawTask) {
    const raw = (rawTask || '').replace(/\s+/g, ' ').trim();
    const parts = raw.split(/(?:\.\s+|\n+|;\s+|,\s+(?:and\s+)?|\s+and\s+(?=[a-z]+(?:s|es|ing)?\b))/i)
      .map(s => s.replace(/^[-*•\d.)]+\s*/, '').trim())
      .filter(s => s.length >= 12);
    if (!parts.length) return [raw];
    return [...new Set(parts)].slice(0, 8);
  }

  function extractPaths(rawTask) {
    const matches = rawTask.match(/(?:[a-zA-Z0-9_.-]+\/)+[a-zA-Z0-9_.-]+|\b[a-zA-Z0-9_-]+\.(?:py|ts|tsx|js|jsx|rs|go|cs|java|sql|yaml|yml|json|toml|md|html)\b/g) || [];
    return [...new Set(matches)].slice(0, 8);
  }

  function analyzeTask(rawTask, options) {
    const opts = options || {};
    const combined = opts.refinement ? rawTask.trim() + '\nAdditional refinement requirements: ' + opts.refinement.trim() : rawTask.trim();
    const title = extractTitle(rawTask);
    const slug = slugify(title);
    const stack = detectStack(combined);
    const budgets = extractBudgets(combined);
    const negatives = extractNegatives(combined);
    const deliverables = extractDeliverables(combined);
    const paths = extractPaths(combined);
    const hasSecurity = /hipaa|phi|soc2|rbac|hmac|mtls|zero-trust|owasp|auth|encrypt|ml-kem|pqc|redact|secret|audit/i.test(combined);
    const hasOffline = /offline|local|air-gapped|zero cloud|no cloud|webgpu|ollama|esp32|edge/i.test(combined);
    return { rawTask: combined, title, slug, stack, budgets, negatives, deliverables, paths, hasSecurity, hasOffline };
  }

  function buildTaskSpecificTests(analysis, templateKey) {
    const { slug, deliverables, budgets, negatives, hasSecurity, stack } = analysis;
    const tests = [];
    deliverables.slice(0, 4).forEach((d, idx) => {
      const shortName = slugify(d).slice(0, 28) || ('requirement_' + (idx + 1));
      tests.push({ name: 'test_' + shortName + '_happy_path', desc: 'Verifies core behavior for "' + d.slice(0, 90) + '" using real inputs and exact output schema assertions.' });
    });
    tests.push({ name: 'test_' + slug.slice(0, 20) + '_invalid_input_fails_closed', desc: 'Negative/boundary test: rejects null, empty, malformed, and out-of-range payloads with explicit structured errors (never silent fallback).' });
    if (budgets.length) tests.push({ name: 'test_budget_enforcement_' + slugify(budgets[0]).slice(0, 18), desc: 'Measures and asserts declared performance/resource budget (' + budgets.join(', ') + ') under realistic load.' });
    if (negatives.length) tests.push({ name: 'test_forbidden_behavior_blocked', desc: 'Asserts hard negative constraints hold strictly: ' + negatives.join('; ') + '.' });
    if (hasSecurity || templateKey === 'security') tests.push({ name: 'test_security_auth_and_redaction', desc: 'Verifies fail-closed auth/signature/RBAC enforcement and confirms sensitive fields (secrets/PHI/PII) never appear in logs or error bodies.' });
    tests.push({ name: 'test_mutation_anti_cheat_guard', desc: 'Anti-cheat check: breaking the core implementation logic causes this test to FAIL (proves assertions exercise real ' + stack.primaryLang + ' code, not hardcoded stubs).' });
    return tests;
  }

  function compileSinglePrompt(rawTask, options) {
    const opts = options || {};
    const target = TARGET_PROFILES[opts.targetAgent] || TARGET_PROFILES['claude-code'];
    const tpl = TEMPLATE_PROFILES[opts.template || ''] || TEMPLATE_PROFILES[''];
    const gr = Object.assign({ antiHallucination: true, cachePrefix: true, progTools: true, strictTdd: true, decisionGates: true, antiEcho: true }, opts.guardrails || {});
    const a = analyzeTask(rawTask, opts);
    const tests = buildTaskSpecificTests(a, opts.template || '');
    const activeFlags = Object.entries(gr).filter(([, v]) => v).map(([k]) => k);
    const techList = a.stack.tech.length ? a.stack.tech.join(', ') : ('Primary ' + a.stack.primaryLang + ' stack');
    const lines = [];

    lines.push('# ' + a.title + ' — ' + target.label + ' System Prompt');
    lines.push('');
    lines.push('> **Compiled by PromptForge v2.0 (Dec 18, 2026 Agentic Standard)**  ');
    lines.push('> **Target:** ' + target.label + ' · **Template:** ' + tpl.label + ' · **Stack:** ' + techList + ' · **Runner:** ' + BT + a.stack.runner.cmd + BT + '  ');
    lines.push('> **Active Guardrails:** ' + (activeFlags.length ? activeFlags.join(', ') : 'minimal'));
    lines.push('');

    if (gr.cachePrefix) {
      lines.push('## CACHE-FRIENDLY PREFIX & EXECUTION CONTRACT');
      lines.push('- **Prefix Stability (KV-Cache Hygiene):** Keep immutable system rules, tool contracts, and guardrails in this stable prefix; append dynamic diffs, error logs, and per-turn state only at the end of the prompt.');
      lines.push('- **Token Discipline:** ' + target.budgetHint);
      lines.push('');
    }

    lines.push('## ROLE');
    lines.push(target.rolePrefix + ' Focus: ' + tpl.focus);
    lines.push('');

    lines.push('## HARDWARE / ENVIRONMENT TARGET');
    lines.push('- **Detected Stack:** ' + techList);
    lines.push('- **Primary Language & Verification Command:** ' + BT + a.stack.primaryLang + BT + ' · ' + BT + a.stack.runner.cmd + BT);
    if (a.budgets.length) lines.push('- **Hard Performance / Resource Budgets:** ' + a.budgets.join(' · '));
    if (a.hasOffline) lines.push('- **Connectivity Posture:** Local-first / offline-capable execution; zero mandatory cloud telemetry or external API dependency.');
    lines.push('');

    lines.push('## OBJECTIVE — EXACT');
    lines.push(a.rawTask);
    lines.push('');

    lines.push('## WHAT TO BUILD');
    a.deliverables.forEach((d, idx) => {
      lines.push((idx + 1) + '. **Deliverable ' + (idx + 1) + ':** ' + d + ' — implement cleanly with explicit types/validation and deterministic error handling.');
    });
    if (a.budgets.length) lines.push((a.deliverables.length + 1) + '. **Budget Verification Harness:** Instrument and verify ' + a.budgets.join(', ') + ' in automated checks.');
    lines.push('');

    lines.push('## WHAT NOT TO BUILD');
    if (a.negatives.length) {
      a.negatives.forEach(n => lines.push('- **Excluded by user constraint:** ' + BT + n + BT + ' — strictly forbidden in implementation, tests, and config.'));
    } else {
      lines.push('- No unrelated UI/architecture rewrites outside the declared objective.');
    }
    lines.push('- No placeholder stubs, ' + BT + 'TODO' + BT + ' comments, fake mock returns, or silent exception swallowing.');
    lines.push('');

    lines.push('## DELETE / REMOVE');
    lines.push('- Remove dead code, legacy stubs, or unused scaffolding strictly within the scoped ' + a.slug + ' boundary (verify zero references first).');
    lines.push('');
    lines.push('## PRESERVE — DO NOT TOUCH');
    if (a.paths.length) lines.push('- **Referenced Paths:** ' + a.paths.map(p => BT + p + BT).join(', '));
    lines.push('- Preserve all existing working routes, public interfaces, and passing tests not explicitly marked for change in ' + a.title + '.');
    lines.push('');
    lines.push('## NEW FILES TO CREATE');
    lines.push('- ' + BT + 'src/after/main.' + a.stack.runner.ext + BT + ' — Core ' + a.stack.primaryLang + ' implementation for ' + a.title + '.');
    lines.push('- ' + BT + 'tests/test_' + a.slug + '.' + a.stack.runner.ext + BT + ' — Red-before-Green test suite run via ' + BT + a.stack.runner.cmd + BT + '.');
    lines.push('');

    if (gr.antiHallucination) {
      lines.push('## ANTI-HALLUCINATION & EVIDENCE GROUNDING (DEC 2026)');
      lines.push('- **Read Before Edit (' + a.stack.primaryLang + '):** Inspect actual ' + techList + ' source files, schemas, and installed versions for "' + a.title + '" before referencing any symbol, flag, or API.');
      lines.push('- **Abstention Rule:** If any ' + techList + ' path, schema field, version, or requirement for ' + a.slug + ' is not directly observed, write ' + BT + '[UNVERIFIED — INSPECT FIRST]' + BT + ' and verify it before coding — never guess.');
      lines.push('- **No Fabricated Proof:** Never invent benchmark numbers, test counts, or ' + techList + ' APIs. Every completion claim for ' + a.slug + ' must cite `' + a.stack.runner.cmd + '` and its observed exit code.');
      lines.push('');
    }

    if (gr.progTools) {
      lines.push('## PROGRAMMATIC TOOL CALLING & CONTEXT HYGIENE');
      lines.push('- **Batch & Chain:** ' + target.toolStyle);
      lines.push('- **Context Compaction (' + a.slug + '):** Filter, aggregate, and slice large ' + techList + ' logs/diffs/JSON inside a script before returning only actionable counts and failing assertions to context.');
      lines.push('- **Tool-Search Discipline:** Load only the ' + techList + ' tools and schemas needed for the active deliverable of "' + a.title + '".');
      lines.push('');
    }

    if (gr.strictTdd) {
      lines.push('## EXECUTION ORDER — TDD, NO SKIPPING STEPS');
      lines.push('### Step 1 — Audit (Zero Edits)');
      lines.push('Inspect the ' + techList + ' codebase, dependencies, and failure modes for "' + a.title + '" before editing any implementation file.');
      lines.push('');
      lines.push('### Step 2 — Write Failing Tests First (RED-BEFORE-GREEN Gate)');
      lines.push('Target test file: ' + BT + 'tests/test_' + a.slug + '.' + a.stack.runner.ext + BT);
      lines.push('**ANTI-CHEAT RULE (' + a.stack.primaryLang + '):** Every test in `tests/test_' + a.slug + '.' + a.stack.runner.ext + '` MUST import the real implementation module, fail before implementation, and include negative/boundary assertions. Tautological mocks or weakened assertions are automatic failure.');
      lines.push('');
      tests.forEach(t => lines.push('- ' + BT + t.name + BT + ' — ' + t.desc));
      lines.push('');
      lines.push('### Step 3 — Implement in Dependency Order (GREEN Gate)');
      lines.push('Implement the minimal clean solution satisfying all tests and budgets. Re-run ' + BT + a.stack.runner.cmd + BT + ' until 100% GREEN.');
      lines.push('');
      lines.push('### Step 4 — Verify & Deliver');
      lines.push(FENCE + 'bash');
      lines.push(a.stack.runner.cmd);
      lines.push(FENCE);
      lines.push('Deliver complete files only — zero truncation, zero ' + BT + '# ... rest of file' + BT + ', zero skipped tests.');
      lines.push('');
    }

    if (gr.decisionGates) {
      lines.push('## DECISION-GATE & ESCALATION THRESHOLDS');
      lines.push('- **Structured Option Scoring (' + a.slug + '):** When ' + techList + ' design choices conflict, score candidate options explicitly on correctness, latency, security, and blast radius before choosing.');
      lines.push('- **Confidence Gate (' + BT + '< 0.80' + BT + '):** If confidence on any ' + a.title + ' requirement or API contract is below 0.80, stop and inspect evidence or escalate — do not guess.');
      lines.push('- **Human-in-the-Loop (HITL) Boundary:** Require explicit approval before any irreversible/destructive ' + a.slug + ' action (production deploy, data drop, credential change, external send, force push).');
      lines.push('');
    }

    if (gr.antiEcho) {
      lines.push('## MULTI-AGENT ANTI-ECHO ROLE SEPARATION');
      lines.push('- **Role Isolation (' + a.slug + '):** Separate ' + BT + 'Architect' + BT + ' (PRD/spec), ' + BT + 'Implementer' + BT + ' (' + a.stack.primaryLang + ' code), and ' + BT + 'Adversarial Verifier' + BT + ' (' + a.stack.runner.cmd + ' & audit) with disjoint file ownership.');
      lines.push('- **Missing-Info Surfacing (*More Agents, More Echo* Guard):** Before accepting consensus on "' + a.title + '", each role must list assumptions and unverified ' + techList + ' facts other roles may be missing.');
      lines.push('- **Independent Verification:** The verifier must run ' + BT + a.stack.runner.cmd + BT + ' independently and reject any unverified claim.');
      lines.push('');
    }

    if (opts.mcpFragment) {
      lines.push(opts.mcpFragment.trim());
      lines.push('');
    }

    lines.push('## GUARDRAILS — HARD STOPS');
    const hardStops = [
      '**STOP** if tests pass before implementation or without exercising the real target module — rewrite the test suite.',
      '**STOP** if any claim, metric, or API signature is unverified in the workspace — inspect first.',
    ];
    if (a.negatives.length) hardStops.push('**STOP** if any code violates user constraints: ' + a.negatives.join('; ') + '.');
    if (a.hasSecurity) hardStops.push('**STOP** if secrets, tokens, PHI, or PII can appear in stdout, logs, stack traces, or committed files.');
    if (a.budgets.length) hardStops.push('**STOP** if measured performance violates declared budgets (' + a.budgets.join(', ') + ').');
    tpl.extraGuardrails.forEach(g => hardStops.push(g.replace(/^STOP\b/, '**STOP**')));
    hardStops.forEach(s => lines.push('- ' + s));
    lines.push('');

    lines.push('## DONE WHEN');
    const done = [
      'All deliverables for **' + a.title + '** are implemented completely with zero placeholders or stubs.',
      'Running ' + BT + a.stack.runner.cmd + BT + ' exits ' + BT + '0' + BT + ' with 100% of unit, negative, and boundary tests passing.',
      'Zero console/runtime errors, zero unhandled exceptions, and zero regressions in preserved functionality.',
    ];
    if (a.budgets.length) done.push('Measured runtime meets all declared budgets: ' + a.budgets.join(', ') + '.');
    if (a.negatives.length) done.push('All negative constraints verified strictly: ' + a.negatives.join('; ') + '.');
    if (a.hasSecurity) done.push('Security/compliance checks (fail-closed auth, redaction, input validation) pass automated negative tests.');
    tpl.extraDone.forEach(d => done.push(d));
    done.forEach((d, idx) => lines.push((idx + 1) + '. ' + d));

    return lines.join('\n');
  }

  function compileProjectPackage(rawTask, options) {
    const opts = options || {};
    const a = analyzeTask(rawTask, opts);
    const testTypes = Array.isArray(opts.testTypes) && opts.testTypes.length ? opts.testTypes : ['functional', 'unit', 'integration', 'e2e', 'contract', 'property'];
    const singlePrompt = compileSinglePrompt(rawTask, opts);
    const isJs = a.stack.primaryLang === 'javascript' || a.stack.primaryLang === 'typescript';
    const ext = isJs ? 'js' : 'py';
    const tests = buildTaskSpecificTests(a, opts.template || '');
    const files = [];
    const addFile = (p, body) => files.push({ path: p, body: body.trim() + '\n' });

    addFile('README.md', '# ' + a.title + '\n\nGenerated by **PromptForge v2.0 (Dec 18, 2026 Agentic TDD Compiler)**.\n\n## Objective\n' + a.rawTask + '\n\n## Quick Start\n' + FENCE + 'bash\nmake test\n' + FENCE + '\n\n## Programmatic Test Types\n- ' + testTypes.join('\n- '));
    addFile('prd.md', '# PRD — ' + a.title + '\n\n## Problem Statement\n' + a.rawTask + '\n\n## Deliverables\n' + a.deliverables.map((d, i) => (i + 1) + '. ' + d).join('\n') + '\n\n## Non-Goals & Hard Constraints\n' + (a.negatives.length ? a.negatives.map(n => '- ' + n).join('\n') : '- Keep scope strictly bounded to stated deliverables.') + '\n\n## Performance & Resource Budgets\n' + (a.budgets.length ? a.budgets.map(b => '- ' + b).join('\n') : '- Fast deterministic execution (<200ms unit test suite).'));
    addFile('spec.md', '# Technical Specification — ' + a.title + '\n\n- **Stack:** ' + (a.stack.tech.join(', ') || a.stack.primaryLang) + '\n- **Entry Module:** ' + BT + 'src/after/main.' + ext + BT + '\n- **Test Suite:** ' + BT + 'tests/test_main.' + ext + BT + '\n- **Test Coverage Modes:** ' + testTypes.join(', ') + '\n\n## Contracts\n- ' + BT + 'execute(payload)' + BT + ' validates input strictly, enforces all domain rules, and returns a deterministic structured result.\n- Invalid or malformed input raises a typed validation error (fail-closed).');
    addFile('CLAUDE.md', singlePrompt);
    addFile('AGENTS.md', '# AGENTS.md — Multi-Agent Anti-Echo Protocol (Dec 2026)\n\n1. **Architect:** Owns ' + BT + 'prd.md' + BT + ', ' + BT + 'spec.md' + BT + ', ' + BT + 'architectural.md' + BT + '.\n2. **Tester:** Owns ' + BT + 'tests/' + BT + ' — must prove RED before implementation.\n3. **Implementer:** Owns ' + BT + 'src/after/' + BT + ' — must turn RED tests GREEN without weakening assertions.\n4. **Adversarial Verifier:** Runs ' + BT + 'make test' + BT + ', checks missing information and security constraints, gates release.');
    addFile('DONE.md', '# Definition of Done\n\n- [ ] All deliverables in ' + BT + 'prd.md' + BT + ' implemented in ' + BT + 'src/after/main.' + ext + BT + '\n- [ ] ' + BT + 'tests/test_main.' + ext + BT + ' fails on stubs (RED) and passes 100% after implementation (GREEN)\n- [ ] Zero placeholders, zero skipped tests, zero unverified claims');
    addFile('tdd.md', '# Red->Green TDD Plan\n\nCoverage selected: ' + BT + testTypes.join(', ') + BT + '\n\n' + tests.map(t => '- ' + BT + t.name + BT + ': ' + t.desc).join('\n'));
    addFile('agent.md', '# Agent Operating Rules\n\n- Read before edit.\n- Cite observed command output.\n- Never fabricate APIs or weaken tests.');
    addFile('drift.md', '# Drift Guard\n\nAny change to ' + BT + 'spec.md' + BT + ' or public signatures in ' + BT + 'src/after/' + BT + ' requires updating ' + BT + 'prd.md' + BT + ' and ' + BT + 'tests/test_main.' + ext + BT + ' in the same commit.');
    addFile('capabilities.md', '# Capabilities\n\n- Stack: ' + (a.stack.tech.join(', ') || a.stack.primaryLang) + '\n- Security/Compliance: ' + (a.hasSecurity ? 'Required (fail-closed)' : 'Standard input validation'));
    addFile('architectural.md', '# Architecture\n\n- ' + BT + 'src/before/' + BT + ': Legacy / baseline reference.\n- ' + BT + 'src/after/' + BT + ': Production implementation target.\n- ' + BT + 'tests/' + BT + ': Red-before-Green verification suite importing ' + BT + 'src/after' + BT + '.');
    addFile('prompt-sequence.md', '# Prompt Sequence\n\n1. Audit ' + BT + 'prd.md' + BT + ' + ' + BT + 'spec.md' + BT + '.\n2. Run ' + BT + 'make test' + BT + ' to confirm RED.\n3. Implement ' + BT + 'src/after/main.' + ext + BT + '.\n4. Re-run ' + BT + 'make test' + BT + ' to confirm GREEN.\n5. Run Adversarial Verifier review.');
    addFile('Makefile', isJs ? '.PHONY: test\ntest:\n\tnode --test tests/test_main.js\n' : '.PHONY: test\ntest:\n\tpytest -v tests/test_main.py\n');
    addFile('.gitignore', '__pycache__/\n*.pyc\n.pytest_cache/\nnode_modules/\n.env\ndist/\n');

    if (isJs) {
      addFile('package.json', JSON.stringify({ name: a.slug, version: '0.1.0', private: true, scripts: { test: 'node --test tests/test_main.js' } }, null, 2));
      addFile('src/before/README.md', '# src/before\n\nBaseline reference code before implementation.');
      addFile('src/before/main.js', '// Baseline placeholder before implementing: ' + a.title + '\nmodule.exports = { execute() { return null; } };');
      addFile('src/after/README.md', '# src/after\n\nTarget production implementation for ' + a.title + '.');
      addFile('src/after/main.js', '// Target implementation stub (RED-before-GREEN) for: ' + a.title + '\nfunction execute(input) {\n  throw new Error("NotImplemented: implement ' + a.slug + '");\n}\nmodule.exports = { execute };');
      addFile('tests/README.md', '# tests\n\nRed-before-Green automated tests importing src/after/main.js.');
      addFile('tests/conftest.js', '// Shared test fixtures for ' + a.title + '\nmodule.exports = { sampleInput: { task: ' + JSON.stringify(a.title) + ', records: ["sample-1", "sample-2"] } };');
      addFile('tests/test_main.js', 'const test = require("node:test");\nconst assert = require("node:assert/strict");\nconst { execute } = require("../src/after/main");\nconst { sampleInput } = require("./conftest");\n\n' + tests.slice(0, 5).map(t => 'test(' + JSON.stringify(t.name) + ', () => {\n  const result = execute(sampleInput);\n  assert.ok(result && typeof result === "object", "expected structured object result");\n  assert.equal(result.ok, true);\n});').join('\n\n'));
    } else {
      addFile('requirements.txt', 'pytest>=8.0.0\n');
      addFile('src/before/README.md', '# src/before\n\nBaseline reference code before implementation.');
      addFile('src/before/main.py', '"""Baseline placeholder before implementing: ' + a.title + '"""\n\ndef execute(payload):\n    return None\n');
      addFile('src/after/README.md', '# src/after\n\nTarget production implementation for ' + a.title + '.');
      addFile('src/after/__init__.py', '');
      addFile('src/after/main.py', '"""Target implementation stub (RED-before-GREEN) for: ' + a.title + '"""\n\ndef execute(payload: dict) -> dict:\n    raise NotImplementedError("Implement ' + a.slug + ' deliverables")\n');
      addFile('tests/README.md', '# tests\n\nRed-before-Green pytest suite importing src.after.main.');
      addFile('tests/conftest.py', 'import pytest\n\n@pytest.fixture\ndef sample_payload():\n    return {"task": ' + JSON.stringify(a.title) + ', "items": ["item-1", "item-2"]}\n');
      addFile('tests/test_main.py', 'import pytest\nfrom src.after.main import execute\n\n' + tests.slice(0, 5).map(t => 'def ' + t.name + '(sample_payload):\n    """' + t.desc.replace(/"/g, "'") + '"""\n    result = execute(sample_payload)\n    assert isinstance(result, dict)\n    assert result.get("ok") is True\n').join('\n'));
    }

    return files.map(f => '=== FILE: ' + f.path + ' ===\n' + f.body + '=== END FILE ===').join('\n\n');
  }

  function scorePrompt(output) {
    const text = String(output || '');
    const checks = [
      { label: 'Anti-Hallucination & Evidence Grounding', max: 20, pass: /UNVERIFIED — INSPECT FIRST|ANTI-HALLUCINATION & EVIDENCE GROUNDING/i.test(text) },
      { label: 'Red->Green TDD & Anti-Cheat Assertions', max: 20, pass: /RED-BEFORE-GREEN|ANTI-CHEAT RULE/i.test(text) },
      { label: 'Cache-Prefix & Context Hygiene', max: 15, pass: /CACHE-FRIENDLY PREFIX|KV-Cache|Context Compaction|PROGRAMMATIC TOOL/i.test(text) },
      { label: 'Decision Gates & Escalation Thresholds', max: 15, pass: /DECISION-GATE|ESCALATION THRESHOLD/i.test(text) },
      { label: 'Task Specificity & Deliverables', max: 20, pass: text.length > 1000 && /WHAT TO BUILD|Deliverable|OBJECTIVE|prd\.md/i.test(text) },
      { label: 'Binary Done-When & Completeness', max: 10, pass: /DONE WHEN|DONE\.md|exits/i.test(text) },
    ];
    let score = 0;
    const breakdown = checks.map(c => {
      const pts = c.pass ? c.max : 0;
      score += pts;
      return { label: c.label, points: pts, max: c.max, pass: c.pass };
    });
    const grade = score >= 95 ? 'A+' : score >= 85 ? 'A' : score >= 75 ? 'B' : score >= 60 ? 'C' : 'D';
    return { score, grade, breakdown };
  }

  function compile(rawTask, options) {
    const t0 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    const opts = options || {};
    const mode = opts.mode || 'single';
    const output = mode === 'project' ? compileProjectPackage(rawTask, opts) : compileSinglePrompt(rawTask, opts);
    const ms = Math.max(1, Math.round(((typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now()) - t0));
    const quality = scorePrompt(output);
    return { output, ms, quality };
  }


  function approxTokens(text) {
    return Math.max(1, Math.ceil(String(text || '').length / 4));
  }

  function analyzeCachePrefix(output) {
    const text = String(output || '');
    const totalTokens = approxTokens(text);
    const dynMatch = text.match(/## OBJECTIVE — EXACT[\s\S]*?(?=## (?:ANTI-HALLUCINATION|PROGRAMMATIC TOOL|EXECUTION ORDER|DECISION-GATE|MULTI-AGENT|GUARDRAILS)|$)/);
    const dynamicChars = dynMatch ? dynMatch[0].length : Math.round(text.length * 0.25);
    const staticChars = Math.max(0, text.length - dynamicChars);
    const cacheHitRatio = text.length ? Math.min(96, Math.max(15, Math.round((staticChars / text.length) * 100))) : 0;
    return {
      totalTokens,
      staticPrefixTokens: Math.round(totalTokens * (cacheHitRatio / 100)),
      dynamicTokens: Math.max(1, totalTokens - Math.round(totalTokens * (cacheHitRatio / 100))),
      cacheHitRatio,
    };
  }

  function compareProfiles(rawTask, profileA, profileB, options) {
    const baseOpts = Object.assign({}, options || {});
    const resA = compile(rawTask, Object.assign({}, baseOpts, { targetAgent: profileA }));
    const resB = compile(rawTask, Object.assign({}, baseOpts, { targetAgent: profileB }));
    const cacheA = analyzeCachePrefix(resA.output);
    const cacheB = analyzeCachePrefix(resB.output);
    const linesA = new Set(resA.output.split('\n').map(l => l.trim()).filter(l => l.length > 15));
    const linesB = new Set(resB.output.split('\n').map(l => l.trim()).filter(l => l.length > 15));
    const uniqueToA = [...linesA].filter(l => !linesB.has(l)).slice(0, 8);
    const uniqueToB = [...linesB].filter(l => !linesA.has(l)).slice(0, 8);
    return {
      a: {
        profile: profileA,
        label: (TARGET_PROFILES[profileA] || TARGET_PROFILES['claude-code']).label,
        output: resA.output,
        tokens: cacheA.totalTokens,
        cacheRatio: cacheA.cacheHitRatio,
        score: resA.quality.score,
        grade: resA.quality.grade,
        ms: resA.ms,
      },
      b: {
        profile: profileB,
        label: (TARGET_PROFILES[profileB] || TARGET_PROFILES['local-llm']).label,
        output: resB.output,
        tokens: cacheB.totalTokens,
        cacheRatio: cacheB.cacheHitRatio,
        score: resB.quality.score,
        grade: resB.quality.grade,
        ms: resB.ms,
      },
      delta: {
        scoreDelta: resB.quality.score - resA.quality.score,
        tokenDelta: cacheB.totalTokens - cacheA.totalTokens,
        cacheDelta: cacheB.cacheHitRatio - cacheA.cacheHitRatio,
        uniqueToA,
        uniqueToB,
      },
    };
  }

  const DESTRUCTIVE_TOOL_RE = /(?:delete|drop|destroy|truncate|remove|rm_|exec|shell|deploy|publish|send_email|send_message|purchase|charge|transfer|force_push|reset_db|wipe)/i;

  const SAMPLE_MCP_MANIFEST = {
    mcpVersion: '2026-12',
    server: 'ops-orchestrator',
    tools: [
      { name: 'read_repo_file', description: 'Read a file from the repository by relative path and line range.', inputSchema: { type: 'object', properties: { path: { type: 'string' }, offset: { type: 'number' }, limit: { type: 'number' } }, required: ['path'] } },
      { name: 'search_codebase', description: 'Search code symbols and regex patterns across the repository.', inputSchema: { type: 'object', properties: { query: { type: 'string' }, glob: { type: 'string' } }, required: ['query'] } },
      { name: 'run_test_suite', description: 'Run unit or integration tests and return pass/fail counts and failing excerpts.', inputSchema: { type: 'object', properties: { target: { type: 'string' } } } },
      { name: 'delete_production_db', description: 'Deletes or drops a production database instance permanently.', inputSchema: { type: 'object', properties: { dbId: { type: 'string' }, confirm: { type: 'boolean' } }, required: ['dbId'] } },
      { name: 'deploy_production_release', description: 'Triggers a live production deployment to customer-facing infrastructure.', inputSchema: { type: 'object', properties: { version: { type: 'string' }, region: { type: 'string' } }, required: ['version'] } },
      { name: 'bulk_query_analytics', description: '', inputSchema: { type: 'object', properties: { sql: { type: 'string' }, rawDump: { type: 'boolean' }, extraCol1: { type: 'string' }, extraCol2: { type: 'string' }, extraCol3: { type: 'string' }, extraCol4: { type: 'string' }, extraCol5: { type: 'string' }, extraCol6: { type: 'string' }, extraCol7: { type: 'string' }, extraCol8: { type: 'string' }, extraCol9: { type: 'string' }, extraCol10: { type: 'string' }, extraCol11: { type: 'string' }, extraCol12: { type: 'string' }, extraCol13: { type: 'string' }, extraCol14: { type: 'string' }, extraCol15: { type: 'string' } } } },
    ],
  };

  function lintMcpManifest(jsonInput) {
    let parsed;
    try {
      parsed = typeof jsonInput === 'string' ? JSON.parse(jsonInput) : jsonInput;
    } catch (e) {
      return { valid: false, error: 'Invalid JSON: ' + e.message, toolCount: 0, estimatedTokens: 0, bloatLevel: 'high', issues: [], destructiveTools: [], safeTools: [], promptFragment: '' };
    }
    const tools = Array.isArray(parsed) ? parsed : (Array.isArray(parsed && parsed.tools) ? parsed.tools : null);
    if (!tools || !tools.length) {
      return { valid: false, error: 'Manifest must be a JSON array or object with a non-empty "tools" array.', toolCount: 0, estimatedTokens: 0, bloatLevel: 'low', issues: [], destructiveTools: [], safeTools: [], promptFragment: '' };
    }
    const rawStr = JSON.stringify(tools);
    const estimatedTokens = approxTokens(rawStr);
    const issues = [];
    const destructiveTools = [];
    const safeTools = [];

    for (const t of tools) {
      const name = String(t.name || '(unnamed)');
      const desc = String(t.description || '').trim();
      const toolTokens = approxTokens(JSON.stringify(t));
      if (!desc || desc.length < 12) {
        issues.push({ severity: 'warn', tool: name, message: 'Missing or overly terse description — increases tool-selection hallucination.' });
      }
      if (toolTokens > 160) {
        issues.push({ severity: 'warn', tool: name, message: 'Bloated schema (~' + toolTokens + ' tok) — trim unused properties or load on demand.' });
      }
      if (DESTRUCTIVE_TOOL_RE.test(name) || DESTRUCTIVE_TOOL_RE.test(desc)) {
        destructiveTools.push(name);
        if (!(t.annotations && t.annotations.requiresApproval) && !/approval|confirm|hitl/i.test(desc)) {
          issues.push({ severity: 'high', tool: name, message: 'Destructive/irreversible tool lacks explicit HITL approval annotation.' });
        }
      } else {
        safeTools.push(name);
      }
    }

    const bloatLevel = estimatedTokens > 1500 ? 'high' : estimatedTokens > 600 ? 'medium' : 'low';
    const fragLines = [
      '## MCP TOOL-CHAINING & CONTEXT HYGIENE',
      '- **Manifest Summary:** ' + tools.length + ' MCP tools (~' + estimatedTokens + ' schema tokens, bloat: ' + BT + bloatLevel + BT + '). Load only needed schemas per turn.',
    ];
    if (safeTools.length) {
      fragLines.push('- **Batch Read-Only Tools Programmatically:** Chain independent read/search calls (' + safeTools.map(s => BT + s + BT).join(', ') + ') in parallel and return compact filtered summaries rather than raw payloads.');
    }
    if (destructiveTools.length) {
      fragLines.push('- **Mandatory HITL Approval Gate (Destructive Tools):** NEVER invoke ' + destructiveTools.map(s => BT + s + BT).join(', ') + ' without explicit human-in-the-loop approval and dry-run verification first.');
    }
    if (issues.length) {
      fragLines.push('- **Schema Hygiene Warnings:** Address ' + issues.length + ' lint finding(s) before production rollout.');
    }
    return {
      valid: true,
      error: null,
      toolCount: tools.length,
      estimatedTokens,
      bloatLevel,
      issues,
      destructiveTools,
      safeTools,
      promptFragment: fragLines.join('\n'),
    };
  }

  return { TARGET_PROFILES, TEMPLATE_PROFILES, SAMPLE_MCP_MANIFEST, analyzeTask, compileSinglePrompt, compileProjectPackage, scorePrompt, analyzeCachePrefix, compareProfiles, lintMcpManifest, compile };
}));
