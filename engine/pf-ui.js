(function () {
  'use strict';

  const LS_HISTORY = 'pf_v3_history';
  const MAX_HISTORY = 25;

  let currentCompiled = null;
  let currentFormat = 'markdown';
  let splitViewOpen = false;
  let activePolish = null;
  let polishCtrl = null;
  let lintTimer = null;
  let cmdSelectedIdx = 0;

  function $(id) { return document.getElementById(id); }
  function setV3Status(state, text) {
    const pill = $('statusPill');
    const st = $('statusText');
    if (pill) pill.className = 'status-pill ' + (state || 'live');
    if (st) st.textContent = text;
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getEngine() {
    return window.PromptForgeEngine;
  }

  function getActiveMode() {
    const projBtn = $('modeProject');
    return (projBtn && projBtn.classList.contains('active')) ? 'project' : 'single';
  }

  function getActiveGuardrails() {
    const readCb = (id, fallback) => {
      const el = $(id);
      return el ? !!el.checked : fallback;
    };
    return {
      antiHallucination: readCb('v3GrAntiHalluc', true),
      cachePrefix: readCb('v3GrCachePrefix', true),
      toolHygiene: readCb('v3GrToolHygiene', true),
      strictTdd: readCb('v3GrStrictTdd', true),
      decisionGates: readCb('v3GrDecisionGates', true),
      antiEcho: readCb('v3GrAntiEcho', false),
      uiVerify: readCb('v3GrUiVerify', false),
    };
  }

  function getActiveOptions() {
    const profileSel = $('v3ProfileSelect');
    const budgetSel = $('v3BudgetSelect');
    const tplSel = $('templateSel');
    const profile = profileSel ? profileSel.value : 'claude-code';
    const budget = budgetSel ? parseInt(budgetSel.value, 10) || 8000 : 8000;
    const template = (tplSel && tplSel.value) ? tplSel.value : 'auto';
    return {
      profile,
      budget,
      template,
      mode: getActiveMode(),
      guardrails: getActiveGuardrails(),
    };
  }

  function renderLinter(rawText) {
    const eng = getEngine();
    if (!eng) return null;
    const analysis = eng.analyzeTask(rawText);
    const lint = eng.lintSpec(rawText, analysis);

    const scoreColor = lint.score >= 85 ? 'var(--green)' : lint.score >= 55 ? 'var(--amber)' : 'var(--red)';
    const scoreEl = $('v3SpecScore');
    if (scoreEl) {
      scoreEl.textContent = 'Spec Readiness: ' + lint.score + '/100 (' + lint.grade + ')';
      scoreEl.style.color = scoreColor;
    }
    const specPill = $('v3SpecPill');
    if (specPill) {
      specPill.textContent = 'Spec Readiness: ' + lint.score + '/100';
      specPill.style.borderColor = scoreColor;
      specPill.style.color = scoreColor;
    }

    const rulesEl = $('v3LintRules');
    if (rulesEl) {
      rulesEl.textContent = '';
      for (const r of lint.rules) {
        const chip = document.createElement('span');
        chip.className = 'v3-rule-chip ' + (r.pass ? 'pass' : 'fail');
        chip.textContent = (r.pass ? '✓ ' : '✗ ') + r.label + ' (' + r.earned + '/' + r.max + ')';
        rulesEl.appendChild(chip);
      }
    }

    const patchesEl = $('v3LintPatches');
    if (patchesEl) {
      patchesEl.textContent = '';
      if (lint.patches.length === 0) {
        const okSpan = document.createElement('span');
        okSpan.className = 'v3-lint-ok';
        okSpan.textContent = 'All spec checks green.';
        patchesEl.appendChild(okSpan);
      } else {
        for (const p of lint.patches) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'v3-patch-btn';
          btn.textContent = p.label;
          btn.title = p.snippet;
          btn.addEventListener('click', function () {
            const ta = $('taskInput');
            if (!ta) return;
            ta.value = eng.applyPatch(ta.value, p);
            ta.dispatchEvent(new Event('input', { bubbles: true }));
            renderLinter(ta.value);
          });
          patchesEl.appendChild(btn);
        }
      }
    }

    const issuesEl = $('v3LintIssues');
    if (issuesEl) {
      issuesEl.textContent = '';
      for (const iss of lint.issues.slice(0, 3)) {
        const div = document.createElement('div');
        div.className = 'v3-lint-issue sev-' + iss.severity;
        div.textContent = '[' + iss.severity.toUpperCase() + '] ' + iss.message;
        issuesEl.appendChild(div);
      }
    }

    return lint;
  }

  function getFormattedOutput(compiled, format) {
    const eng = getEngine();
    if (!compiled || !eng) return '';
    switch (format) {
      case 'claude-xml': return eng.exporters.toClaudeXml(compiled);
      case 'anthropic-json': return eng.exporters.toAnthropicJson(compiled);
      case 'openai-json': return eng.exporters.toOpenAiJson(compiled);
      case 'repo-rules': return eng.exporters.toRepoRules(compiled);
      case 'cli': return eng.exporters.toCliCommand(compiled);
      case 'modules': return eng.exporters.toExecutableModulesText(compiled);
      case 'files':
        if (compiled.files && compiled.files.length) {
          return compiled.files.map(f => '=== FILE: ' + f.path + ' ===\n' + f.content + '=== END FILE ===').join('\n\n');
        }
        return 'Switch Mode to "Complete Project Pkg" and click Forge to inspect all 23+ generated files.';
      case 'markdown':
      default:
        return eng.exporters.toMarkdown(compiled);
    }
  }

  function renderCompiledOutput(compiled) {
    currentCompiled = compiled;
    window.__v3Compiled = compiled;

    const outContent = $('outputContent');
    const placeholder = $('outputPlaceholder');
    const outCount = $('outputCount');
    const outCharCount = $('outputCharCount');
    const zipBtn = $('zipBtn');
    const regenBtn = $('regenBtn');
    const refineBtn = $('refineBtn');

    const formatted = getFormattedOutput(compiled, currentFormat);

    if (placeholder) placeholder.style.display = 'none';
    if (outContent) {
      outContent.style.display = splitViewOpen ? 'none' : 'block';
      // Strict XSS safety: always textContent
      outContent.textContent = formatted;
    }

    if (outCount) {
      outCount.textContent = formatted.length + ' chars · ~' + compiled.tokens.totalTokens + ' tok';
    }
    if (outCharCount) {
      outCharCount.textContent = formatted.length + ' chars · #' + compiled.prefixHash;
    }
    if (zipBtn) {
      zipBtn.style.display = (compiled.mode === 'project' && compiled.files.length > 0) ? '' : 'none';
    }
    if (regenBtn) regenBtn.disabled = false;
    if (refineBtn) refineBtn.disabled = false;

    // Dual status pills
    const cachePill = $('v3CachePill');
    if (cachePill) {
      cachePill.textContent = 'Prefix Cache: ' + compiled.tokens.prefixRatio + '% · #' + compiled.prefixHash + ' · ~' + compiled.tokens.staticTokens + ' tok';
    }
    const compilePill = $('v3CompilePill');
    if (compilePill) {
      compilePill.textContent = 'Compile: ' + compiled.ms + 'ms';
    }

    // Split KV-Cache View panes & eligibility badges
    const staticPane = $('v3StaticPrefixPane');
    const dynPane = $('v3DynamicSuffixPane');
    if (staticPane) staticPane.textContent = compiled.staticPrefix;
    if (dynPane) dynPane.textContent = compiled.dynamicSuffix;

    const badgesEl = $('v3CacheBadges');
    if (badgesEl) {
      badgesEl.textContent = '';
      const defs = [
        ['Anthropic Cache (>=1024 tok)', compiled.cacheEligibility.anthropicEligible],
        ['OpenAI Cache (>=1024 tok)', compiled.cacheEligibility.openaiEligible],
        ['Local vLLM / llama.cpp', compiled.cacheEligibility.localEligible],
      ];
      for (const [label, ok] of defs) {
        const b = document.createElement('span');
        b.className = 'v3-cache-badge ' + (ok ? 'ok' : 'warn');
        b.textContent = (ok ? '✓ ' : '• ') + label;
        badgesEl.appendChild(b);
      }
    }

    renderLinter(compiled.analysis.raw);
  }

  function loadHistory() {
    try {
      const raw = localStorage.getItem(LS_HISTORY);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (_) {
      return [];
    }
  }

  function saveHistoryEntry(compiled) {
    try {
      const list = loadHistory();
      const entry = {
        id: Date.now() + '-' + Math.random().toString(36).slice(2, 6),
        ts: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
        task: compiled.analysis.raw,
        title: compiled.analysis.title,
        profile: compiled.profile,
        mode: compiled.mode,
        score: compiled.lint.score,
        prefixHash: compiled.prefixHash,
        output: compiled.fullPrompt,
      };
      list.unshift(entry);
      const capped = list.slice(0, MAX_HISTORY);
      while (capped.length > 0) {
        try {
          localStorage.setItem(LS_HISTORY, JSON.stringify(capped));
          break;
        } catch (_) {
          capped.pop();
        }
      }
    } catch (_) {}
  }

  function renderDiffInto(container, diffHunks) {
    if (!container) return;
    container.textContent = '';
    for (const h of diffHunks) {
      const line = document.createElement('div');
      line.className = 'v3-diff-line diff-' + h.type;
      const prefix = h.type === 'add' ? '+ ' : h.type === 'del' ? '- ' : '  ';
      line.textContent = prefix + h.text;
      container.appendChild(line);
    }
  }

  function renderHistoryDrawer() {
    const listEl = $('v3HistoryList');
    const diffEl = $('v3HistoryDiff');
    if (!listEl) return;
    const entries = loadHistory();
    listEl.textContent = '';

    if (!entries.length) {
      const empty = document.createElement('div');
      empty.className = 'v3-empty';
      empty.textContent = 'No v3 forge runs yet.';
      listEl.appendChild(empty);
      return;
    }

    const eng = getEngine();
    for (const entry of entries) {
      const card = document.createElement('div');
      card.className = 'v3-hist-item';

      const meta = document.createElement('div');
      meta.className = 'v3-hist-meta';
      meta.textContent = entry.ts + ' · ' + entry.profile + ' · ' + entry.score + '/100 · #' + entry.prefixHash;

      const title = document.createElement('div');
      title.className = 'v3-hist-title';
      title.textContent = entry.title;

      const actions = document.createElement('div');
      actions.className = 'v3-hist-actions';

      const diffBtn = document.createElement('button');
      diffBtn.type = 'button';
      diffBtn.className = 'btn btn-ghost btn-small v3-hist-diff-btn';
      diffBtn.textContent = '⇄ Diff vs Current';
      diffBtn.addEventListener('click', function () {
        const curText = currentCompiled ? currentCompiled.fullPrompt : '';
        const hunks = eng.diffLines(entry.output, curText);
        renderDiffInto(diffEl, hunks);
      });

      const restoreBtn = document.createElement('button');
      restoreBtn.type = 'button';
      restoreBtn.className = 'btn btn-amber btn-small v3-hist-restore-btn';
      restoreBtn.textContent = '↺ Rollback';
      restoreBtn.addEventListener('click', function () {
        const ta = $('taskInput');
        if (ta) ta.value = entry.task;
        const prof = $('v3ProfileSelect');
        if (prof && entry.profile) prof.value = entry.profile;
        runInstantForge();
        const drawer = $('v3HistoryDrawer');
        if (drawer) drawer.classList.add('hidden');
      });

      actions.appendChild(diffBtn);
      actions.appendChild(restoreBtn);
      card.appendChild(meta);
      card.appendChild(title);
      card.appendChild(actions);
      listEl.appendChild(card);
    }
  }

  function runInstantForge() {
    const eng = getEngine();
    const ta = $('taskInput');
    if (!eng || !ta) return;
    const rawTask = ta.value || '';
    const opts = getActiveOptions();
    const compiled = eng.compilePrompt(rawTask, opts);
    renderCompiledOutput(compiled);
    saveHistoryEntry(compiled);
    setV3Status('live', 'INSTANT READY · ' + compiled.ms + 'ms');
    return compiled;
  }

  function setFormat(fmt) {
    currentFormat = fmt;
    document.querySelectorAll('#v3FormatTabs [data-v3-format]').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-v3-format') === fmt);
    });
    if (fmt === 'files' && currentCompiled && currentCompiled.mode === 'project') {
      splitViewOpen = false;
      const sv = $('v3SplitView');
      if (sv) sv.classList.add('hidden');
    }
    if (currentCompiled) {
      renderCompiledOutput(currentCompiled);
    }
  }

  function toggleSplitView() {
    splitViewOpen = !splitViewOpen;
    const sv = $('v3SplitView');
    const out = $('outputContent');
    const btn = $('v3SplitToggleBtn');
    if (sv) sv.classList.toggle('hidden', !splitViewOpen);
    if (out && currentCompiled) out.style.display = splitViewOpen ? 'none' : 'block';
    if (btn) btn.classList.toggle('active', splitViewOpen);
  }

  async function runPolishWithLocalLlm() {
    const eng = getEngine();
    if (!eng) return;
    if (!currentCompiled) runInstantForge();
    if (!currentCompiled) return;

    if (!polishCtrl) polishCtrl = eng.createPolishController();

    const diffPanel = $('v3PolishDiffPanel');
    const telemetry = $('v3PolishTelemetry');
    const badge = $('v3PolishValidationBadge');
    const diffBody = $('v3PolishDiffBody');
    const abortBtn = $('v3PolishAbortBtn');

    if (diffPanel) diffPanel.classList.remove('hidden');
    if (abortBtn) abortBtn.disabled = false;
    if (telemetry) telemetry.textContent = 'Streaming Dynamic Suffix (Static Prefix LOCKED)...';
    if (badge) { badge.textContent = 'STREAMING'; badge.className = 'v3-val-badge'; }

    const ollamaUrlEl = $('ollamaUrl');
    const ollamaModelEl = $('ollamaModel');
    const ollamaUrl = ollamaUrlEl ? ollamaUrlEl.value.trim() : '/ollama';
    const model = (ollamaModelEl && ollamaModelEl.value) ? ollamaModelEl.value : 'qwen2.5-coder:7b';

    try {
      const result = await polishCtrl.polishDynamicSuffix({
        ollamaUrl,
        model,
        compiled: currentCompiled,
        onChunk: function (info) {
          if (telemetry) {
            telemetry.textContent = 'TTFT: ' + info.ttftMs + 'ms · ' + info.tokPerSec + ' tok/s (Static Prefix LOCKED)';
          }
        },
      });
      activePolish = result;
      if (telemetry) {
        telemetry.textContent = 'Done · TTFT: ' + result.ttftMs + 'ms · ' + result.tokPerSec + ' tok/s';
      }
      if (badge) {
        badge.textContent = result.validation.valid
          ? 'VALID · PASS (0 drops)'
          : 'FAILED · ' + result.validation.violations.join('; ');
        badge.className = 'v3-val-badge ' + (result.validation.valid ? 'pass' : 'fail');
      }
      renderDiffInto(diffBody, result.diff);
    } catch (err) {
      if (telemetry) {
        telemetry.textContent = (err && err.name === 'AbortError')
          ? 'Polish aborted — Instant output untouched.'
          : 'Local LLM unavailable (' + (err && err.message ? err.message : err) + ') — Instant output untouched.';
      }
      if (badge) {
        badge.textContent = 'FALLBACK · INSTANT';
        badge.className = 'v3-val-badge warn';
      }
    } finally {
      if (abortBtn) abortBtn.disabled = true;
    }
  }

  function acceptPolish() {
    if (!activePolish || !currentCompiled) return;
    const updated = Object.assign({}, currentCompiled, {
      dynamicSuffix: activePolish.polishedSuffix,
      fullPrompt: currentCompiled.staticPrefix + '\n\n---\n\n' + activePolish.polishedSuffix,
    });
    renderCompiledOutput(updated);
    const panel = $('v3PolishDiffPanel');
    if (panel) panel.classList.add('hidden');
  }

  function revertPolish() {
    activePolish = null;
    const panel = $('v3PolishDiffPanel');
    if (panel) panel.classList.add('hidden');
    if (currentCompiled) renderCompiledOutput(currentCompiled);
  }

  function shareLink() {
    const eng = getEngine();
    const ta = $('taskInput');
    if (!eng || !ta) return;
    const opts = getActiveOptions();
    const hash = eng.exporters.encodeShareState({
      task: ta.value,
      profile: opts.profile,
      guardrails: opts.guardrails,
      template: opts.template,
      mode: opts.mode,
      budget: opts.budget,
    });
    window.location.hash = hash;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(window.location.href).catch(function () {});
    }
    if (typeof window.toast === 'function') window.toast('Share link copied to URL hash');
  }

  function restoreFromUrlHash() {
    const eng = getEngine();
    if (!eng || !window.location.hash.includes('#pf=')) return false;
    const state = eng.exporters.decodeShareState(window.location.hash);
    if (!state) return false;
    const ta = $('taskInput');
    if (ta && typeof state.task === 'string') ta.value = state.task;
    const prof = $('v3ProfileSelect');
    if (prof && state.profile) prof.value = state.profile;
    const bud = $('v3BudgetSelect');
    if (bud && state.budget) bud.value = String(state.budget);
    if (state.mode === 'project' && typeof window.setMode === 'function') window.setMode('project');
    renderLinter(state.task || '');
    return true;
  }

  // Command Palette (Ctrl+K / Cmd+K)
  const COMMANDS = [
    { label: 'Forge Prompt (Instant v3)', run: () => runInstantForge() },
    { label: 'Copy Current Output', run: () => { if (typeof window.copyOutput === 'function') window.copyOutput(); } },
    { label: 'Share Link (#pf=...)', run: () => shareLink() },
    { label: 'Toggle Split KV-Cache View', run: () => toggleSplitView() },
    { label: 'Polish Dynamic Suffix with Local LLM', run: () => runPolishWithLocalLlm() },
    { label: 'Format: Markdown', run: () => setFormat('markdown') },
    { label: 'Format: Claude XML', run: () => setFormat('claude-xml') },
    { label: 'Format: Anthropic Messages API JSON', run: () => setFormat('anthropic-json') },
    { label: 'Format: OpenAI Chat API JSON', run: () => setFormat('openai-json') },
    { label: 'Format: Repo Rules (CLAUDE.md)', run: () => setFormat('repo-rules') },
    { label: 'Format: CLI Command (POSIX Heredoc)', run: () => setFormat('cli') },
    { label: 'Format: Executable Modules (Schema + Playwright)', run: () => setFormat('modules') },
    { label: 'Open v3 History & Diff Drawer', run: () => { renderHistoryDrawer(); $('v3HistoryDrawer')?.classList.remove('hidden'); } },
  ];

  function getFilteredCommands(q) {
    const low = String(q || '').trim().toLowerCase();
    return low ? COMMANDS.filter(c => c.label.toLowerCase().includes(low)) : COMMANDS;
  }

  function renderCmdList() {
    const list = $('v3CmdList');
    const inp = $('v3CmdInput');
    if (!list) return;
    const matches = getFilteredCommands(inp ? inp.value : '');
    if (cmdSelectedIdx >= matches.length) cmdSelectedIdx = 0;
    list.textContent = '';
    matches.forEach((cmd, idx) => {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'v3-cmd-item' + (idx === cmdSelectedIdx ? ' active' : '');
      item.textContent = cmd.label;
      item.addEventListener('click', function () {
        closeCmdPalette();
        cmd.run();
      });
      list.appendChild(item);
    });
  }

  function openCmdPalette() {
    const pal = $('v3CmdPalette');
    const inp = $('v3CmdInput');
    if (!pal) return;
    pal.classList.remove('hidden');
    cmdSelectedIdx = 0;
    if (inp) { inp.value = ''; inp.focus(); }
    renderCmdList();
  }

  function closeCmdPalette() {
    const pal = $('v3CmdPalette');
    if (pal) pal.classList.add('hidden');
  }

  let _v3Bound = false;
  function bindEvents() {
    if (_v3Bound) {
      window.setBackend('instant');
      return;
    }
    _v3Bound = true;
    // Wrap existing window.forge so Instant Engine is default & <5ms
    const origForge = window.forge;
    window.forge = async function () {
      const isInstant = !window.v3Backend || window.v3Backend === 'instant';
      if (isInstant) {
        return runInstantForge();
      }
      if (typeof origForge === 'function') {
        return origForge.apply(this, arguments);
      }
    };

    // Wrap setBackend to support 'instant'
    const origSetBackend = window.setBackend;
    window.setBackend = function (b) {
      window.v3Backend = b;
      const btnInst = $('btnInstant');
      if (btnInst) btnInst.classList.toggle('active', b === 'instant');
      if (b === 'instant') {
        ['btnOllama', 'btnBrowser', 'btnHF'].forEach(id => $(id)?.classList.remove('active'));
        ['ollamaConfig', 'browserConfig', 'hfConfig'].forEach(id => $(id)?.classList.remove('visible'));
        const badge = $('backendBadge');
        if (badge) badge.textContent = 'INSTANT v3';
        setV3Status('live', 'INSTANT READY');
        return;
      }
      if (typeof origSetBackend === 'function') origSetBackend(b);
    };

    // Wrap downloadZip so instant project mode uses compiled.files reliably
    const origDownloadZip = window.downloadZip;
    window.downloadZip = async function () {
      if (currentCompiled && currentCompiled.mode === 'project' && currentCompiled.files.length && typeof window.__pfInternals === 'object' && typeof window.__pfInternals.buildProjectZip === 'function') {
        const files = currentCompiled.files.map(f => ({ path: f.path, body: f.content }));
        const blob = await window.__pfInternals.buildProjectZip({
          files,
          task: currentCompiled.analysis.raw,
          manifest: {
            version: '3.0.0',
            mode: 'project',
            backend: 'instant',
            profile: currentCompiled.profile,
            prefixHash: currentCompiled.prefixHash,
            task: currentCompiled.analysis.raw,
          },
        });
        const safeName = (currentCompiled.analysis.slug || 'promptforge-project') + '.zip';
        window.__pfInternals.saveBlob(blob, safeName);
        if (typeof window.toast === 'function') window.toast('Packaged ' + files.length + ' files');
        return;
      }
      if (typeof origDownloadZip === 'function') return origDownloadZip.apply(this, arguments);
    };

    // Debounced live linter on taskInput
    const ta = $('taskInput');
    if (ta) {
      ta.addEventListener('input', function () {
        clearTimeout(lintTimer);
        lintTimer = setTimeout(function () {
          renderLinter(ta.value);
        }, 80);
      });
    }

    // Format switcher tabs
    document.querySelectorAll('#v3FormatTabs [data-v3-format]').forEach(btn => {
      btn.addEventListener('click', function () {
        setFormat(btn.getAttribute('data-v3-format'));
      });
    });

    $('v3SplitToggleBtn')?.addEventListener('click', toggleSplitView);
    $('v3PolishBtn')?.addEventListener('click', runPolishWithLocalLlm);
    $('v3PolishAbortBtn')?.addEventListener('click', () => polishCtrl && polishCtrl.abort());
    $('v3PolishAcceptBtn')?.addEventListener('click', acceptPolish);
    $('v3PolishRevertBtn')?.addEventListener('click', revertPolish);
    $('v3ShareLinkBtn')?.addEventListener('click', shareLink);
    $('v3HistoryBtn')?.addEventListener('click', () => {
      renderHistoryDrawer();
      $('v3HistoryDrawer')?.classList.toggle('hidden');
    });
    $('v3HistoryCloseBtn')?.addEventListener('click', () => $('v3HistoryDrawer')?.classList.add('hidden'));
    $('v3CmdOpenBtn')?.addEventListener('click', openCmdPalette);
    $('v3CmdCloseBtn')?.addEventListener('click', closeCmdPalette);

    // Command palette keyboard handling
    document.addEventListener('keydown', function (e) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        const pal = $('v3CmdPalette');
        if (pal && !pal.classList.contains('hidden')) closeCmdPalette();
        else openCmdPalette();
        return;
      }
      const pal = $('v3CmdPalette');
      if (pal && !pal.classList.contains('hidden')) {
        const matches = getFilteredCommands($('v3CmdInput')?.value || '');
        if (e.key === 'Escape') {
          e.preventDefault();
          closeCmdPalette();
        } else if (e.key === 'ArrowDown') {
          e.preventDefault();
          cmdSelectedIdx = (cmdSelectedIdx + 1) % Math.max(1, matches.length);
          renderCmdList();
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          cmdSelectedIdx = (cmdSelectedIdx - 1 + Math.max(1, matches.length)) % Math.max(1, matches.length);
          renderCmdList();
        } else if (e.key === 'Enter') {
          e.preventDefault();
          if (matches[cmdSelectedIdx]) {
            const cmd = matches[cmdSelectedIdx];
            closeCmdPalette();
            cmd.run();
          }
        }
      }
    });

    $('v3CmdInput')?.addEventListener('input', function () {
      cmdSelectedIdx = 0;
      renderCmdList();
    });

    // Set Instant Engine as default immediately with zero Ollama calls
    window.setBackend('instant');
    const restored = restoreFromUrlHash();
    if (!restored && ta) {
      renderLinter(ta.value || '');
    }
  }

  window.addEventListener('load', function () { bindEvents(); });
  if (document.readyState !== 'loading') { setTimeout(bindEvents, 0); }

  window.PFv3UI = {
    runInstantForge,
    setFormat,
    toggleSplitView,
    openCmdPalette,
    closeCmdPalette,
    escapeHtml,
  };
})();
