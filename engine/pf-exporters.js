(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.PFExporters = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function escapeXml(str) {
    return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function toMarkdown(compiled) {
    return compiled.fullPrompt || (compiled.staticPrefix + '\n\n---\n\n' + compiled.dynamicSuffix);
  }

  function toClaudeXml(compiled) {
    return [
      '<promptforge_artifact version="3.0" prefix_hash="' + compiled.prefixHash + '">',
      '  <system_prefix>',
      escapeXml(compiled.staticPrefix),
      '  </system_prefix>',
      '  <task>',
      escapeXml(compiled.dynamicSuffix),
      '  </task>',
      '</promptforge_artifact>',
    ].join('\n');
  }

  function toAnthropicJson(compiled) {
    return JSON.stringify({
      model: 'claude-sonnet-4-20250514',
      max_tokens: 4096,
      system: [{ type: 'text', text: compiled.staticPrefix, cache_control: { type: 'ephemeral' } }],
      messages: [{ role: 'user', content: compiled.dynamicSuffix }],
      metadata: {
        promptforge_version: '3.0',
        prefix_hash: compiled.prefixHash,
        static_tokens: compiled.tokens.staticTokens,
        dynamic_tokens: compiled.tokens.dynamicTokens,
      },
    }, null, 2);
  }

  function toOpenAiJson(compiled) {
    return JSON.stringify({
      model: 'gpt-5',
      prompt_cache_key: 'pf-' + compiled.prefixHash,
      messages: [
        { role: 'system', content: compiled.staticPrefix },
        { role: 'user', content: compiled.dynamicSuffix },
      ],
    }, null, 2);
  }

  function toRepoRules(compiled) {
    return [
      '# === CLAUDE.md / AGENTS.md / .cursor/rules ===',
      '# Prefix Hash: #' + compiled.prefixHash,
      '',
      compiled.staticPrefix,
      '',
      '# Active Task Spec',
      compiled.dynamicSuffix,
    ].join('\n');
  }

  function pickSafeDelimiter(body) {
    let delim = 'PROMPTFORGE_EOF';
    let idx = 1;
    while (String(body || '').includes(delim)) {
      delim = 'PROMPTFORGE_EOF_' + idx;
      idx++;
    }
    return delim;
  }

  function toCliCommand(compiled) {
    const body = compiled.staticPrefix + '\n\n---\n\n' + compiled.dynamicSuffix;
    const delim = pickSafeDelimiter(body);
    return [
      '# Shell-injection-safe POSIX single-quoted heredoc (Claude Code)',
      'claude -p "$(cat <<\'' + delim + '\'',
      body,
      delim,
      ')"',
      '',
      '# Equivalent for OpenAI Codex CLI',
      'codex exec "$(cat <<\'' + delim + '\'',
      body,
      delim,
      ')"',
    ].join('\n');
  }

  function toExecutableModulesText(compiled) {
    const m = compiled.modules || {};
    const parts = [];
    if (m.decisionGate) {
      parts.push('=== DECISION-GATE JSON SCHEMA (Draft 2020-12) ===\n' + JSON.stringify(m.decisionGate.jsonSchema, null, 2));
      parts.push('=== DECISION-GATE YAML ===\n' + m.decisionGate.yaml);
    }
    if (m.antiEcho) {
      parts.push('=== ANTI-ECHO BLIND-VERIFIER CONTRACT ===\n' + JSON.stringify(m.antiEcho, null, 2));
    } else {
      parts.push('=== ANTI-ECHO CONTRACT ===\n(Gated off for profile "' + compiled.profile + '". Select multi-agent profile or enable Anti-Echo toggle to emit.)');
    }
    if (m.visualPack) {
      parts.push('=== RUNNABLE PLAYWRIGHT VISUAL PACK (' + m.visualPack.filename + ') ===\n' + m.visualPack.code);
    } else {
      parts.push('=== VISUAL VERIFICATION PACK ===\n(Gated off — no UI/frontend target detected. Enable UI Verification toggle to emit tests/visual.spec.mjs.)');
    }
    return parts.join('\n\n');
  }

  function toBase64Url(str) {
    if (typeof Buffer !== 'undefined') {
      return Buffer.from(str, 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    }
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function fromBase64Url(b64u) {
    let b64 = String(b64u || '').replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4) b64 += '=';
    if (typeof Buffer !== 'undefined') {
      return Buffer.from(b64, 'base64').toString('utf8');
    }
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  function encodeShareState(state) {
    const clean = {
      task: typeof state.task === 'string' ? state.task : '',
      profile: state.profile || 'claude-code',
      guardrails: state.guardrails || {},
      template: state.template || 'auto',
      mode: state.mode === 'project' ? 'project' : 'single',
      budget: typeof state.budget === 'number' ? state.budget : 3000,
    };
    return '#pf=' + toBase64Url(JSON.stringify(clean));
  }

  function decodeShareState(hash) {
    try {
      const s = String(hash || '');
      const idx = s.indexOf('#pf=');
      if (idx === -1) return null;
      const payload = s.slice(idx + 4).split('&')[0].trim();
      if (!payload || !/^[A-Za-z0-9_-]+$/.test(payload)) return null;
      const parsed = JSON.parse(fromBase64Url(payload));
      if (!parsed || typeof parsed !== 'object') return null;
      return parsed;
    } catch (_) {
      return null;
    }
  }

  return {
    toMarkdown,
    toClaudeXml,
    toAnthropicJson,
    toOpenAiJson,
    toRepoRules,
    toCliCommand,
    toExecutableModulesText,
    encodeShareState,
    decodeShareState,
  };
});
