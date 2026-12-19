(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.PFExporters = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function pickHeredocDelimiter(text) {
    let delim = 'PROMPTFORGE_EOF';
    let idx = 1;
    while (text.includes(delim)) {
      delim = 'PROMPTFORGE_EOF_' + idx;
      idx++;
    }
    return delim;
  }

  function exportFormat(compiled, format) {
    if (!compiled) return '';
    const sp = compiled.staticPrefix || '';
    const ds = compiled.dynamicSuffix || '';
    const full = compiled.fullPrompt || (sp + '\n\n---\n\n' + ds);
    const meta = compiled.profileMeta || { model: 'claude-sonnet-4-6', rulesFile: 'CLAUDE.md' };

    switch (format) {
      case 'markdown':
        return full;
      case 'claude-xml':
        return [
          '<prompt_package prefix_hash="' + compiled.prefixHash + '" readiness="' + (compiled.lint ? compiled.lint.score : 0) + '">',
          '<system_prefix cache_control="ephemeral">',
          sp,
          '</system_prefix>',
          '<task>',
          ds,
          '</task>',
          '</prompt_package>',
        ].join('\n');
      case 'anthropic-json':
        return JSON.stringify({
          model: meta.model || 'claude-sonnet-4-6',
          max_tokens: 8192,
          system: [{ type: 'text', text: sp, cache_control: { type: 'ephemeral' } }],
          messages: [{ role: 'user', content: ds }],
        }, null, 2);
      case 'openai-json':
        return JSON.stringify({
          model: compiled.profile === 'codex' ? 'gpt-5.2-codex' : 'gpt-5.2',
          messages: [
            { role: 'system', content: sp },
            { role: 'user', content: ds },
          ],
        }, null, 2);
      case 'repo-rules':
        if (compiled.profile === 'cursor') {
          const lang = (compiled.ast && compiled.ast.language) || 'TypeScript';
          const globs = lang === 'Python' ? '["**/*.py"]' : lang === 'Rust' ? '["**/*.rs"]' : lang === 'Go' ? '["**/*.go"]' : '["**/*.ts", "**/*.tsx", "**/*.js"]';
          return '---\ndescription: PromptForge Architect v3 Rules (' + compiled.ast.slug + ')\nglobs: ' + globs + '\nalwaysApply: true\n---\n\n' + sp + '\n\n' + ds;
        }
        return '# ' + (meta.rulesFile || 'CLAUDE.md') + ' — ' + compiled.ast.slug + '\n\n' + sp + '\n\n' + ds;
      case 'cli-claude': {
        const delim = pickHeredocDelimiter(full);
        return 'claude -p "$(cat <<\'' + delim + '\'\n' + full + '\n' + delim + '\n)"\n';
      }
      case 'cli-codex': {
        const delim = pickHeredocDelimiter(full);
        return 'codex exec "$(cat <<\'' + delim + '\'\n' + full + '\n' + delim + '\n)"\n';
      }
      case 'modules': {
        const parts = [];
        const mods = compiled.modules || {};
        if (mods.decisionGate) {
          parts.push('### 1. Decision-Gate Contract (' + mods.decisionGate.filename + ')\n```json\n' + mods.decisionGate.json + '\n```');
          parts.push('### 1b. Decision-Gate YAML\n```yaml\n' + mods.decisionGate.yaml + '\n```');
        }
        if (mods.antiEcho) {
          parts.push('### 2. Anti-Echo Blind-Verifier Contract (' + mods.antiEcho.filename + ')\n```json\n' + mods.antiEcho.json + '\n```');
        } else {
          parts.push('### 2. Anti-Echo Multi-Agent Contract\n*(Gated: switch Target Profile to `multi-agent` or enable Anti-Echo guardrail to emit)*');
        }
        if (mods.visualPack) {
          parts.push('### 3. Playwright Visual Verification Pack (' + mods.visualPack.filename + ')\n```javascript\n' + mods.visualPack.code + '\n```');
        } else {
          parts.push('### 3. Playwright Visual Verification Pack\n*(Gated: auto-enabled when a UI/web/frontend task is detected)*');
        }
        return parts.join('\n\n');
      }
      default:
        return full;
    }
  }

  const CRC_TABLE = (function () {
    const t = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      t[i] = c >>> 0;
    }
    return t;
  })();

  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  function encodeUtf8(str) {
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(str);
    return new Uint8Array(Buffer.from(str, 'utf8'));
  }

  function buildProjectZipBytes(files) {
    const localParts = [];
    const centralParts = [];
    let offset = 0;
    for (const f of (files || [])) {
      const nameBytes = encodeUtf8(f.path);
      const dataBytes = encodeUtf8(f.content || '');
      const crc = crc32(dataBytes);
      const size = dataBytes.length;
      const lh = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(lh.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, 0x0800, true);
      lv.setUint16(8, 0, true);
      lv.setUint16(10, 0, true);
      lv.setUint16(12, 0x5992, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, size, true);
      lv.setUint32(22, size, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);
      lh.set(nameBytes, 30);
      localParts.push(lh, dataBytes);

      const ch = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(ch.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, 0, true);
      cv.setUint16(14, 0x5992, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, size, true);
      cv.setUint32(24, size, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      ch.set(nameBytes, 46);
      centralParts.push(ch);
      offset += lh.length + dataBytes.length;
    }
    let centralSize = 0;
    for (const c of centralParts) centralSize += c.length;
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, files.length, true);
    ev.setUint16(10, files.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);
    const out = new Uint8Array(offset + centralSize + eocd.length);
    let pos = 0;
    for (const p of localParts) { out.set(p, pos); pos += p.length; }
    for (const c of centralParts) { out.set(c, pos); pos += c.length; }
    out.set(eocd, pos);
    return out;
  }

  return { exportFormat, pickHeredocDelimiter, buildProjectZipBytes };
}));
