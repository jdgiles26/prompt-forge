(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.PFAnalyzer = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const LANG_RULES = [
    ['TypeScript', /\b(typescript|\.tsx?|\bts\b|tsconfig)\b/i],
    ['JavaScript', /\b(javascript|node\.?js|\.m?js\b|commonjs|esm)\b/i],
    ['Python', /\b(python|py3?|\.py\b|fastapi|flask|django|pytest|pydantic)\b/i],
    ['Rust', /\b(rust|cargo|\.rs\b|actix|tokio|axum)\b/i],
    ['Go', /\b(golang|\bgo\b|\.go\b|goroutine|grpc)\b/i],
    ['C#', /\b(c#|csharp|\.net|dotnet|aspnet)\b/i],
    ['Java', /\b(java\b|spring|maven|gradle|\.java\b)\b/i],
    ['SQL', /\b(sql|postgres|postgresql|sqlite|mysql|mariadb)\b/i],
    ['HTML/CSS', /\b(html5?|css3?|tailwind|sass|scss)\b/i],
  ];

  const FRAMEWORK_RULES = [
    ['React', /\breact\b/i],
    ['Next.js', /\bnext\.?js\b/i],
    ['Vue', /\bvue(\.?js)?\b/i],
    ['Svelte', /\bsvelte(kit)?\b/i],
    ['Express', /\bexpress(\.?js)?\b/i],
    ['FastAPI', /\bfastapi\b/i],
    ['Flask', /\bflask\b/i],
    ['Django', /\bdjango\b/i],
    ['Actix', /\bactix\b/i],
    ['Tailwind', /\btailwind\b/i],
    ['PostgreSQL', /\bpostgres(ql)?\b/i],
    ['SQLite', /\bsqlite\b/i],
    ['MongoDB', /\bmongo(db)?\b/i],
    ['Redis', /\bredis\b/i],
    ['Stripe', /\bstripe\b/i],
    ['Playwright', /\bplaywright\b/i],
    ['Docker', /\bdocker\b/i],
    ['Kubernetes', /\b(kubernetes|k8s)\b/i],
    ['Terraform', /\bterraform\b/i],
    ['WebGPU', /\bwebgpu\b/i],
    ['gRPC', /\bgrpc\b/i],
    ['GraphQL', /\bgraphql\b/i],
  ];

  const RISK_RULES = [
    ['auth-iam', /\b(auth|authentication|authorization|oauth|jwt|rbac|iam|login|session|password|sso|clerk)\b/i],
    ['db-migration', /\b(migrat(e|ion)|alter\s+table|schema\s+change|drop\s+column|postgres|database\s+migration)\b/i],
    ['payments', /\b(payment|stripe|billing|invoice|checkout|charge|refund|pci|subscription)\b/i],
    ['destructive-delete', /\b(delete|purge|destroy|wipe|truncate|drop\s+table|rm\s+-rf|irreversible)\b/i],
    ['external-network', /\b(webhook|external\s+api|third-?party\s+api|smtp|send\s+email|post\s+to|outbound)\b/i],
    ['phi-hipaa', /\b(hipaa|phi|pii|patient|ehr|medical\s+record|audit\s+log|gdpr|soc2)\b/i],
  ];

  const VAGUE_RE = /\b(make|something|stuff|things|nice|good|cool|better|etc\.?|somehow|just|simple|basic)\b/gi;

  function stripFillSlots(text) {
    return String(text || '').replace(/\[FILL:[^\]]*\]/gi, ' ');
  }

  function inferRuntime(languages, frameworks, raw) {
    const low = raw.toLowerCase();
    if (languages.includes('Rust') || /\bcargo\b/.test(low)) return 'rust';
    if (languages.includes('Go') || /\bgo\s+test\b/.test(low)) return 'go';
    if (languages.includes('Python') || /\bpytest\b/.test(low)) return 'python';
    if (languages.includes('C#') || /\bdotnet\b/.test(low)) return 'dotnet';
    if (languages.includes('Java') || /\bmvn\b|\bgradle\b/.test(low)) return 'jvm';
    if (languages.includes('TypeScript') || languages.includes('JavaScript') || /\bnode|npm|vitest|jest\b/.test(low)) return 'node';
    if (frameworks.some(f => ['React', 'Next.js', 'Vue', 'Svelte', 'WebGPU'].includes(f))) return 'browser';
    return 'node';
  }

  function inferTestRunner(runtime, raw) {
    const low = raw.toLowerCase();
    if (/\bvitest\b/.test(low)) return 'vitest';
    if (/\bpytest\b/.test(low)) return 'pytest';
    if (/\bcargo\s+test\b/.test(low) || runtime === 'rust') return 'cargo test';
    if (/\bgo\s+test\b/.test(low) || runtime === 'go') return 'go test ./...';
    if (/\bdotnet\s+test\b/.test(low) || runtime === 'dotnet') return 'dotnet test';
    if (/\bmvn\s+test\b/.test(low) || runtime === 'jvm') return 'mvn test';
    if (/\bplaywright\b/.test(low)) return 'npx playwright test';
    if (runtime === 'python') return 'pytest';
    return 'npm test';
  }

  function extractNegativeConstraints(text) {
    const out = [];
    const patterns = [
      /\b(?:do not|don't|never|must not|without)\s+([^.;,\n]{3,80})/gi,
      /\bnon-?goals?\s*:\s*([^\n]{3,140})/gi,
    ];
    for (const re of patterns) {
      let m;
      while ((m = re.exec(text)) !== null) {
        const phrase = m[0].trim();
        if (phrase && !out.includes(phrase)) out.push(phrase);
      }
    }
    return out.slice(0, 12);
  }

  function extractBudgets(text) {
    const out = [];
    const re = /(?:(?:p95|p99|latency|memory|ram|bundle|size|startup|timeout|coverage|rate\s*limit|budget)[^.\n,;]{0,20})?(?:<=?|>=?|under|below|at\s+least|max(?:imum)?|within)?\s*\b\d+(?:\.\d+)?\s*(?:ms|s|sec|seconds|mb|gb|kb|%|tok|tokens|rps|qps|req\/s)\b/gi;
    let m;
    while ((m = re.exec(text)) !== null) {
      const val = m[0].trim();
      if (val && !out.includes(val)) out.push(val);
    }
    return out.slice(0, 12);
  }

  function extractFilePaths(text) {
    const matches = text.match(/\b(?:[a-zA-Z0-9_.-]+\/)+[a-zA-Z0-9_.-]+\.[a-zA-Z0-9]{1,8}\b/g) || [];
    return Array.from(new Set(matches)).slice(0, 20);
  }

  function extractDeliverables(text, filePaths) {
    const items = [...filePaths];
    const m = text.match(/\b(?:deliverables?|outputs?|artifacts?|endpoints?)\s*:\s*([^\n]+)/i);
    if (m && m[1]) {
      m[1].split(/[,;]/).map(s => s.trim()).filter(Boolean).forEach(s => {
        if (!items.includes(s)) items.push(s);
      });
    }
    const routeMatches = text.match(/\b(?:GET|POST|PUT|PATCH|DELETE)\s+\/[a-zA-Z0-9_\/:-]+/g) || [];
    routeMatches.forEach(r => { if (!items.includes(r)) items.push(r); });
    return items.slice(0, 16);
  }

  function detectUiTask(text, frameworks) {
    if (/\b(no|not|without|never)\s+(build\s+a\s+)?(frontend|ui|gui|web\s+ui|browser\s+ui)\b/i.test(text)) {
      return false;
    }
    if (frameworks.some(f => ['React', 'Next.js', 'Vue', 'Svelte', 'Tailwind'].includes(f))) {
      return true;
    }
    return /\b(frontend|web\s+ui|dashboard|responsive|navbar|sidebar|modal|component|landing\s+page|browser\s+ui|dark\s+theme|mobile\s+layout|css|html\s+page)\b/i.test(text);
  }

  function makeSlug(text) {
    const words = String(text || '')
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, ' ')
      .trim()
      .split(/\s+/)
      .filter(w => w.length > 2 && !['the', 'and', 'for', 'with', 'build', 'create', 'make', 'using'].includes(w))
      .slice(0, 4);
    return words.length ? words.join('-') : 'promptforge-project';
  }

  function makeTitle(text) {
    const firstLine = String(text || '').split('\n')[0].trim();
    if (!firstLine) return 'Untitled Engineering Task';
    return firstLine.length > 72 ? firstLine.slice(0, 69).trim() + '...' : firstLine;
  }

  function analyzeTask(rawTask) {
    const raw = typeof rawTask === 'string' ? rawTask : '';
    const clean = raw.trim();
    const stripped = stripFillSlots(clean);

    const languages = LANG_RULES.filter(([, re]) => re.test(stripped)).map(([name]) => name);
    const frameworks = FRAMEWORK_RULES.filter(([, re]) => re.test(stripped)).map(([name]) => name);
    const runtime = inferRuntime(languages, frameworks, stripped);
    const testRunner = inferTestRunner(runtime, stripped);
    const filePaths = extractFilePaths(stripped);
    const deliverables = extractDeliverables(stripped, filePaths);
    const budgets = extractBudgets(stripped);
    const negativeConstraints = extractNegativeConstraints(stripped);
    const riskSurface = RISK_RULES.filter(([, re]) => re.test(stripped)).map(([name]) => name);
    const isUiTask = detectUiTask(stripped, frameworks);
    const vagueVerbs = Array.from(new Set((stripped.match(VAGUE_RE) || []).map(w => w.toLowerCase())));
    const unresolvedFills = raw.match(/\[FILL:[^\]]*\]/gi) || [];
    const wordCount = stripped ? stripped.split(/\s+/).filter(Boolean).length : 0;

    return {
      raw,
      clean,
      stripped,
      title: makeTitle(clean),
      slug: makeSlug(clean),
      languages,
      frameworks,
      stack: Array.from(new Set([...languages, ...frameworks])),
      runtime,
      testRunner,
      filePaths,
      deliverables,
      budgets,
      negativeConstraints,
      riskSurface,
      isUiTask,
      vagueVerbs,
      unresolvedFills,
      wordCount,
    };
  }

  return { analyzeTask, stripFillSlots };
});
