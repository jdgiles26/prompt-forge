(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.PFAnalyzer = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const STACK_RULES = [
    { name: 'TypeScript', re: /\b(typescript|\.tsx?|ts-node)\b/i, lang: 'TypeScript', runtime: 'Node.js 20+', runner: 'vitest' },
    { name: 'JavaScript', re: /\b(javascript|node\.?js|express|fastify|next\.?js|react|vue|svelte|\.mjs|\.jsx?)\b/i, lang: 'JavaScript', runtime: 'Node.js 20+', runner: 'vitest' },
    { name: 'React', re: /\b(react|next\.?js|jsx|tsx)\b/i, lang: 'TypeScript', runtime: 'Browser / Node.js 20+', runner: 'playwright' },
    { name: 'Fastify', re: /\bfastify\b/i, lang: 'TypeScript', runtime: 'Node.js 20+', runner: 'vitest' },
    { name: 'Express', re: /\bexpress\b/i, lang: 'TypeScript', runtime: 'Node.js 20+', runner: 'vitest' },
    { name: 'Python', re: /\b(python|fastapi|django|flask|pytest|pydantic|\.py)\b/i, lang: 'Python', runtime: 'Python 3.12', runner: 'pytest' },
    { name: 'Rust', re: /\b(rust|cargo|tokio|axum|actix|\.rs)\b/i, lang: 'Rust', runtime: 'Rust 1.82+', runner: 'cargo test' },
    { name: 'Go', re: /\b(golang|\bgo\b|grpc|gin|fiber|sqlc|go test|\.go)\b/i, lang: 'Go', runtime: 'Go 1.23+', runner: 'go test ./...' },
    { name: 'PostgreSQL', re: /\b(postgres|postgresql|psql|pg|sql)\b/i },
    { name: 'Redis', re: /\bredis\b/i },
    { name: 'SQLite', re: /\bsqlite\b/i },
    { name: 'MongoDB', re: /\bmongo(db)?\b/i },
    { name: 'Docker', re: /\b(docker|dockerfile|container|compose)\b/i },
    { name: 'Kubernetes', re: /\b(kubernetes|k8s|helm|argo)\b/i },
    { name: 'WebGPU', re: /\b(webgpu|webllm|wasm|onnx|transformers\.js)\b/i },
    { name: 'Ollama', re: /\bollama\b/i },
    { name: 'Tailwind CSS', re: /\btailwind\b/i },
    { name: 'HTML/CSS', re: /\b(html|css|dom|browser|spa)\b/i },
  ];

  const RUNNER_RULES = [
    { name: 'playwright', re: /\bplaywright\b/i },
    { name: 'vitest', re: /\bvitest\b/i },
    { name: 'jest', re: /\bjest\b/i },
    { name: 'pytest', re: /\bpytest\b/i },
    { name: 'cargo test', re: /\bcargo\s+test\b/i },
    { name: 'go test', re: /\bgo\s+test\b/i },
    { name: 'node --test', re: /\bnode\s+--test\b/i },
  ];

  const UI_RE = /\b(react|next\.?js|vue|svelte|html|css|tailwind|dashboard|web\s+ui|frontend|front-end|browser\s+ui|responsive|viewport|kanban|component|landing\s+page|form\s+ui|playwright|gui)\b/i;
  const VAGUE_VERBS_RE = /\b(make|build\s+something|improve|optimize|handle|nice|good|fast|clean|better|stuff|things|etc\.?|various|somehow|properly|seamlessly|robust)\b/gi;

  const RISK_RULES = [
    { id: 'db_migration', label: 'Database schema migration / DDL', re: /\b(migrat(e|ion)|schema|ddl|alter\s+table|drop\s+table|postgres|sql|database)\b/i },
    { id: 'auth_secrets', label: 'Authentication / authorization / secrets', re: /\b(auth|oauth|jwt|rbac|password|secret|token|credential|tls|encrypt|kms)\b/i },
    { id: 'payments', label: 'Payments / billing / financial mutations', re: /\b(payment|stripe|billing|invoice|charge|refund|pan|credit\s+card|ledger)\b/i },
    { id: 'destructive_ops', label: 'Destructive delete / overwrite / rollback surface', re: /\b(delete|drop|purge|truncate|destroy|rm\s+-rf|overwrite|wipe)\b/i },
    { id: 'external_network', label: 'External network / webhook / third-party API writes', re: /\b(webhook|third-party|external\s+api|smtp|email|slack|deploy|publish)\b/i },
  ];

  function stripFillPlaceholders(text) {
    return String(text || '')
      .split(/\r?\n/)
      .map(line => {
        const stripped = line.replace(/\[FILL:[^\]]*\]/gi, '').trim();
        // If a line was just a label + [FILL: ...] (e.g. "Non-goals: [FILL: ...]"), drop the empty label so it cannot game the linter!
        if (/\[FILL:[^\]]*\]/i.test(line) && /^[A-Za-z0-9 &/_-]{1,40}:\s*\.?$/.test(stripped)) return '';
        return line.replace(/\[FILL:[^\]]*\]/gi, '');
      })
      .join('\n');
  }

  function countFillPlaceholders(text) {
    const m = String(text || '').match(/\[FILL:[^\]]*\]/gi);
    return m ? m.length : 0;
  }

  function estimateTokens(text) {
    if (!text) return 0;
    const s = String(text);
    const words = (s.match(/[A-Za-z0-9_]+/g) || []).length;
    const punct = (s.match(/[^A-Za-z0-9_\s]/g) || []).length;
    const charEst = Math.ceil(s.length / 3.85);
    const structEst = Math.ceil(words * 1.28 + punct * 0.52);
    return Math.max(1, Math.round(charEst * 0.55 + structEst * 0.45));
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

  function slugify(text) {
    const cleaned = stripFillPlaceholders(text)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 42);
    return cleaned || 'promptforge-project';
  }

  function extractTitle(text) {
    const clean = stripFillPlaceholders(text).trim();
    if (!clean) return 'Untitled Agentic Task';
    const firstLine = clean.split(/\r?\n/)[0].trim();
    return firstLine.length > 88 ? firstLine.slice(0, 85) + '...' : firstLine;
  }

  function analyzeTask(rawText) {
    const raw = String(rawText || '');
    const clean = stripFillPlaceholders(raw);
    const trimmed = clean.trim();

    const stack = [];
    let language = null;
    let runtime = null;
    let testRunner = null;

    for (const rule of STACK_RULES) {
      if (rule.re.test(trimmed)) {
        stack.push(rule.name);
        if (!language && rule.lang) language = rule.lang;
        if (!runtime && rule.runtime) runtime = rule.runtime;
        if (!testRunner && rule.runner) testRunner = rule.runner;
      }
    }
    for (const rr of RUNNER_RULES) {
      if (rr.re.test(trimmed)) {
        testRunner = rr.name;
        break;
      }
    }

    const pathMatches = trimmed.match(/(?:[a-zA-Z0-9_.-]+\/)+[a-zA-Z0-9_.*-]+(?:\.[a-zA-Z0-9]+)?|\b[a-zA-Z0-9_-]+\.(?:ts|tsx|js|jsx|mjs|cjs|py|rs|go|sql|json|yaml|yml|html|css|md|sh)\b/g) || [];
    const paths = Array.from(new Set(pathMatches)).slice(0, 20);
    const routeMatches = trimmed.match(/\b(?:GET|POST|PUT|PATCH|DELETE)\s+\/[a-zA-Z0-9_/:.-]+/g) || [];
    const deliverables = Array.from(new Set([...paths, ...routeMatches]));

    const budgetMatches = trimmed.match(/(?:<=?|>=?|<|>)\s*\d+(?:\.\d+)?\s*(?:ms|s|sec|mb|gb|kb|%|px|tok|tokens|rps|qps|connections?)|\b\d+(?:\.\d+)?\s*(?:ms|mb|gb|kb|px|%)\b/gi) || [];
    const budgets = Array.from(new Set(budgetMatches.map(b => b.trim())));

    const negLines = [];
    const sentences = trimmed.split(/(?:\r?\n|(?<=[.!?])\s+)/);
    for (const sent of sentences) {
      const s = sent.trim();
      if (!s) continue;
      if (/\b(must\s+not|do\s+not|don't|never|forbid|forbidden|prohibit|non-goal|out\s+of\s+scope|without\s+|no\s+(?:external|raw|plaintext|eval|graphql|saas|global))\b/i.test(s)) {
        negLines.push(s);
      }
    }

    const riskSurface = [];
    for (const r of RISK_RULES) {
      if (r.re.test(trimmed)) riskSurface.push({ id: r.id, label: r.label });
    }

    const vagueMatches = trimmed.match(VAGUE_VERBS_RE) || [];
    const vagueVerbs = Array.from(new Set(vagueMatches.map(v => v.toLowerCase())));

    const hasAcceptanceCriteria = /\b(acceptance\s+criteria|returns?\s+[1-5]\d{2}|pass(es)?|assert|verify|verified|test(s|ing)?|p95|p99|coverage|exit\s+code|status\s+[1-5]\d{2}|100%|vitest|pytest|playwright|cargo\s+test|go\s+test)\b/i.test(trimmed);
    const hasFailureModes = /\b(failure\s+mode|error|timeout|backoff|retry|fallback|rollback|400|401|403|404|409|429|500|503|invalid|corrupt|offline|abort|bounds?|limit|quota|rate\s*limit|pool|overflow)\b/i.test(trimmed);
    const hasNonGoals = negLines.length > 0;
    const isUiTask = UI_RE.test(trimmed);

    const words = (trimmed.match(/[A-Za-z0-9_]+/g) || []).length;
    const lines = trimmed ? trimmed.split(/\r?\n/).length : 0;

    return {
      raw,
      clean,
      trimmed,
      title: extractTitle(raw),
      slug: slugify(raw),
      stack,
      language: language || 'TypeScript',
      runtime: runtime || 'Node.js 20+',
      testRunner: testRunner || (language === 'Python' ? 'pytest' : language === 'Rust' ? 'cargo test' : language === 'Go' ? 'go test ./...' : 'vitest'),
      hasExplicitStack: stack.length > 0,
      deliverables,
      paths,
      budgets,
      negativeConstraints: negLines,
      riskSurface,
      isUiTask,
      vagueVerbs,
      fillPlaceholders: countFillPlaceholders(raw),
      hasAcceptanceCriteria,
      hasFailureModes,
      hasNonGoals,
      words,
      lines,
    };
  }

  return {
    analyzeTask,
    stripFillPlaceholders,
    countFillPlaceholders,
    estimateTokens,
    fnv1aHex8,
    slugify,
  };
}));
