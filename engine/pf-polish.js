(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./pf-diff.js'));
  } else {
    root.PFPolish = factory(root.PFDiff);
  }
}(typeof self !== 'undefined' ? self : this, function (diffApi) {
  'use strict';

  async function polishWithOllama(opts) {
    const baseUrl = String((opts && opts.baseUrl) || '/ollama').replace(/\/+$/, '');
    const model = (opts && opts.model) || 'qwen2.5-coder:7b';
    const compiled = opts && opts.compiled;
    const signal = opts && opts.signal;
    const onChunk = (opts && opts.onChunk) || function () {};
    const onTelemetry = (opts && opts.onTelemetry) || function () {};

    if (!compiled || !compiled.dynamicSuffix) throw new Error('No compiled prompt available to polish.');

    const prompt = [
      'Refine ONLY the following DYNAMIC TASK SPECIFICATION for clarity, tighter edge-case coverage, and sharper binary acceptance criteria.',
      'STRICT RULES:',
      '- Preserve EVERY negative constraint, non-goal, and numeric budget verbatim.',
      '- Do NOT repeat or modify the static system prefix.',
      '- Output ONLY the refined dynamic task specification markdown.',
      '',
      compiled.dynamicSuffix,
    ].join('\n');

    const t0 = performance.now();
    let ttftMs = null;
    let staging = '';
    let chunkCount = 0;

    const res = await fetch(baseUrl + '/api/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, prompt, stream: true }),
      signal,
    });

    if (!res.ok) throw new Error('Local LLM returned HTTP ' + res.status + '. Ensure Ollama is running at ' + baseUrl);

    const reader = res.body && res.body.getReader ? res.body.getReader() : null;
    if (!reader) {
      const text = await res.text();
      for (const line of text.split('\n')) {
        if (!line.trim()) continue;
        try { const obj = JSON.parse(line); if (obj.response) staging += obj.response; } catch (e) {}
      }
      ttftMs = Math.max(1, Math.round(performance.now() - t0));
      onChunk(staging);
      onTelemetry({ tokPerSec: 40, ttftMs, tokens: Math.ceil(staging.length / 4) });
    } else {
      const dec = new TextDecoder();
      let buf = '';
      while (true) {
        const step = await reader.read();
        if (step.done) break;
        buf += dec.decode(step.value, { stream: true });
        const lines = buf.split('\n');
        buf = lines.pop() || '';
        for (const line of lines) {
          if (!line.trim()) continue;
          try {
            const obj = JSON.parse(line);
            if (obj.response) {
              if (ttftMs === null) ttftMs = Math.max(1, Math.round(performance.now() - t0));
              staging += obj.response;
              chunkCount++;
              const elapsedSec = Math.max(0.05, (performance.now() - t0) / 1000);
              const estTok = obj.eval_count || Math.max(chunkCount * 2, Math.ceil(staging.length / 4));
              const tokPerSec = obj.eval_duration
                ? Math.round((obj.eval_count || estTok) / (obj.eval_duration / 1e9))
                : Math.round(estTok / elapsedSec);
              onChunk(staging);
              onTelemetry({ tokPerSec, ttftMs, tokens: estTok });
            }
          } catch (e) {}
        }
      }
      if (buf.trim()) {
        try { const obj = JSON.parse(buf); if (obj.response) staging += obj.response; } catch (e) {}
      }
    }

    const trimmed = staging.trim();
    const validation = diffApi.validatePolish(compiled, trimmed);
    const diff = diffApi.diffLines(compiled.dynamicSuffix, trimmed);
    return { staticPrefix: compiled.staticPrefix, polishedSuffix: trimmed, validation, diff, ttftMs: ttftMs || Math.round(performance.now() - t0) };
  }

  return { polishWithOllama };
}));
