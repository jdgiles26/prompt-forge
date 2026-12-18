(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.PFDiff = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function diffLines(oldStr, newStr) {
    const a = String(oldStr || '').split('\n');
    const b = String(newStr || '').split('\n');
    const n = a.length;
    const m = b.length;

    if (n * m > 250000) {
      const fallback = [];
      const maxLen = Math.max(n, m);
      for (let i = 0; i < maxLen; i++) {
        if (i < n && i < m && a[i] === b[i]) {
          fallback.push({ type: 'ctx', text: a[i], oldLine: i + 1, newLine: i + 1 });
        } else {
          if (i < n) fallback.push({ type: 'del', text: a[i], oldLine: i + 1, newLine: null });
          if (i < m) fallback.push({ type: 'add', text: b[i], oldLine: null, newLine: i + 1 });
        }
      }
      return fallback;
    }

    const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }

    const out = [];
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (a[i] === b[j]) {
        out.push({ type: 'ctx', text: a[i], oldLine: i + 1, newLine: j + 1 });
        i++;
        j++;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        out.push({ type: 'del', text: a[i], oldLine: i + 1, newLine: null });
        i++;
      } else {
        out.push({ type: 'add', text: b[j], oldLine: null, newLine: j + 1 });
        j++;
      }
    }
    while (i < n) {
      out.push({ type: 'del', text: a[i], oldLine: i + 1, newLine: null });
      i++;
    }
    while (j < m) {
      out.push({ type: 'add', text: b[j], oldLine: null, newLine: j + 1 });
      j++;
    }
    return out;
  }

  function validatePolish(instantSuffix, polishedSuffix, analysis) {
    const inst = String(instantSuffix || '');
    const pol = String(polishedSuffix || '');
    const polLow = pol.toLowerCase();
    const violations = [];
    const preservedConstraints = [];
    const preservedBudgets = [];

    if (!pol.trim()) {
      violations.push('Polished output is empty.');
    } else if (inst.length > 80 && pol.length < inst.length * 0.4) {
      violations.push('Polished output truncated below 40% of Instant baseline length.');
    }

    for (const hdr of ['## OBJECTIVE', '## VERIFICATION']) {
      if (inst.includes(hdr) && !pol.includes(hdr)) {
        violations.push('Dropped required section header: ' + hdr);
      }
    }

    const budgets = (analysis && Array.isArray(analysis.budgets)) ? analysis.budgets : [];
    for (const b of budgets) {
      const numUnit = b.match(/\d+(?:\.\d+)?\s*(?:ms|s|sec|seconds|mb|gb|kb|%|tok|tokens|rps|qps)/i);
      if (numUnit) {
        const needle = numUnit[0].replace(/\s+/g, '').toLowerCase();
        const hay = polLow.replace(/\s+/g, '');
        if (hay.includes(needle)) {
          preservedBudgets.push(numUnit[0]);
        } else {
          violations.push('Dropped numeric budget: ' + numUnit[0]);
        }
      }
    }

    const negs = (analysis && Array.isArray(analysis.negativeConstraints)) ? analysis.negativeConstraints : [];
    for (const c of negs) {
      const keywords = c
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter(w => w.length >= 4 && !['never', 'without', 'must', 'goals', 'build', 'using'].includes(w));
      const matched = keywords.length === 0 || keywords.some(kw => polLow.includes(kw));
      if (matched) {
        preservedConstraints.push(c);
      } else {
        violations.push('Dropped negative constraint: "' + c + '"');
      }
    }

    return {
      valid: violations.length === 0,
      violations,
      preservedConstraints,
      preservedBudgets,
    };
  }

  return { diffLines, validatePolish };
});
