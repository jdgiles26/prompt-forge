(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./pf-diff.js'));
  } else {
    root.PFPolish = factory(root.PFDiff);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (PFDiff) {
  'use strict';

  function createPolishController() {
    let abortCtrl = null;

    function abort() {
      if (abortCtrl) {
        try { abortCtrl.abort(); } catch (_) {}
        abortCtrl = null;
      }
    }

    async function polishDynamicSuffix(opts) {
      abort();
      abortCtrl = new AbortController();
      const signal = abortCtrl.signal;

      const baseUrl = (opts.ollamaUrl || '/ollama').replace(/\/+$/, '');
      const model = opts.model || 'qwen2.5-coder:7b';
      const compiled = opts.compiled;
      const onChunk = typeof opts.onChunk === 'function' ? opts.onChunk : function () {};

      const prompt = [
        'Refine ONLY the following Dynamic Task Suffix for clarity and precision.',
        'STRICT RULES: Preserve every section header (## OBJECTIVE, ## VERIFICATION), every numeric budget, and every negative constraint verbatim.',
        'Return ONLY the refined markdown.',
        '',
        compiled.dynamicSuffix,
      ].join('\n');

      const t0 = performance.now();
      let ttftMs = null;
      let buffer = '';
      let tokenCount = 0;

      const res = await fetch(baseUrl + '/api/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, prompt, stream: true }),
        signal,
      });

      if (!res.ok) throw new Error('Local LLM returned HTTP ' + res.status);

      if (res.body && typeof res.body.getReader === 'function') {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let remainder = '';
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          remainder += decoder.decode(value, { stream: true });
          const lines = remainder.split('\n');
          remainder = lines.pop() || '';
          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed) continue;
            try {
              const obj = JSON.parse(trimmed);
              if (obj.response) {
                if (ttftMs === null) ttftMs = Math.round(performance.now() - t0);
                buffer += obj.response;
                tokenCount += Math.max(1, Math.ceil(obj.response.length / 4));
                const elapsedSec = Math.max(0.001, (performance.now() - t0) / 1000);
                onChunk({ buffer, ttftMs, tokPerSec: Number((tokenCount / elapsedSec).toFixed(1)) });
              }
            } catch (_) {}
          }
        }
        if (remainder.trim()) {
          try {
            const obj = JSON.parse(remainder.trim());
            if (obj.response) buffer += obj.response;
          } catch (_) {}
        }
      } else {
        const text = await res.text();
        for (const line of text.split('\n')) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          try {
            const obj = JSON.parse(trimmed);
            if (obj.response) buffer += obj.response;
          } catch (_) {}
        }
        ttftMs = Math.round(performance.now() - t0);
        tokenCount = Math.max(1, Math.ceil(buffer.length / 4));
      }

      const elapsedSec = Math.max(0.001, (performance.now() - t0) / 1000);
      const validation = PFDiff.validatePolish(compiled.dynamicSuffix, buffer, compiled.analysis);
      const diff = PFDiff.diffLines(compiled.dynamicSuffix, buffer);
      abortCtrl = null;

      return {
        polishedSuffix: buffer,
        ttftMs: ttftMs || 0,
        tokPerSec: Number((tokenCount / elapsedSec).toFixed(1)),
        validation,
        diff,
      };
    }

    return { polishDynamicSuffix, abort };
  }

  return { createPolishController };
});
