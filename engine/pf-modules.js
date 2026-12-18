(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.PFModules = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function buildDecisionGateSpec(ast) {
    const hitlGates = [];
    for (const r of (ast.riskSurface || [])) {
      hitlGates.push({
        gate_id: 'hitl_' + r.id,
        trigger: r.label,
        required_approver: 'engineering_owner',
        fail_action: 'halt_and_escalate',
      });
    }
    if (hitlGates.length === 0) {
      hitlGates.push({
        gate_id: 'hitl_destructive_or_external',
        trigger: 'Any destructive state change, external write, or unverified dependency addition',
        required_approver: 'engineering_owner',
        fail_action: 'halt_and_escalate',
      });
    }

    const instance = {
      task_slug: ast.slug,
      options: [
        { id: 'proceed_verified', action: 'execute_implementation', requires_all_evidence: true },
        { id: 'inspect_first', action: 'read_repo_and_emit_unverified_markers', requires_all_evidence: false },
        { id: 'escalate_hitl', action: 'pause_for_human_approval', requires_all_evidence: false },
      ],
      evidence_fields: [
        'verified_file_paths',
        'test_command_exit_code',
        'lint_and_typecheck_stdout',
        'diff_line_count',
      ],
      confidence_threshold: 0.85,
      escalate_if: [
        'confidence < 0.85',
        'unverified_file_or_symbol_referenced == true',
        'test_command_exit_code != 0',
        'negative_constraint_violated == true',
      ],
      hitl_approval_gates: hitlGates,
    };

    const schema = {
      $schema: 'https://json-schema.org/draft/2020-12/schema',
      $id: 'https://promptforge.local/schemas/decision-gate/' + ast.slug + '.schema.json',
      title: 'PromptForge Decision-Gate Contract',
      type: 'object',
      additionalProperties: false,
      required: ['options', 'evidence_fields', 'confidence_threshold', 'escalate_if', 'hitl_approval_gates'],
      properties: {
        options: {
          type: 'array',
          minItems: 2,
          items: {
            type: 'object',
            required: ['id', 'action', 'requires_all_evidence'],
            properties: {
              id: { type: 'string' },
              action: { type: 'string' },
              requires_all_evidence: { type: 'boolean' },
            },
          },
        },
        evidence_fields: { type: 'array', minItems: 1, items: { type: 'string' } },
        confidence_threshold: { type: 'number', minimum: 0.5, maximum: 1.0 },
        escalate_if: { type: 'array', minItems: 1, items: { type: 'string' } },
        hitl_approval_gates: {
          type: 'array',
          minItems: 1,
          items: {
            type: 'object',
            required: ['gate_id', 'trigger', 'required_approver', 'fail_action'],
            properties: {
              gate_id: { type: 'string' },
              trigger: { type: 'string' },
              required_approver: { type: 'string' },
              fail_action: { type: 'string', enum: ['halt_and_escalate', 'dry_run_only'] },
            },
          },
        },
      },
      x_promptforge_instance: instance,
    };

    const yamlLines = [
      'schema: https://json-schema.org/draft/2020-12/schema',
      'task_slug: ' + ast.slug,
      'confidence_threshold: 0.85',
      'options:',
      ...instance.options.map(o => '  - id: ' + o.id + '\n    action: ' + o.action + '\n    requires_all_evidence: ' + o.requires_all_evidence),
      'evidence_fields:',
      ...instance.evidence_fields.map(f => '  - ' + f),
      'escalate_if:',
      ...instance.escalate_if.map(e => '  - "' + e + '"'),
      'hitl_approval_gates:',
      ...instance.hitl_approval_gates.map(g => '  - gate_id: ' + g.gate_id + '\n    trigger: "' + g.trigger + '"\n    required_approver: ' + g.required_approver + '\n    fail_action: ' + g.fail_action),
    ];

    return {
      filename: 'contracts/decision-gate.schema.json',
      json: JSON.stringify(schema, null, 2),
      yaml: yamlLines.join('\n'),
      schema,
    };
  }

  function buildAntiEchoContract(ast) {
    const contract = {
      contract_version: '2026.12.18',
      task_slug: ast.slug,
      anti_echo_protocol: 'information_asymmetry_blind_verification',
      roles: {
        architect: {
          responsibilities: ['Freeze binary acceptance criteria', 'Define interfaces & non-goals', 'Emit spec_hash'],
          known_by_role: ['raw_user_spec', 'repo_map', 'risk_surface'],
          forbidden_assumptions: ['Do not pre-write implementation code', 'Do not relax failing acceptance criteria'],
          outputs: ['spec_hash', 'acceptance_criteria[]', 'missing_facts[]'],
        },
        implementer: {
          responsibilities: ['Write failing Red tests first', 'Implement minimal Green code', 'Run full test suite'],
          known_by_role: ['frozen_spec', 'repo_files', 'test_runner'],
          forbidden_assumptions: ['Never modify test assertions to force green', 'Never mark uninspected paths as verified'],
          outputs: ['git_diff', 'test_stdout', 'exit_code'],
        },
        blind_verifier: {
          responsibilities: ['Independently audit diff against spec_hash and test_stdout', 'Emit PASS/FAIL verdict with line citations'],
          allowed_inputs: ['spec_hash', 'git_diff', 'test_stdout', 'exit_code'],
          forbidden_inputs: [
            'implementer_rationale',
            'implementer_cot',
            'implementer_self_assessment',
            'chat_history',
          ],
          forbidden_assumptions: ['Never trust verbal claims of test passage without raw test_stdout and exit_code === 0'],
          outputs: ['verdict', 'blocking_defects[]', 'missing_facts[]'],
        },
      },
      missing_facts: ast.fillPlaceholders > 0
        ? ['Unresolved [FILL: ...] placeholders remain in input spec']
        : ['Confirm exact target environment versions before production cutover'],
    };

    return {
      filename: 'contracts/anti-echo-handoff.json',
      json: JSON.stringify(contract, null, 2),
      contract,
    };
  }

  function buildVisualVerificationPack(ast) {
    const code = [
      "import { test, expect } from '@playwright/test';",
      '',
      "const TARGET_URL = process.env.APP_URL || 'http://127.0.0.1:3000';",
      'const VIEWPORTS = [',
      '  { name: "desktop", width: 1280, height: 800 },',
      '  { name: "mobile", width: 390, height: 844 },',
      '];',
      '',
      "test.describe('PromptForge Visual & Accessibility Verification (" + ast.slug + ")', () => {",
      '  for (const vp of VIEWPORTS) {',
      "    test('layout, errors, landmarks & overlap check @ ' + vp.name + ' (' + vp.width + 'x' + vp.height + ')', async ({ page }) => {",
      '      const consoleErrors = [];',
      '      const pageErrors = [];',
      "      page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });",
      "      page.on('pageerror', (e) => pageErrors.push(e.message));",
      '',
      '      await page.setViewportSize({ width: vp.width, height: vp.height });',
      "      const res = await page.goto(TARGET_URL, { waitUntil: 'networkidle' });",
      '      expect(res && res.status()).toBeLessThan(400);',
      '',
      '      // 1. Zero horizontal overflow',
      '      const overflow = await page.evaluate(() => ({',
      '        scrollWidth: document.documentElement.scrollWidth,',
      '        innerWidth: window.innerWidth,',
      '      }));',
      '      expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth);',
      '',
      '      // 2. ARIA landmarks present',
      '      const landmarkCount = await page.evaluate(() => document.querySelectorAll("main, header, nav, [role=main], [role=banner]").length);',
      '      expect(landmarkCount).toBeGreaterThan(0);',
      '',
      '      // 3. Interactive button bounding-box overlap check',
      '      const overlaps = await page.evaluate(() => {',
      '        const btns = Array.from(document.querySelectorAll("button, a[href]")).filter(el => {',
      '          const r = el.getBoundingClientRect();',
      '          return r.width > 0 && r.height > 0;',
      '        });',
      '        const hits = [];',
      '        for (let i = 0; i < btns.length; i++) {',
      '          const a = btns[i].getBoundingClientRect();',
      '          for (let j = i + 1; j < btns.length; j++) {',
      '            const b = btns[j].getBoundingClientRect();',
      '            const ix = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));',
      '            const iy = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));',
      '            if (ix > 4 && iy > 4) hits.push([i, j]);',
      '          }',
      '        }',
      '        return hits.length;',
      '      });',
      '      expect(overlaps).toBe(0);',
      '',
      '      // 4. Zero console / page errors',
      '      expect(consoleErrors).toEqual([]);',
      '      expect(pageErrors).toEqual([]);',
      '',
      '      // 5. Visual regression snapshot (opt-in via PF_VISUAL_SNAPSHOTS=1)',
      '      if (process.env.PF_VISUAL_SNAPSHOTS === "1") {',
      "        await expect(page).toHaveScreenshot(vp.name + '-baseline.png', { maxDiffPixelRatio: 0.02 });",
      '      }',
      '',
      '      // 6. Optional local VLM visual audit (MolmoWeb 2 / Ollama VLM) — skips cleanly if unset',
      '      const vlmEndpoint = process.env.VLM_ENDPOINT;',
      '      const vlmModel = process.env.VLM_MODEL || "molmoweb-2";',
      '      if (vlmEndpoint) {',
      '        const png = await page.screenshot({ type: "png" });',
      '        const vlmRes = await fetch(vlmEndpoint, {',
      '          method: "POST",',
      '          headers: { "Content-Type": "application/json" },',
      '          body: JSON.stringify({',
      '            model: vlmModel,',
      '            prompt: "Audit this UI screenshot for clipped text, contrast failures, or broken layout. Reply JSON {pass:boolean, issues:string[]}.",',
      '            images: [png.toString("base64")],',
      '            stream: false,',
      '          }),',
      '        });',
      '        expect(vlmRes.ok).toBe(true);',
      '      }',
      '    });',
      '  }',
      '});',
      '',
    ].join('\n');

    return {
      filename: 'tests/visual.spec.mjs',
      code,
    };
  }

  function buildModules(ast, opts) {
    const o = opts || {};
    const g = o.guardrails || {};
    const decisionGate = (g.decisionGate !== false || (ast.riskSurface && ast.riskSurface.length > 0))
      ? buildDecisionGateSpec(ast)
      : null;
    const antiEcho = (o.profile === 'multi-agent' || g.antiEcho === true || o.forceAntiEcho === true)
      ? buildAntiEchoContract(ast)
      : null;
    const visualPack = (ast.isUiTask || o.forceVisualPack === true)
      ? buildVisualVerificationPack(ast)
      : null;

    return { decisionGate, antiEcho, visualPack };
  }

  return {
    buildDecisionGateSpec,
    buildAntiEchoContract,
    buildVisualVerificationPack,
    buildModules,
  };
}));
