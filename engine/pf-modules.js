(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.PFModules = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const RISK_GATE_MAP = {
    'auth-iam': {
      gate: 'auth_iam_review',
      trigger: 'Any change to authentication, RBAC, session handling, or IAM permissions',
      required_evidence: ['threat_model_diff', 'auth_unit_test_stdout', 'least_privilege_check'],
    },
    'db-migration': {
      gate: 'db_migration_rollback_plan',
      trigger: 'Schema alteration, destructive migration, or backfill on persistent database',
      required_evidence: ['up_migration_sql', 'down_rollback_sql', 'staging_dry_run_stdout'],
    },
    'payments': {
      gate: 'payments_idempotency_audit',
      trigger: 'Billing, checkout, refund, or Stripe/payment webhook modification',
      required_evidence: ['idempotency_key_test', 'webhook_signature_verification', 'sandbox_receipt'],
    },
    'destructive-delete': {
      gate: 'destructive_action_approval',
      trigger: 'Bulk delete, purge, truncate, or irreversible filesystem/data removal',
      required_evidence: ['affected_record_count', 'backup_snapshot_id', 'explicit_human_approval'],
    },
    'external-network': {
      gate: 'outbound_side_effect_gate',
      trigger: 'External API mutation, webhook dispatch, or outbound email/notification',
      required_evidence: ['target_endpoint_allowlist', 'dry_run_payload', 'retry_rate_limit_config'],
    },
    'phi-hipaa': {
      gate: 'phi_compliance_audit',
      trigger: 'Handling PHI/PII/HIPAA data or audit logging pipelines',
      required_evidence: ['no_phi_in_logs_assertion', 'encryption_at_rest_and_transit', 'audit_trail_schema'],
    },
  };

  function buildDecisionGateSpec(analysis) {
    const risks = (analysis && Array.isArray(analysis.riskSurface)) ? analysis.riskSurface : [];
    const hitlGates = risks.length
      ? risks.map(r => RISK_GATE_MAP[r]).filter(Boolean)
      : [{
          gate: 'scope_escalation_gate',
          trigger: 'Ambiguous requirement or breaking interface change outside stated scope',
          required_evidence: ['spec_diff', 'failing_test_output'],
        }];

    const jsonSchema = {
      $schema: 'https://json-schema.org/draft/2020-12/schema',
      title: 'PromptForgeDecisionGate',
      type: 'object',
      additionalProperties: false,
      required: ['options', 'evidence_fields', 'confidence_threshold', 'escalate_if', 'hitl_approval_gates'],
      properties: {
        options: {
          type: 'array',
          minItems: 2,
          items: {
            type: 'object',
            required: ['id', 'summary', 'reversible', 'blast_radius'],
            properties: {
              id: { type: 'string' },
              summary: { type: 'string' },
              reversible: { type: 'boolean' },
              blast_radius: { enum: ['low', 'medium', 'high', 'critical'] },
            },
          },
        },
        evidence_fields: {
          type: 'array',
          minItems: 1,
          items: { type: 'string' },
        },
        confidence_threshold: {
          type: 'number',
          minimum: 0.75,
          maximum: 1.0,
          default: risks.length > 0 ? 0.9 : 0.8,
        },
        escalate_if: {
          type: 'array',
          minItems: 1,
          items: { type: 'string' },
        },
        hitl_approval_gates: {
          type: 'array',
          items: {
            type: 'object',
            required: ['gate', 'trigger', 'required_evidence'],
            properties: {
              gate: { type: 'string' },
              trigger: { type: 'string' },
              required_evidence: { type: 'array', items: { type: 'string' } },
            },
          },
        },
      },
    };

    const yamlLines = [
      'decision_gate:',
      '  schema: "https://json-schema.org/draft/2020-12/schema"',
      '  confidence_threshold: ' + (risks.length > 0 ? '0.90' : '0.80'),
      '  detected_risk_surface: [' + risks.map(r => '"' + r + '"').join(', ') + ']',
      '  escalate_if:',
      '    - "confidence < confidence_threshold"',
      '    - "missing required_evidence for any active gate"',
      '    - "irreversible side-effect without explicit human approval"',
      '  hitl_approval_gates:',
    ];
    for (const g of hitlGates) {
      yamlLines.push('    - gate: "' + g.gate + '"');
      yamlLines.push('      trigger: "' + g.trigger + '"');
      yamlLines.push('      required_evidence: [' + g.required_evidence.map(e => '"' + e + '"').join(', ') + ']');
    }

    return {
      detectedRisks: risks,
      hitlGates,
      jsonSchema,
      yaml: yamlLines.join('\n'),
    };
  }

  function buildAntiEchoContract(analysis) {
    const testCmd = (analysis && analysis.testRunner) || 'npm test';
    return {
      protocol: 'promptforge-anti-echo-v3',
      contracts: {
        architect: {
          role: 'Architect',
          owns: ['spec_hash', 'interface_contracts', 'acceptance_criteria', 'non_goals'],
          forbidden_actions: ['direct_production_code_edits', 'weakening_acceptance_tests'],
          output_artifact: 'spec.json',
        },
        implementer: {
          role: 'Implementer',
          allowed_inputs: ['spec.json', 'repository_files'],
          required_workflow: ['write_failing_red_test_first', 'implement_minimal_green_fix', 'run_full_test_suite'],
          output_artifacts: ['git_diff', 'test_stdout', 'exit_code'],
        },
        blind_verifier: {
          role: 'Blind Verifier',
          isolation_rule: 'MUST NOT read Implementer rationale, chain-of-thought, or self-reported summary.',
          allowed_inputs: ['spec_hash', 'git_diff', 'test_stdout', 'exit_code'],
          forbidden_inputs: [
            'implementer_rationale',
            'implementer_chain_of_thought',
            'implementer_self_assessment',
            'conversation_transcript',
          ],
          verification_command: testCmd,
          output_schema: {
            $schema: 'https://json-schema.org/draft/2020-12/schema',
            type: 'object',
            required: ['verdict', 'spec_hash', 'failed_assertions', 'missing_facts'],
            properties: {
              verdict: { enum: ['PASS', 'FAIL', 'INSUFFICIENT_EVIDENCE'] },
              spec_hash: { type: 'string' },
              failed_assertions: { type: 'array', items: { type: 'string' } },
              missing_facts: { type: 'array', items: { type: 'string' } },
            },
          },
        },
      },
    };
  }

  function buildVisualVerificationPack(analysis) {
    const title = (analysis && analysis.title) ? analysis.title.replace(/['"\\]/g, '') : 'Web UI';
    const code = [
      "// Generated by PromptForge v3.0 — Runnable Playwright Visual Verification Pack",
      "// Target: " + title,
      "// Optional local OpenAI-compatible VLM hook: set VLM_ENDPOINT and VLM_MODEL to enable.",
      "import { test, expect } from '@playwright/test';",
      "",
      "const TARGET_URL = process.env.APP_URL || 'http://127.0.0.1:3000';",
      "const VIEWPORTS = [",
      "  { name: 'mobile-390', width: 390, height: 844 },",
      "  { name: 'desktop-1280', width: 1280, height: 800 },",
      "];",
      "",
      "async function runOptionalVlmAudit(screenshotBuffer, viewportName) {",
      "  const endpoint = process.env.VLM_ENDPOINT;",
      "  const model = process.env.VLM_MODEL;",
      "  if (!endpoint || !model) {",
      "    return { skipped: true, reason: 'VLM_ENDPOINT or VLM_MODEL not configured' };",
      "  }",
      "  const b64 = screenshotBuffer.toString('base64');",
      "  const res = await fetch(endpoint, {",
      "    method: 'POST',",
      "    headers: { 'Content-Type': 'application/json' },",
      "    body: JSON.stringify({",
      "      model,",
      "      messages: [{",
      "        role: 'user',",
      "        content: [",
      "          { type: 'text', text: 'Audit this ' + viewportName + ' screenshot for clipping, low contrast, or overlap. Reply JSON {pass:boolean, issues:string[]}.' },",
      "          { type: 'image_url', image_url: { url: 'data:image/png;base64,' + b64 } },",
      "        ],",
      "      }],",
      "    }),",
      "  });",
      "  if (!res.ok) throw new Error('VLM endpoint returned HTTP ' + res.status);",
      "  return await res.json();",
      "}",
      "",
      "for (const vp of VIEWPORTS) {",
      "  test('visual & layout integrity at ' + vp.name, async ({ page }) => {",
      "    const consoleErrors = [];",
      "    const pageErrors = [];",
      "    page.on('console', msg => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });",
      "    page.on('pageerror', err => pageErrors.push(err.message));",
      "",
      "    await page.setViewportSize({ width: vp.width, height: vp.height });",
      "    await page.goto(TARGET_URL, { waitUntil: 'networkidle' });",
      "",
      "    const overflow = await page.evaluate(() => ({",
      "      scrollWidth: document.documentElement.scrollWidth,",
      "      innerWidth: window.innerWidth,",
      "    }));",
      "    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth);",
      "",
      "    expect(consoleErrors).toEqual([]);",
      "    expect(pageErrors).toEqual([]);",
      "",
      "    const landmarkCount = await page.locator('main, [role=\"main\"], header, nav').count();",
      "    expect(landmarkCount).toBeGreaterThan(0);",
      "",
      "    await expect(page).toHaveScreenshot('ui-' + vp.name + '.png', { fullPage: false });",
      "",
      "    const png = await page.screenshot({ fullPage: false });",
      "    await runOptionalVlmAudit(png, vp.name);",
      "  });",
      "}",
    ].join('\n');

    return {
      filename: 'tests/visual.spec.mjs',
      code,
    };
  }

  function buildExecutableModules(analysis, options) {
    const opts = options || {};
    const g = opts.guardrails || {};
    const profile = opts.profile || 'claude-code';

    const decisionGate = g.decisionGates === false ? null : buildDecisionGateSpec(analysis);
    const antiEcho = (profile === 'multi-agent' || g.antiEcho === true)
      ? buildAntiEchoContract(analysis)
      : null;
    const visualPack = ((analysis && analysis.isUiTask) || g.uiVerify === true)
      ? buildVisualVerificationPack(analysis)
      : null;

    return {
      decisionGate,
      antiEcho,
      visualPack,
    };
  }

  return {
    buildDecisionGateSpec,
    buildAntiEchoContract,
    buildVisualVerificationPack,
    buildExecutableModules,
  };
});
