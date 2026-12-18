(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./pf-analyzer.js'));
  } else {
    root.PFLinter = factory(root.PFAnalyzer);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (PFAnalyzer) {
  'use strict';

  function lintSpec(rawTask, precomputedAnalysis) {
    const raw = typeof rawTask === 'string' ? rawTask : '';
    const a = precomputedAnalysis || PFAnalyzer.analyzeTask(raw);
    const s = a.stripped || '';

    const rules = [];
    const issues = [];
    const patches = [];

    const hasStack = a.stack.length > 0;
    rules.push({ id: 'stack', label: 'Target Stack & Runtime', max: 15, earned: hasStack ? 15 : 0, pass: hasStack });
    if (!hasStack) {
      issues.push({ id: 'stack', severity: 'error', message: 'Missing concrete target stack/language (e.g., TypeScript/Node, Python/FastAPI, Rust).' });
      patches.push({
        id: 'patch-stack',
        rule: 'stack',
        label: '+ Target Stack',
        snippet: 'Stack: [FILL: language + framework + runtime, e.g. TypeScript + Node.js 22 + PostgreSQL].',
      });
    }

    const hasDeliverables = a.deliverables.length > 0 || /\b(endpoint|schema|cli\s+command|module|component|route|table|migration|package|parser|scheduler|dashboard|webhook|worker|server)\b/i.test(s);
    rules.push({ id: 'deliverables', label: 'Explicit Deliverables', max: 15, earned: hasDeliverables ? 15 : 0, pass: hasDeliverables });
    if (!hasDeliverables) {
      issues.push({ id: 'deliverables', severity: 'error', message: 'No concrete deliverables, file paths, or interfaces specified.' });
      patches.push({
        id: 'patch-deliverables',
        rule: 'deliverables',
        label: '+ Deliverables',
        snippet: 'Deliverables: [FILL: exact files/endpoints, e.g. src/index.ts, tests/index.test.ts].',
      });
    }

    const hasBudgets = a.budgets.length > 0;
    rules.push({ id: 'budgets', label: 'Measurable Budgets', max: 15, earned: hasBudgets ? 15 : 0, pass: hasBudgets });
    if (!hasBudgets) {
      issues.push({ id: 'budgets', severity: 'warn', message: 'No numeric latency, memory, size, or coverage budget stated.' });
      patches.push({
        id: 'patch-budgets',
        rule: 'budgets',
        label: '+ Performance Budget',
        snippet: 'Performance budget: [FILL: e.g. p95 latency < 50ms, memory < 256MB].',
      });
    }

    const hasFailureModes = /\b(error|fail(ure|s)?|timeout|retry|fallback|invalid|corrupt|4\d\d|5\d\d|http\s*[45]\d\d|rate\s*limit|exception|edge\s*case|reject|backoff)\b/i.test(s);
    rules.push({ id: 'failureModes', label: 'Failure Modes & Recovery', max: 15, earned: hasFailureModes ? 15 : 0, pass: hasFailureModes });
    if (!hasFailureModes) {
      issues.push({ id: 'failureModes', severity: 'warn', message: 'No failure modes, error status codes, or retry/recovery behavior defined.' });
      patches.push({
        id: 'patch-failures',
        rule: 'failureModes',
        label: '+ Error Handling',
        snippet: 'Error handling: [FILL: e.g. return HTTP 400 on invalid input, retry transient failures 3x].',
      });
    }

    const hasAcceptance = /\b(acceptance\s+criteria|exit(s)?\s*0|vitest|pytest|cargo\s+test|go\s+test|playwright|coverage|curl|assert|returns?\s+200|pass(es|ing)?\s+tests|tdd)\b/i.test(s);
    rules.push({ id: 'acceptance', label: 'Binary Acceptance Criteria', max: 15, earned: hasAcceptance ? 15 : 0, pass: hasAcceptance });
    if (!hasAcceptance) {
      issues.push({ id: 'acceptance', severity: 'error', message: 'No binary pass/fail acceptance criteria or test command specified.' });
      patches.push({
        id: 'patch-acceptance',
        rule: 'acceptance',
        label: '+ Acceptance Criteria',
        snippet: 'Acceptance criteria: ' + a.testRunner + ' exits 0 with [FILL: specific pass assertions].',
      });
    }

    const hasNonGoals = a.negativeConstraints.length > 0;
    rules.push({ id: 'nonGoals', label: 'Non-Goals & Boundaries', max: 10, earned: hasNonGoals ? 10 : 0, pass: hasNonGoals });
    if (!hasNonGoals) {
      issues.push({ id: 'nonGoals', severity: 'info', message: 'No explicit non-goals or negative constraints ("do not / never / without").' });
      patches.push({
        id: 'patch-nongoals',
        rule: 'nonGoals',
        label: '+ Non-Goals',
        snippet: 'Non-goals: do not [FILL: excluded scope or forbidden dependencies].',
      });
    }

    const vagueDensity = a.wordCount > 0 ? a.vagueVerbs.length / Math.max(a.wordCount, 1) : 1;
    const hasSpecificity = a.wordCount >= 12 && vagueDensity < 0.15;
    rules.push({ id: 'specificity', label: 'Low Ambiguity', max: 10, earned: hasSpecificity ? 10 : 0, pass: hasSpecificity });
    if (!hasSpecificity) {
      issues.push({
        id: 'specificity',
        severity: 'warn',
        message: a.wordCount < 12
          ? 'Input is too brief (' + a.wordCount + ' words) — expand concrete requirements.'
          : 'High vague-word density (' + a.vagueVerbs.join(', ') + ') — replace with measurable nouns/verbs.',
      });
    }

    const hasNoFills = a.unresolvedFills.length === 0;
    rules.push({ id: 'noUnresolvedFills', label: 'No Unresolved [FILL:] Slots', max: 5, earned: hasNoFills ? 5 : 0, pass: hasNoFills });
    if (!hasNoFills) {
      issues.push({
        id: 'noUnresolvedFills',
        severity: 'error',
        message: a.unresolvedFills.length + ' unresolved [FILL: ...] placeholder(s) — replace with real values (0 pts until filled).',
      });
    }

    const score = rules.reduce((acc, r) => acc + r.earned, 0);
    const grade = score >= 90 ? 'A' : score >= 75 ? 'B' : score >= 55 ? 'C' : score >= 35 ? 'D' : 'F';

    return {
      score,
      grade,
      rules,
      issues,
      patches,
      unresolvedFillCount: a.unresolvedFills.length,
    };
  }

  function applyPatch(rawTask, patch) {
    const base = typeof rawTask === 'string' ? rawTask.trimEnd() : '';
    if (!patch || !patch.snippet) return base;
    if (base.includes(patch.snippet)) return base;
    return base ? base + '\n' + patch.snippet : patch.snippet;
  }

  return { lintSpec, applyPatch };
});
