(function () {
  'use strict';

  const LS_HISTORY = 'pf_v3_history_25';
  const LS_THEME = 'pf_v3_theme';

  const EXAMPLES = [
    {
      id: 'ex-api',
      label: 'Fastify + Postgres API',
      text: 'Build a TypeScript Node.js 20 Fastify REST service with PostgreSQL 16 and Vitest.\nDeliverables: src/server.ts, src/routes/orders.ts, src/db/migrations/001_orders.sql, tests/orders.test.ts.\nAcceptance criteria: POST /api/orders returns 201 with order_id; GET /api/orders/:id returns 200 within <50ms P95; 100% of Vitest tests pass.\nFailure modes & bounds: return 400 on invalid payload, 409 on duplicate idempotency_key, 503 with exponential backoff if Postgres pool exceeds 20 connections or 2000ms timeout.\nNon-goals: do not add GraphQL, never store raw credit card PANs, must not use external SaaS auth providers.',
    },
    {
      id: 'ex-ui',
      label: 'React Dashboard UI',
      text: 'Build a responsive React 19 + TypeScript + Tailwind CSS telemetry dashboard HTML web UI with Playwright E2E visual tests.\nDeliverables: src/App.tsx, src/components/MetricsGrid.tsx, tests/visual.spec.mjs.\nAcceptance criteria: 0 console errors, 0 horizontal overflow at 390px and 1280px, render latency <40ms P95, 100% Playwright tests pass.\nFailure modes & bounds: render accessible empty/offline fallback if WebSocket drops after 2000ms timeout, cap live buffer at 500 events.\nNon-goals: never use eval or raw innerHTML on untrusted telemetry, do not bundle heavy charting SaaS SDKs.',
    },
    {
      id: 'ex-vague',
      label: 'Vague Spec (Linter Demo)',
      text: 'make an app that handles stuff nicely and fast',
      warn: true,
    },
  ];

  const state = {
    profile: 'claude-code',
    mode: 'prompt',
    budget: 3000,
    guardrails: {
      antiHallucination: true,
      cachePrefix: true,
      toolHygiene: true,
      strictTdd: true,
      decisionGate: true,
      antiEcho: false,
    },
    activeTab: 'gold',        // gold | kv | arena | export
    exportFormat: 'markdown', // markdown | claude-xml | anthropic-json | openai-json | repo-rules | cli-claude | modules | files
    compiled: null,
    polishAbort: null,
    pendingPolish: null,
    arenaA: 'claude-code',
    arenaB: 'local-llm',
  };

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function loadHistory() {
    try {
      const raw = localStorage.getItem(LS_HISTORY);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (e) { return []; }
  }

  function saveHistoryEntry(entry) {
    try {
      const arr = loadHistory();
      arr.unshift(entry);
      localStorage.setItem(LS_HISTORY, JSON.stringify(arr.slice(0, 25)));
    } catch (e) {
      try {
        const arr = loadHistory().slice(0, 9);
        arr.unshift(entry);
        localStorage.setItem(LS_HISTORY, JSON.stringify(arr));
      } catch (e2) {}
    }
  }

  function encodeShareState() {
    const inp = document.getElementById('taskInput');
    const json = JSON.stringify({ t: inp ? inp.value : '', p: state.profile, b: state.budget, g: state.guardrails });
    const bytes = new TextEncoder().encode(json);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return '#pf=' + encodeURIComponent(btoa(bin));
  }

  function restoreShareState() {
    try {
      const hash = window.location.hash || '';
      if (!hash.startsWith('#pf=')) return false;
      const bin = atob(decodeURIComponent(hash.slice(4)));
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const data = JSON.parse(new TextDecoder().decode(bytes));
      const inp = document.getElementById('taskInput');
      if (inp && typeof data.t === 'string') inp.value = data.t;
      if (data.p && window.PromptForgeEngine.PROFILES[data.p]) state.profile = data.p;
      if (data.b) state.budget = Number(data.b);
      if (data.g && typeof data.g === 'object') Object.assign(state.guardrails, data.g);
      return true;
    } catch (e) { return false; }
  }

  function renderFillChips(lint) {
    const bar = document.getElementById('v3FillBar');
    if (!bar) return;
    const slots = lint.fillSlots || [];
    if (slots.length === 0) {
      bar.classList.remove('visible');
      bar.innerHTML = '';
      return;
    }
    bar.classList.add('visible');
    bar.innerHTML = '';
    const title = document.createElement('span');
    title.style.cssText = 'color:var(--amber);font-weight:600;align-self:center;';
    title.textContent = 'Fill placeholders (' + slots.length + '):';
    bar.appendChild(title);

    slots.forEach((slot) => {
      const chip = document.createElement('div');
      chip.className = 'v3-fill-chip';
      const lbl = document.createElement('label');
      lbl.textContent = slot.hint;
      lbl.title = slot.hint;
      const input = document.createElement('input');
      input.type = 'text';
      input.placeholder = 'Type value + Enter';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = '✓';

      const apply = () => {
        const val = input.value.trim();
        if (!val) return;
        const ta = document.getElementById('taskInput');
        ta.value = window.PromptForgeEngine.replaceFillSlot(ta.value, slot.index, val);
        ta.dispatchEvent(new Event('input', { bubbles: true }));
        runInstantCompile(false);
      };
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); apply(); } });
      btn.addEventListener('click', apply);

      chip.appendChild(lbl);
      chip.appendChild(input);
      chip.appendChild(btn);
      bar.appendChild(chip);
    });
  }

  function renderLinter() {
    const ta = document.getElementById('taskInput');
    if (!ta || !window.PromptForgeEngine) return;
    const lint = window.PromptForgeEngine.lintSpec(ta.value);
    renderFillChips(lint);

    const scoreEl = document.getElementById('v3LinterScore');
    const fillEl = document.getElementById('v3LinterFill');
    const cardEl = document.getElementById('v3LinterCard');
    const issuesEl = document.getElementById('v3LinterIssues');
    const conflictsEl = document.getElementById('v3LinterConflicts');
    const patchesEl = document.getElementById('v3LinterPatches');

    if (scoreEl) {
      const prefix = lint.score >= 85 && lint.conflicts.length === 0 ? 'Spec Ready · ' : 'Spec ';
      scoreEl.textContent = prefix + lint.score + '/100';
      scoreEl.dataset.score = String(lint.score);
      scoreEl.className = 'v3-score-badge ' + (lint.score >= 85 && lint.conflicts.length === 0 ? '' : lint.score >= 50 ? 'mid' : 'low');
    }
    if (fillEl) fillEl.style.width = lint.score + '%';

    const hasAlerts = lint.conflicts.length > 0 || lint.issues.length > 0 || lint.patches.length > 0;
    if (cardEl) cardEl.classList.toggle('has-alerts', hasAlerts);

    if (conflictsEl) {
      conflictsEl.innerHTML = '';
      for (const c of (lint.conflicts || [])) {
        const row = document.createElement('div');
        row.className = 'v3-conflict';
        const txt = document.createElement('div');
        txt.className = 'v3-conflict-txt';
        txt.textContent = (c.kind === 'security' ? 'Security: ' : 'Conflict: ') + c.title + ' — ' + c.message;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'v3-conflict-btn';
        btn.textContent = c.resolutionLabel;
        btn.addEventListener('click', () => {
          ta.value = window.PromptForgeEngine.resolveConflict(ta.value, c.id);
          ta.dispatchEvent(new Event('input', { bubbles: true }));
          runInstantCompile(false);
        });
        row.appendChild(txt);
        row.appendChild(btn);
        conflictsEl.appendChild(row);
      }
    }

    if (issuesEl) {
      issuesEl.innerHTML = '';
      for (const iss of lint.issues.slice(0, 4)) {
        const d = document.createElement('div');
        d.className = 'v3-issue ' + iss.severity;
        d.textContent = (iss.severity === 'error' ? '• ' : iss.severity === 'warn' ? '• ' : '• ') + iss.message;
        issuesEl.appendChild(d);
      }
    }

    if (patchesEl) {
      patchesEl.innerHTML = '';
      if (lint.patches.some(p => p.safe)) {
        const fixAll = document.createElement('button');
        fixAll.type = 'button';
        fixAll.id = 'v3FixAllBtn';
        fixAll.className = 'v3-patch-btn safe-all';
        fixAll.textContent = 'Fix All Safe Issues';
        fixAll.addEventListener('click', () => {
          ta.value = window.PromptForgeEngine.applySafePatches(ta.value);
          ta.dispatchEvent(new Event('input', { bubbles: true }));
          runInstantCompile(false);
        });
        patchesEl.appendChild(fixAll);
      }
      for (const p of lint.patches) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'v3-patch-btn';
        btn.textContent = p.label;
        btn.addEventListener('click', () => {
          ta.value = window.PromptForgeEngine.applyPatch(ta.value, p.id);
          ta.dispatchEvent(new Event('input', { bubbles: true }));
          runInstantCompile(false);
        });
        patchesEl.appendChild(btn);
      }
    }
  }

  function renderOutput() {
    const compiled = state.compiled;
    const host = document.getElementById('v3OutputHost');
    if (!host || !compiled) return;

    const pf = window.PromptForgeEngine.runPreflight(compiled);
    const pfBtn = document.getElementById('v3PreflightBtn');
    if (pfBtn) {
      pfBtn.textContent = pf.passed + '/' + pf.total + (pf.ok ? ' Verified' : ' Checks');
      pfBtn.className = 'v3-pill clickable ' + (pf.ok ? 'ok' : 'amber');
    }

    document.querySelectorAll('[data-v3-tab]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.v3Tab === state.activeTab);
    });

    host.innerHTML = '';

    // 1. DEFAULT TAB: Clean, Uncluttered GOLD PROMPT
    if (state.activeTab === 'gold') {
      const card = document.createElement('div');
      card.className = 'v3-gold-card';
      const meta = document.createElement('div');
      meta.className = 'v3-gold-meta';
      meta.innerHTML =
        '<span><strong>' + esc(compiled.profileMeta.label) + '</strong> · ~' + compiled.tokens.total + ' tok · Cache Prefix #' + esc(compiled.prefixHash) + ' (' + compiled.tokens.prefixRatio + '%)</span>' +
        '<span>Compiled in ' + compiled.ms.toFixed(2) + 'ms</span>';
      const pre = document.createElement('pre');
      pre.className = 'v3-gold-pre';
      pre.id = 'v3GoldPromptBox';
      pre.textContent = compiled.fullPrompt;
      card.appendChild(meta);
      card.appendChild(pre);
      host.appendChild(card);
      return;
    }

    // 2. KV-CACHE SPLIT + READABLE 6-STAGE INTERACTIVE PIPELINE
    if (state.activeTab === 'kv') {
      const ce = compiled.cacheEligibility;
      const sum = document.createElement('div');
      sum.className = 'v3-kv-summary';
      sum.id = 'v3CachePill';
      sum.textContent = 'Prefix ' + compiled.tokens.prefixRatio + '% · #' + compiled.prefixHash + ' · ~' + compiled.tokens.total + ' tok · ' +
        'Anthropic ' + (ce.anthropicEligible ? '✓' : '<1024') + ' · OpenAI ' + (ce.openaiEligible ? '✓' : '<1024') + ' · Local ✓';
      host.appendChild(sum);

      // Clean readable 6-stage interactive pipeline cards
      const runner = compiled.ast.testRunner || 'vitest';
      const gates = compiled.modules.decisionGate
        ? compiled.modules.decisionGate.schema.x_promptforge_instance.hitl_approval_gates.length
        : 1;
      const stages = [
        { num: '01', name: 'Audit', sub: 'Grounded Recon', target: 'static' },
        { num: '02', name: 'Red TDD', sub: runner, target: 'dynamic' },
        { num: '03', name: 'Build', sub: '23-File Spec', target: 'dynamic' },
        { num: '04', name: 'Verifier', sub: compiled.modules.antiEcho ? 'Blind Role' : 'Anti-Cheat', target: 'static' },
        { num: '05', name: 'Gates', sub: gates + ' HITL Gate' + (gates > 1 ? 's' : ''), target: 'dynamic' },
        { num: '06', name: 'Verify', sub: compiled.modules.visualPack ? '390+1280 UI' : 'Exit Code 0', target: 'dynamic' },
      ];
      const grid = document.createElement('div');
      grid.className = 'v3-pipeline-grid';
      grid.id = 'v3PipelineMap';
      for (const st of stages) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'v3-stage-card v3-svg-node';
        b.innerHTML = '<div class="v3-stage-num">' + st.num + '</div><div class="v3-stage-name">' + esc(st.name) + '</div><div class="v3-stage-sub">' + esc(st.sub) + '</div>';
        b.addEventListener('click', () => {
          const box = document.getElementById(st.target === 'static' ? 'v3StaticPrefixBox' : 'v3DynamicSuffixBox');
          if (box) {
            box.scrollIntoView({ behavior: 'smooth', block: 'center' });
            box.classList.add('highlight');
            setTimeout(() => box.classList.remove('highlight'), 900);
          }
        });
        grid.appendChild(b);
      }
      host.appendChild(grid);

      const staticCard = document.createElement('div');
      staticCard.className = 'v3-kv-block static';
      staticCard.innerHTML = '<div class="v3-kv-head"><span style="color:var(--green);">Locked Static Cacheable Prefix</span><span style="font-family:var(--mono);font-size:12px;color:var(--muted-hi);">#' + esc(compiled.prefixHash) + ' · ~' + compiled.tokens.prefix + ' tok (' + compiled.tokens.prefixRatio + '%)</span></div>';
      const sPre = document.createElement('pre');
      sPre.className = 'v3-kv-pre';
      sPre.id = 'v3StaticPrefixBox';
      sPre.textContent = compiled.staticPrefix;
      staticCard.appendChild(sPre);

      const dynCard = document.createElement('div');
      dynCard.className = 'v3-kv-block dynamic';
      dynCard.innerHTML = '<div class="v3-kv-head"><span style="color:var(--accent-hi);">Dynamic Task Suffix</span><span style="font-family:var(--mono);font-size:12px;color:var(--muted-hi);">~' + compiled.tokens.suffix + ' tok</span></div>';
      const dPre = document.createElement('pre');
      dPre.className = 'v3-kv-pre';
      dPre.id = 'v3DynamicSuffixBox';
      dPre.textContent = compiled.dynamicSuffix;
      dynCard.appendChild(dPre);

      host.appendChild(staticCard);
      host.appendChild(dynCard);
      return;
    }

    // 3. A/B PROFILE & COST/TTFT ARENA
    if (state.activeTab === 'arena') {
      const ta = document.getElementById('taskInput');
      const cmp = window.PromptForgeEngine.compareProfiles(
        ta ? ta.value : '',
        { profile: state.arenaA, guardrails: state.guardrails, budget: state.arenaA === 'local-llm' ? 1500 : 8000 },
        { profile: state.arenaB, guardrails: state.guardrails, budget: state.arenaB === 'local-llm' ? 1500 : 8000 }
      );
      const ctrl = document.createElement('div');
      ctrl.className = 'v3-arena-controls';
      const mkSel = (id, cur, onChg) => {
        const s = document.createElement('select');
        s.id = id;
        for (const k of Object.keys(window.PromptForgeEngine.PROFILES)) {
          const o = document.createElement('option');
          o.value = k;
          o.textContent = window.PromptForgeEngine.PROFILES[k].label;
          if (k === cur) o.selected = true;
          s.appendChild(o);
        }
        s.addEventListener('change', () => { onChg(s.value); renderOutput(); });
        return s;
      };
      ctrl.appendChild(document.createTextNode('Variant A'));
      ctrl.appendChild(mkSel('v3ArenaSelA', state.arenaA, v => { state.arenaA = v; }));
      ctrl.appendChild(document.createTextNode('vs Variant B'));
      ctrl.appendChild(mkSel('v3ArenaSelB', state.arenaB, v => { state.arenaB = v; }));
      host.appendChild(ctrl);

      const metrics = document.createElement('div');
      metrics.className = 'v3-arena-metrics';
      const cards = [
        ['Token Delta (B - A)', (cmp.tokenDelta >= 0 ? '+' : '') + cmp.tokenDelta + ' tok'],
        ['Prefix Overlap', cmp.prefixOverlapPct + '%'],
        ['Anthropic Cache Save', cmp.costA.anthropic.savingsPct + '% ($' + cmp.costA.anthropic.cachedUsd.toFixed(5) + ')'],
        ['TTFT Cached vs Cold', cmp.costA.ttftCachedMs + 'ms vs ' + cmp.costA.ttftUncachedMs + 'ms (-' + cmp.costA.ttftSavingsPct + '%)'],
      ];
      for (const [k, v] of cards) {
        const b = document.createElement('div');
        b.className = 'v3-metric-box';
        b.innerHTML = '<div>' + esc(k) + '</div><div class="v3-metric-val">' + esc(v) + '</div>';
        metrics.appendChild(b);
      }
      host.appendChild(metrics);

      const grid = document.createElement('div');
      grid.className = 'v3-arena-grid';
      const mkCard = (label, item, cost) => {
        const c = document.createElement('div');
        c.className = 'v3-arena-card';
        c.innerHTML = '<div style="color:var(--accent-hi);font-weight:600;margin-bottom:6px;">' + esc(label) + '</div>' +
          '<div>Total: <strong>~' + item.tokens.total + ' tok</strong> (Prefix ' + item.tokens.prefixRatio + '% · #' + esc(item.prefixHash) + ')</div>' +
          '<div>OpenAI Cached Read: $' + cost.openai.cachedUsd.toFixed(5) + ' (-' + cost.openai.savingsPct + '%)</div>' +
          '<div>Local Inference: $0.00 (100% private)</div>';
        return c;
      };
      grid.appendChild(mkCard('A · ' + cmp.a.profileMeta.label, cmp.a, cmp.costA));
      grid.appendChild(mkCard('B · ' + cmp.b.profileMeta.label, cmp.b, cmp.costB));
      host.appendChild(grid);

      const diff = window.PromptForgeEngine.diffLines(cmp.a.fullPrompt, cmp.b.fullPrompt);
      const diffBox = document.createElement('div');
      diffBox.className = 'v3-kv-block';
      diffBox.innerHTML = '<div class="v3-kv-head"><span>LCS Diff (A -> B)</span><span style="font-family:var(--mono);font-size:12px;color:var(--muted-hi);">+' + diff.added + ' / -' + diff.removed + ' lines</span></div>';
      const dBody = document.createElement('div');
      dBody.style.cssText = 'max-height:260px;overflow-y:auto;padding:8px;';
      for (const l of diff.lines.slice(0, 120)) {
        const row = document.createElement('div');
        row.className = 'v3-diff-line ' + l.type;
        row.textContent = (l.type === 'add' ? '+ ' : l.type === 'del' ? '- ' : '  ') + l.text;
        dBody.appendChild(row);
      }
      diffBox.appendChild(dBody);
      host.appendChild(diffBox);
      return;
    }

    // 4. EXPORT TAB (All Formats + Offline 23-File ZIP)
    if (state.activeTab === 'export') {
      const subBar = document.createElement('div');
      subBar.className = 'v3-export-bar';
      const formats = [
        ['markdown', 'Markdown'],
        ['claude-xml', 'Claude XML'],
        ['anthropic-json', 'Anthropic JSON'],
        ['openai-json', 'OpenAI JSON'],
        ['repo-rules', 'Repo Rules'],
        ['cli-claude', 'CLI (Heredoc)'],
        ['modules', 'Executable Modules'],
        ['files', '23-File Package'],
      ];
      for (const [id, lbl] of formats) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'v3-subtab-btn' + (state.exportFormat === id ? ' active' : '');
        b.dataset.v3Export = id;
        b.textContent = lbl;
        b.addEventListener('click', () => { state.exportFormat = id; renderOutput(); });
        subBar.appendChild(b);
      }
      const zipBtn = document.createElement('button');
      zipBtn.type = 'button';
      zipBtn.id = 'v3ZipBtn';
      zipBtn.className = 'v3-btn-copy';
      zipBtn.style.marginLeft = 'auto';
      zipBtn.textContent = 'Download ZIP (23 Files)';
      zipBtn.addEventListener('click', downloadProjectZipOffline);
      subBar.appendChild(zipBtn);
      host.appendChild(subBar);

      const card = document.createElement('div');
      card.className = 'v3-gold-card';
      const pre = document.createElement('pre');
      pre.className = 'v3-gold-pre';
      pre.id = 'v3FormatOutput';
      if (state.exportFormat === 'files') {
        const files = compiled.files && compiled.files.length
          ? compiled.files
          : window.PromptForgeEngine.buildProjectFiles(compiled.ast, compiled.lint, compiled.modules, compiled.staticPrefix, compiled.dynamicSuffix, compiled.profile);
        pre.textContent = files.map((f, i) => String(i + 1).padStart(2, '0') + '. ' + f.path + ' (' + f.content.length + ' bytes)').join('\n');
      } else {
        pre.textContent = window.PromptForgeEngine.exportFormat(compiled, state.exportFormat);
      }
      card.appendChild(pre);
      host.appendChild(card);
    }
  }

  function runInstantCompile(recordHistory) {
    const ta = document.getElementById('taskInput');
    if (!ta || !window.PromptForgeEngine) return;
    const text = ta.value.trim() || EXAMPLES[0].text;
    if (!ta.value.trim()) ta.value = text;

    const compiled = window.PromptForgeEngine.compile(text, {
      profile: state.profile,
      guardrails: state.guardrails,
      budget: state.budget,
      mode: 'project',
    });
    state.compiled = compiled;

    const legacyOut = document.getElementById('outputContent');
    const legacyPh = document.getElementById('outputPlaceholder');
    if (legacyOut) { legacyOut.textContent = compiled.fullPrompt; legacyOut.style.display = 'none'; }
    if (legacyPh) legacyPh.style.display = 'none';

    renderLinter();
    renderOutput();

    const statusPill = document.getElementById('statusPill');
    const statusText = document.getElementById('statusText');
    if (statusPill) statusPill.className = 'status-pill live';
    if (statusText) statusText.textContent = 'Instant · ' + compiled.ms.toFixed(1) + 'ms';

    if (recordHistory !== false) {
      saveHistoryEntry({
        ts: Date.now(),
        profile: state.profile,
        score: compiled.lint.score,
        prefixHash: compiled.prefixHash,
        task: text,
        output: compiled.fullPrompt,
      });
    }
  }

  function downloadProjectZipOffline() {
    if (!state.compiled) runInstantCompile(false);
    const compiled = state.compiled;
    const files = compiled.files && compiled.files.length
      ? compiled.files
      : window.PromptForgeEngine.buildProjectFiles(compiled.ast, compiled.lint, compiled.modules, compiled.staticPrefix, compiled.dynamicSuffix, compiled.profile);
    const bytes = window.PromptForgeEngine.buildProjectZipBytes(files);
    const blob = new Blob([bytes], { type: 'application/zip' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = compiled.ast.slug + '-promptforge-v3.zip';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  async function startLocalPolish() {
    if (!state.compiled) runInstantCompile(false);
    if (state.polishAbort) return;

    const abortBtn = document.getElementById('v3PolishAbortBtn');
    const polishBtn = document.getElementById('v3PolishBtn');
    const statusText = document.getElementById('statusText');
    const ollamaUrlInput = document.getElementById('ollamaUrl');
    const ollamaModelSel = document.getElementById('ollamaModel');

    state.polishAbort = new AbortController();
    if (abortBtn) abortBtn.style.display = '';
    if (polishBtn) polishBtn.disabled = true;
    if (statusText) statusText.textContent = 'Polishing...';

    try {
      const result = await window.PromptForgeEngine.polishWithOllama({
        baseUrl: (ollamaUrlInput && ollamaUrlInput.value) || '/ollama',
        model: (ollamaModelSel && ollamaModelSel.value) || 'qwen2.5-coder:7b',
        compiled: state.compiled,
        signal: state.polishAbort.signal,
        onTelemetry: (tel) => {
          if (statusText) statusText.textContent = tel.tokPerSec + ' tok/s';
        },
      });
      state.pendingPolish = result;
      openDiffModal(result);
    } catch (err) {
      if (statusText) statusText.textContent = err && err.name === 'AbortError' ? 'Aborted · Instant kept' : 'Local LLM offline';
    } finally {
      state.polishAbort = null;
      if (abortBtn) abortBtn.style.display = 'none';
      if (polishBtn) polishBtn.disabled = false;
    }
  }

  function openDiffModal(result) {
    const modal = document.getElementById('v3DiffModal');
    const body = document.getElementById('v3DiffBody');
    const badge = document.getElementById('v3DiffValidation');
    if (!modal || !body) return;
    if (badge) {
      badge.textContent = result.validation.ok
        ? 'Invariants Verified'
        : 'Violation: ' + result.validation.violations.join('; ');
      badge.style.color = result.validation.ok ? 'var(--green)' : 'var(--red)';
    }
    body.innerHTML = '';
    for (const l of result.diff.lines) {
      const row = document.createElement('div');
      row.className = 'v3-diff-line ' + l.type;
      row.textContent = (l.type === 'add' ? '+ ' : l.type === 'del' ? '- ' : '  ') + l.text;
      body.appendChild(row);
    }
    modal.classList.add('open');
  }

  function openPreflightDrawer() {
    if (!state.compiled) runInstantCompile(false);
    const pf = window.PromptForgeEngine.runPreflight(state.compiled);
    const modal = document.getElementById('v3PreflightDrawer');
    const body = document.getElementById('v3PreflightBody');
    if (!modal || !body) return;
    body.innerHTML = '';
    for (const c of pf.checks) {
      const row = document.createElement('div');
      row.className = 'v3-preflight-row';
      const dot = document.createElement('span');
      dot.className = 'v3-pf-dot ' + (c.ok ? 'pass' : 'fail');
      dot.textContent = c.ok ? 'PASS' : 'FAIL';
      const info = document.createElement('div');
      const strong = document.createElement('div');
      strong.style.cssText = 'color:var(--text);font-weight:600;';
      strong.textContent = c.label;
      const det = document.createElement('div');
      det.style.cssText = 'color:var(--muted-hi);font-size:12.5px;margin-top:2px;';
      det.textContent = c.detail;
      info.appendChild(strong);
      info.appendChild(det);
      row.appendChild(dot);
      row.appendChild(info);
      body.appendChild(row);
    }
    modal.classList.add('open');
  }

  function openHistoryDrawer() {
    const drawer = document.getElementById('v3HistoryDrawer');
    const list = document.getElementById('v3HistoryList');
    const diffView = document.getElementById('v3HistDiffView');
    if (!drawer || !list) return;
    const items = loadHistory();
    list.innerHTML = '';
    if (diffView) diffView.innerHTML = '<div style="color:var(--muted-hi);font-size:12.5px;">Select "Diff" on any run to compare line-by-line.</div>';
    if (items.length === 0) {
      list.innerHTML = '<div style="color:var(--muted-hi);">No compiled runs yet.</div>';
    } else {
      items.forEach((item) => {
        const row = document.createElement('div');
        row.className = 'v3-hist-item';
        const meta = document.createElement('div');
        meta.style.flex = '1 1 200px';
        meta.textContent = '[' + item.profile + ' · ' + item.score + '/100] ' + item.task.slice(0, 72);
        const actions = document.createElement('div');
        actions.style.cssText = 'display:flex;gap:6px;';

        const diffBtn = document.createElement('button');
        diffBtn.type = 'button';
        diffBtn.className = 'v3-btn-secondary v3-hist-diff-btn';
        diffBtn.textContent = 'Diff';
        diffBtn.addEventListener('click', () => {
          const cur = state.compiled ? state.compiled.fullPrompt : '';
          const d = window.PromptForgeEngine.diffLines(item.output || '', cur);
          diffView.innerHTML = '';
          for (const l of d.lines.slice(0, 100)) {
            const dl = document.createElement('div');
            dl.className = 'v3-diff-line ' + l.type;
            dl.textContent = (l.type === 'add' ? '+ ' : l.type === 'del' ? '- ' : '  ') + l.text;
            diffView.appendChild(dl);
          }
        });

        const restoreBtn = document.createElement('button');
        restoreBtn.type = 'button';
        restoreBtn.className = 'v3-patch-btn safe-all v3-hist-restore-btn';
        restoreBtn.textContent = 'Rollback';
        restoreBtn.addEventListener('click', () => {
          const ta = document.getElementById('taskInput');
          if (ta) {
            ta.value = item.task;
            state.profile = item.profile || 'claude-code';
            syncControls();
            runInstantCompile(false);
          }
        });

        actions.appendChild(diffBtn);
        actions.appendChild(restoreBtn);
        row.appendChild(meta);
        row.appendChild(actions);
        list.appendChild(row);
      });
    }
    drawer.classList.add('open');
  }

  function copyActiveOutput() {
    if (!state.compiled) return;
    const text = state.activeTab === 'export' && state.exportFormat !== 'files'
      ? window.PromptForgeEngine.exportFormat(state.compiled, state.exportFormat)
      : state.compiled.fullPrompt;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).catch(() => {});
    }
    const btn = document.getElementById('v3CopyBtn');
    if (btn) {
      const prev = btn.textContent;
      btn.textContent = 'Copied ✓';
      setTimeout(() => { btn.textContent = prev; }, 1200);
    }
  }

  function copyShareUrl() {
    const hash = encodeShareState();
    try { history.replaceState(null, '', hash); } catch (e) {}
    const fullUrl = window.location.origin + window.location.pathname + hash;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(fullUrl).catch(() => {});
    }
  }

  function toggleTheme() {
    const cur = document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
    const next = cur === 'light' ? 'dark' : 'light';
    if (next === 'light') document.documentElement.setAttribute('data-theme', 'light');
    else document.documentElement.removeAttribute('data-theme');
    try { localStorage.setItem(LS_THEME, next); } catch (e) {}
    const btn = document.getElementById('v3ThemeBtn');
    if (btn) btn.textContent = next === 'light' ? '☾ Dark' : '☀ Light';
  }

  function getCommands() {
    return [
      { label: 'Forge Gold Prompt (Instant <5ms)', hint: '⌘↵', run: () => runInstantCompile(true) },
      { label: 'Copy Active Prompt', hint: '⌘⇧C', run: () => copyActiveOutput() },
      { label: 'View Gold Prompt', hint: 'tab', run: () => { state.activeTab = 'gold'; renderOutput(); } },
      { label: 'View KV-Cache Split & Pipeline', hint: 'tab', run: () => { state.activeTab = 'kv'; renderOutput(); } },
      { label: 'Open A/B Profile & Cost Arena', hint: 'tab', run: () => { state.activeTab = 'arena'; renderOutput(); } },
      { label: 'Open Export Formats & 23-File ZIP', hint: 'tab', run: () => { state.activeTab = 'export'; renderOutput(); } },
      { label: 'Download 23-File Project ZIP (Offline)', hint: 'zip', run: () => downloadProjectZipOffline() },
      { label: 'Polish Suffix with Local LLM', hint: 'ollama', run: () => startLocalPolish() },
      { label: 'Open 6-Point Preflight Checklist', hint: 'audit', run: () => openPreflightDrawer() },
      { label: 'Open History Diff & Rollback', hint: 'hist', run: () => openHistoryDrawer() },
      { label: 'Toggle Dark / Light Theme', hint: 'theme', run: () => toggleTheme() },
    ];
  }

  function openCmdPalette() {
    const pal = document.getElementById('v3CmdPalette');
    const inp = document.getElementById('v3CmdInput');
    if (!pal || !inp) return;
    pal.classList.add('open');
    inp.value = '';
    renderCmdList('');
    setTimeout(() => inp.focus(), 10);
  }

  function renderCmdList(filter) {
    const list = document.getElementById('v3CmdList');
    if (!list) return;
    const q = String(filter || '').toLowerCase();
    list.innerHTML = '';
    for (const cmd of getCommands()) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'v3-cmd-item';
      const match = !q || cmd.label.toLowerCase().includes(q) || cmd.hint.toLowerCase().includes(q);
      btn.style.display = match ? 'flex' : 'none';
      const l = document.createElement('span');
      l.textContent = cmd.label;
      const h = document.createElement('span');
      h.style.cssText = 'color:var(--muted-hi);font-family:var(--mono);font-size:11.5px;';
      h.textContent = cmd.hint;
      btn.appendChild(l);
      btn.appendChild(h);
      btn.addEventListener('click', () => {
        document.getElementById('v3CmdPalette').classList.remove('open');
        cmd.run();
      });
      list.appendChild(btn);
    }
  }

  function syncControls() {
    document.querySelectorAll('.v3-profile-btn').forEach(b => {
      b.classList.toggle('active', b.dataset.profile === state.profile);
    });
    document.querySelectorAll('.v3-guard-btn').forEach(b => {
      b.classList.toggle('active', Boolean(state.guardrails[b.dataset.guard]));
    });
    const activeCount = Object.values(state.guardrails).filter(Boolean).length;
    const gSum = document.getElementById('v3GuardSummary');
    if (gSum) gSum.textContent = 'Guardrails (' + activeCount + '/6 Active)';
    const budgetWrap = document.getElementById('v3BudgetWrap');
    if (budgetWrap) budgetWrap.style.display = state.profile === 'local-llm' ? 'inline-flex' : 'none';
  }

  function mountV3Ui() {
    if (!window.PromptForgeEngine) return;

    // Restore saved theme
    try {
      if (localStorage.getItem(LS_THEME) === 'light') {
        document.documentElement.setAttribute('data-theme', 'light');
      }
    } catch (e) {}

    // 1. Clean Top Header: crisp title, clean tab labels, 4 right controls
    const logo = document.querySelector('header .logo');
    if (logo) logo.innerHTML = 'Prompt<span>Forge</span> <span class="v3-logo-badge">v3</span>';
    const tabLabels = { 'tab-forge': 'Forge', 'tab-assembly': 'Assembly Line', 'tab-agentforge': 'Agent Forge' };
    for (const [id, lbl] of Object.entries(tabLabels)) {
      const el = document.getElementById(id);
      if (el) el.textContent = lbl;
    }

    const hdrRight = document.querySelector('header .header-right');
    if (hdrRight) {
      const cmdBtn = document.createElement('button');
      cmdBtn.type = 'button';
      cmdBtn.id = 'v3CmdBtn';
      cmdBtn.className = 'v3-hdr-btn v3-hdr-keep';
      cmdBtn.textContent = '⌘K';
      cmdBtn.addEventListener('click', openCmdPalette);

      const themeBtn = document.createElement('button');
      themeBtn.type = 'button';
      themeBtn.id = 'v3ThemeBtn';
      themeBtn.className = 'v3-hdr-btn v3-hdr-keep';
      themeBtn.textContent = document.documentElement.getAttribute('data-theme') === 'light' ? '☾ Dark' : '☀ Light';
      themeBtn.addEventListener('click', toggleTheme);

      const toolsWrap = document.createElement('div');
      toolsWrap.className = 'v3-tools-wrap';
      const toolsBtn = document.createElement('button');
      toolsBtn.type = 'button';
      toolsBtn.id = 'v3ToolsBtn';
      toolsBtn.className = 'v3-hdr-btn v3-hdr-keep';
      toolsBtn.textContent = '⋯ Tools';
      const menu = document.createElement('div');
      menu.className = 'v3-tools-menu';
      menu.id = 'v3ToolsMenu';
      const menuItems = [
        ['History & Rollback', () => openHistoryDrawer()],
        ['Copy Shareable URL', () => copyShareUrl()],
        ['Best Practices', () => typeof window.openTips === 'function' && window.openTips()],
        ['Export Workspace JSON', () => typeof window.exportWorkspace === 'function' && window.exportWorkspace()],
        ['Import Workspace JSON', () => { const f = document.getElementById('importFile'); if (f) f.click(); }],
        ['Keyboard Shortcuts', () => typeof window.openHelp === 'function' && window.openHelp()],
      ];
      for (const [label, fn] of menuItems) {
        const it = document.createElement('button');
        it.type = 'button';
        it.className = 'v3-tools-item';
        it.textContent = label;
        it.addEventListener('click', () => { menu.classList.remove('open'); fn(); });
        menu.appendChild(it);
      }
      toolsBtn.addEventListener('click', (e) => { e.stopPropagation(); menu.classList.toggle('open'); });
      document.addEventListener('click', () => menu.classList.remove('open'));
      toolsWrap.appendChild(toolsBtn);
      toolsWrap.appendChild(menu);

      hdrRight.appendChild(cmdBtn);
      hdrRight.appendChild(themeBtn);
      hdrRight.appendChild(toolsWrap);
    }

    // Backend defaults to Instant
    const badge = document.getElementById('backendBadge');
    if (badge) badge.textContent = 'INSTANT (<5ms)';
    const origSetBackend = window.setBackend;
    window.setBackend = function (b) {
      window.__pfV3Backend = b;
      if (b === 'instant') { if (badge) badge.textContent = 'INSTANT (<5ms)'; return; }
      if (origSetBackend) origSetBackend(b);
    };
    window.__pfV3Backend = 'instant';

    const origForge = window.forge;
    window.forge = async function () {
      if (!window.__pfV3Backend || window.__pfV3Backend === 'instant') {
        runInstantCompile(true);
        return;
      }
      if (origForge) return origForge();
    };

    // 2. Calm Left Workspace — Primary CTA Immediately Below Editor (Above the Fold!)
    const ta = document.getElementById('taskInput');
    const forgeBtn = document.getElementById('forgeBtn');
    const legacyControls = document.querySelector('#view-forge .controls');

    if (ta && ta.parentElement) {
      ta.placeholder = 'Describe what you want to build in plain English — stack, key deliverables, constraints, or edge cases...';

      const head = document.createElement('div');
      head.className = 'v3-left-head';
      head.innerHTML =
        '<div><div class="v3-left-title">What are you building?</div>' +
        '<div class="v3-left-sub">Turn plain English into a grounded, test-first agent prompt.</div></div>' +
        '<span id="v3LinterScore" class="v3-score-badge">Spec Ready · 100/100</span>';

      const exRow = document.createElement('div');
      exRow.className = 'v3-examples-row';
      for (const ex of EXAMPLES) {
        const c = document.createElement('button');
        c.type = 'button';
        c.className = 'v3-chip v3-example-chip' + (ex.warn ? ' warn' : '');
        c.textContent = ex.label;
        c.addEventListener('click', () => {
          ta.value = ex.text;
          ta.dispatchEvent(new Event('input', { bubbles: true }));
          runInstantCompile(false);
        });
        exRow.appendChild(c);
      }

      const fillBar = document.createElement('div');
      fillBar.className = 'v3-fill-bar';
      fillBar.id = 'v3FillBar';

      ta.parentElement.insertBefore(head, ta);
      ta.parentElement.insertBefore(exRow, ta);
      ta.parentElement.insertBefore(fillBar, ta);

      // Move #forgeBtn right below #taskInput!
      const ctaBar = document.createElement('div');
      ctaBar.className = 'v3-cta-bar';
      if (forgeBtn) {
        forgeBtn.textContent = '▶ Forge Gold Prompt';
        ctaBar.appendChild(forgeBtn);
      }
      const modeSeg = document.createElement('div');
      modeSeg.className = 'v3-mode-seg';
      const btnSingle = document.createElement('button');
      btnSingle.type = 'button';
      btnSingle.className = 'v3-mode-opt active';
      btnSingle.textContent = 'Single';
      const btnPkg = document.createElement('button');
      btnPkg.type = 'button';
      btnPkg.className = 'v3-mode-opt';
      btnPkg.textContent = '23-File Pkg';
      btnSingle.addEventListener('click', () => {
        state.mode = 'prompt';
        btnSingle.classList.add('active');
        btnPkg.classList.remove('active');
        runInstantCompile(false);
      });
      btnPkg.addEventListener('click', () => {
        state.mode = 'project';
        btnPkg.classList.add('active');
        btnSingle.classList.remove('active');
        state.activeTab = 'export';
        state.exportFormat = 'files';
        runInstantCompile(false);
      });
      modeSeg.appendChild(btnSingle);
      modeSeg.appendChild(btnPkg);
      ctaBar.appendChild(modeSeg);

      // Target Profile Row
      const profSec = document.createElement('div');
      profSec.className = 'v3-section-row';
      profSec.innerHTML =
        '<div class="v3-field-label">Target Coding Agent</div>' +
        '<div class="v3-pill-row">' +
        Object.values(window.PromptForgeEngine.PROFILES).map(p =>
          '<button type="button" class="v3-profile-btn' + (p.id === state.profile ? ' active' : '') + '" data-profile="' + p.id + '">' + esc(p.label) + '</button>'
        ).join('') +
        '<span id="v3BudgetWrap" style="display:none;align-items:center;gap:4px;">' +
        '<button type="button" class="v3-chip" data-budget="1500">1.5k tok</button>' +
        '<button type="button" class="v3-chip" data-budget="3000">3k tok</button></span></div>';

      // Smart Quiet Linter Card (hidden when clean!)
      const linterCard = document.createElement('div');
      linterCard.className = 'v3-linter';
      linterCard.id = 'v3LinterCard';
      linterCard.innerHTML =
        '<div class="v3-linter-head"><span class="v3-field-label">Spec Readiness &amp; Conflict Check</span></div>' +
        '<div class="v3-score-track"><div class="v3-score-fill" id="v3LinterFill" style="width:100%"></div></div>' +
        '<div class="v3-conflicts" id="v3LinterConflicts"></div>' +
        '<div class="v3-issues" id="v3LinterIssues"></div>' +
        '<div class="v3-patches" id="v3LinterPatches"></div>';

      // Collapsible Guardrails Drawer
      const guardDrawer = document.createElement('details');
      guardDrawer.className = 'v3-drawer';
      guardDrawer.innerHTML =
        '<summary><span id="v3GuardSummary">Guardrails (5/6 Active)</span><span style="color:var(--muted);">▾</span></summary>' +
        '<div class="v3-drawer-body"><div class="v3-pill-row">' +
        [
          ['antiHallucination', 'Anti-Hallucination'],
          ['cachePrefix', 'KV-Cache Prefix'],
          ['toolHygiene', 'Tool Hygiene'],
          ['strictTdd', 'Red→Green TDD'],
          ['decisionGate', 'Decision-Gate'],
          ['antiEcho', 'Anti-Echo'],
        ].map(([k, lbl]) =>
          '<button type="button" class="v3-guard-btn' + (state.guardrails[k] ? ' active' : '') + '" data-guard="' + k + '">' + esc(lbl) + '</button>'
        ).join('') + '</div></div>';

      // Collapsible Advanced Settings (tucks legacy accordions cleanly)
      const advDrawer = document.createElement('details');
      advDrawer.className = 'v3-drawer';
      advDrawer.innerHTML = '<summary><span>Advanced Settings (Backend, Params, Meta-Prompt)</span><span style="color:var(--muted);">▾</span></summary>';
      advDrawer.addEventListener('toggle', () => {
        if (legacyControls) legacyControls.classList.toggle('v3-adv-open', advDrawer.open);
      });

      ta.insertAdjacentElement('afterend', advDrawer);
      ta.insertAdjacentElement('afterend', guardDrawer);
      ta.insertAdjacentElement('afterend', linterCard);
      ta.insertAdjacentElement('afterend', profSec);
      ta.insertAdjacentElement('afterend', ctaBar);

      profSec.querySelectorAll('.v3-profile-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          state.profile = btn.dataset.profile;
          if (state.profile === 'multi-agent') state.guardrails.antiEcho = true;
          syncControls();
          runInstantCompile(false);
        });
      });
      profSec.querySelectorAll('[data-budget]').forEach(btn => {
        btn.addEventListener('click', () => { state.budget = Number(btn.dataset.budget); runInstantCompile(false); });
      });
      guardDrawer.querySelectorAll('.v3-guard-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          state.guardrails[btn.dataset.guard] = !state.guardrails[btn.dataset.guard];
          syncControls();
          runInstantCompile(false);
        });
      });
      ta.addEventListener('input', renderLinter);
    }

    // 3. Flagship Right Studio Bar (4 Clean Tabs + Verified Pill + Polish + Copy)
    const outputArea = document.getElementById('outputArea');
    if (outputArea && outputArea.parentElement) {
      const studioBar = document.createElement('div');
      studioBar.className = 'v3-studio-bar';
      studioBar.innerHTML =
        '<div class="v3-tabs-seg">' +
          '<button type="button" class="v3-tab-btn active" data-v3-tab="gold">Gold Prompt</button>' +
          '<button type="button" class="v3-tab-btn" data-v3-tab="kv">KV-Cache</button>' +
          '<button type="button" class="v3-tab-btn" data-v3-tab="arena">A/B Arena</button>' +
          '<button type="button" class="v3-tab-btn" data-v3-tab="export">Export</button>' +
        '</div>' +
        '<div class="v3-studio-actions">' +
          '<button type="button" class="v3-pill clickable ok" id="v3PreflightBtn">6/6 Verified</button>' +
          '<button type="button" class="v3-btn-secondary" id="v3PolishBtn">✨ Polish</button>' +
          '<button type="button" class="v3-btn-secondary" id="v3PolishAbortBtn" style="display:none;color:var(--amber);border-color:var(--amber);">■ Abort</button>' +
          '<button type="button" class="v3-btn-copy" id="v3CopyBtn">Copy Prompt</button>' +
        '</div>';

      outputArea.parentElement.insertBefore(studioBar, outputArea);

      const host = document.createElement('div');
      host.className = 'v3-output-host';
      host.id = 'v3OutputHost';
      outputArea.appendChild(host);

      studioBar.querySelectorAll('[data-v3-tab]').forEach(btn => {
        btn.addEventListener('click', () => { state.activeTab = btn.dataset.v3Tab; renderOutput(); });
      });
      document.getElementById('v3PreflightBtn').addEventListener('click', openPreflightDrawer);
      document.getElementById('v3PolishBtn').addEventListener('click', startLocalPolish);
      document.getElementById('v3PolishAbortBtn').addEventListener('click', () => { if (state.polishAbort) state.polishAbort.abort(); });
      document.getElementById('v3CopyBtn').addEventListener('click', copyActiveOutput);
    }

    // 4. Mount Clean Overlays
    const overlays = document.createElement('div');
    overlays.innerHTML =
      '<div class="v3-overlay" id="v3DiffModal" role="dialog" aria-label="Polish Diff"><div class="v3-modal">' +
        '<div class="v3-modal-head"><span>Local LLM Polish Diff (Static Prefix Locked)</span><span id="v3DiffValidation"></span></div>' +
        '<div class="v3-modal-body" id="v3DiffBody"></div>' +
        '<div class="v3-modal-foot">' +
          '<button type="button" class="v3-btn-secondary" id="v3DiffRevertBtn">Revert to Instant</button>' +
          '<button type="button" class="v3-btn-copy" id="v3DiffAcceptBtn">Accept Polished Suffix</button>' +
        '</div></div></div>' +

      '<div class="v3-overlay" id="v3PreflightDrawer" role="dialog" aria-label="Preflight Checklist"><div class="v3-modal" style="max-width:560px;">' +
        '<div class="v3-modal-head"><span>6-Point Static Preflight Verification</span><button type="button" class="v3-btn-secondary" id="v3PreflightCloseBtn">Close</button></div>' +
        '<div class="v3-modal-body" id="v3PreflightBody"></div></div></div>' +

      '<div class="v3-overlay" id="v3HistoryDrawer" role="dialog" aria-label="History"><div class="v3-modal">' +
        '<div class="v3-modal-head"><span>Compiled History (Last 25 · Diff &amp; Rollback)</span><button type="button" class="v3-btn-secondary" id="v3HistoryCloseBtn">Close</button></div>' +
        '<div class="v3-modal-body"><div id="v3HistoryList"></div><div id="v3HistDiffView" style="margin-top:12px;border-top:1px solid var(--border);padding-top:10px;"></div></div></div></div>' +

      '<div class="v3-overlay" id="v3CmdPalette" role="dialog" aria-label="Command Palette"><div class="v3-modal" style="max-width:520px;">' +
        '<div class="v3-modal-head"><span>Command Palette</span><span style="color:var(--muted-hi);font-size:12px;">ESC to close</span></div>' +
        '<div class="v3-modal-body"><input type="text" class="v3-cmd-input" id="v3CmdInput" placeholder="Search commands..." /><div id="v3CmdList"></div></div></div></div>';
    document.body.appendChild(overlays);

    document.getElementById('v3DiffRevertBtn').addEventListener('click', () => { state.pendingPolish = null; document.getElementById('v3DiffModal').classList.remove('open'); });
    document.getElementById('v3DiffAcceptBtn').addEventListener('click', () => {
      if (state.pendingPolish && state.compiled) {
        state.compiled.dynamicSuffix = state.pendingPolish.polishedSuffix;
        state.compiled.fullPrompt = state.compiled.staticPrefix + '\n\n---\n\n' + state.compiled.dynamicSuffix;
        renderOutput();
      }
      state.pendingPolish = null;
      document.getElementById('v3DiffModal').classList.remove('open');
    });
    document.getElementById('v3PreflightCloseBtn').addEventListener('click', () => document.getElementById('v3PreflightDrawer').classList.remove('open'));
    document.getElementById('v3HistoryCloseBtn').addEventListener('click', () => document.getElementById('v3HistoryDrawer').classList.remove('open'));
    document.getElementById('v3CmdInput').addEventListener('input', (e) => renderCmdList(e.target.value));

    document.addEventListener('keydown', (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openCmdPalette(); }
      else if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); runInstantCompile(true); }
      else if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'c') { e.preventDefault(); copyActiveOutput(); }
      else if (e.key === 'Escape') {
        ['v3CmdPalette', 'v3DiffModal', 'v3PreflightDrawer', 'v3HistoryDrawer'].forEach(id => {
          const el = document.getElementById(id);
          if (el) el.classList.remove('open');
        });
      }
    });

    // Pre-populate realistic Staff-Engineer example on cold load so the page NEVER looks empty!
    const restored = restoreShareState();
    const inp = document.getElementById('taskInput');
    if (!restored && inp && !inp.value.trim()) {
      inp.value = EXAMPLES[0].text;
    }
    syncControls();
    runInstantCompile(false);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountV3Ui);
  else mountV3Ui();
})();
