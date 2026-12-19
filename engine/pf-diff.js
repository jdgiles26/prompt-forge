(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.PFDiff = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function diffLines(oldText, newText) {
    const a = String(oldText || '').split('\n');
    const b = String(newText || '').split('\n');
    const n = a.length;
    const m = b.length;

    if (n * m > 180000) {
      const lines = [];
      for (let i = 0; i < n; i++) lines.push({ type: 'del', text: a[i], oldLine: i + 1, newLine: null });
      for (let j = 0; j < m; j++) lines.push({ type: 'add', text: b[j], oldLine: null, newLine: j + 1 });
      return { lines, added: m, removed: n, unchanged: 0 };
    }

    const dp = new Array(n + 1);
    for (let i = 0; i <= n; i++) dp[i] = new Uint16Array(m + 1);
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        if (a[i] === b[j]) dp[i][j] = dp[i + 1][j + 1] + 1;
        else dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
      }
    }

    const lines = [];
    let i = 0, j = 0, added = 0, removed = 0, unchanged = 0;
    while (i < n && j < m) {
      if (a[i] === b[j]) {
        lines.push({ type: 'ctx', text: a[i], oldLine: i + 1, newLine: j + 1 });
        unchanged++;
        i++; j++;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        lines.push({ type: 'del', text: a[i], oldLine: i + 1, newLine: null });
        removed++;
        i++;
      } else {
        lines.push({ type: 'add', text: b[j], oldLine: null, newLine: j + 1 });
        added++;
        j++;
      }
    }
    while (i < n) { lines.push({ type: 'del', text: a[i], oldLine: i + 1, newLine: null }); removed++; i++; }
    while (j < m) { lines.push({ type: 'add', text: b[j], oldLine: null, newLine: j + 1 }); added++; j++; }

    return { lines, added, removed, unchanged };
  }

  function validatePolish(compiled, polishedSuffix) {
    const violations = [];
    const instant = String((compiled && compiled.dynamicSuffix) || '');
    const polished = String(polishedSuffix || '').trim();

    if (!polished) {
      violations.push('Polished output is empty.');
      return { ok: false, violations };
    }
    if (instant.length > 80 && polished.length < instant.length * 0.4) {
      violations.push('Polished output truncated below 40% of instant suffix length.');
    }

    const lowerPolished = polished.toLowerCase();
    const ast = (compiled && compiled.ast) || {};

    for (const neg of (ast.negativeConstraints || [])) {
      const m = neg.match(/(?:must\s+not|do\s+not|don't|never|forbid|no)\s+([a-z0-9_/-]+(?:\s+[a-z0-9_/-]+){0,3})/i);
      if (m && m[1]) {
        const keyPhrase = m[1].toLowerCase().replace(/[^a-z0-9\s]/g, '').trim();
        const tokens = keyPhrase.split(/\s+/).filter(t => t.length >= 3);
        const kept = tokens.filter(t => lowerPolished.includes(t));
        if (tokens.length > 0 && kept.length < Math.ceil(tokens.length * 0.6)) {
          violations.push('Dropped negative constraint: "' + neg.slice(0, 80) + '"');
        }
      }
    }

    for (const b of (ast.budgets || [])) {
      const numUnit = b.replace(/^[<>=\s]+/, '').toLowerCase();
      if (numUnit && !lowerPolished.includes(numUnit)) {
        violations.push('Dropped numeric budget: "' + b + '"');
      }
    }

    const fenceCount = (polished.match(/```/g) || []).length;
    if (fenceCount % 2 !== 0) {
      violations.push('Unbalanced markdown code fence in polished output.');
    }

    return { ok: violations.length === 0, violations };
  }

  return {
    diffLines,
    validatePolish,
  };
}));
