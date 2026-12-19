# PromptForge v2.0 — Updates & Changelog (December 18, 2026)

- **Branch:** `feat/promptforge-v2-dec2026-tdd`
- **Pull Request:** [#10](https://github.com/jdgiles26/prompt-forge/pull/10)
- **Live Production URL:** https://jdgiles-dev.site/ (Vercel project `prompt-forge`, team `main-dabbledabble`, deployment `dpl_6dw8bYc8V1dXWjhTJASxfptaz83m`)

---

## 1. Root Causes Fixed
- **Immediate `OLLAMA OFFLINE` + CORS/404 failure on load:** Previously defaulted `backend` to `'ollama'` pointing at `/ollama` with a 4,000 ms timeout, failing immediately on static hosting and `file://`. Now defaults to **⚡ Instant Engine** (`backend = 'instant'`), with smart Ollama URL detection and fast 1,500 ms health checks.
- **Extreme prompt-generation latency:** Eliminated multi-minute WebGPU checkpoint downloads (~2.5 GB) and dead Ollama hangs as prerequisites to forging a prompt.
- **Missing root Vercel entrypoint & UI clipping:** Added `index.html` and `vercel.json` so `/` serves cleanly on Vercel, and fixed header tab clipping at 1440 px.

## 2. Performance Upgrades
- **⚡ Instant Engine (`prompt-forge-engine.js`):** Deterministic, client-side, domain-aware compiler (`window.PromptForgeEngine`) that analyzes stack, APIs, file paths, numeric/latency constraints, negative constraints, and test runners.
  - **Engine compile time:** **1–4 ms**
  - **End-to-end click-to-DOM latency:** **~60–72 ms** (down from 4,000 ms+ timeouts or multi-minute WebGPU loads)
- **Optional LLM Backends Preserved:** Ollama, Browser AI (WebGPU), and Hugging Face Cloud remain available for optional generation/refinement with 1,500 ms health checks, automatic fallback to Instant Engine, and upgraded Dec 18, 2026 meta-prompts.

## 3. Dec 18, 2026 Agentic Prompt Engineering & Guardrails
Six individually toggleable, persisted guardrail modules embedded concretely into generated prompts and LLM meta-prompts:
1. **Anti-Hallucination & Evidence Grounding (`antiHallucination`):** Read-before-edit discipline, `[UNVERIFIED — INSPECT FIRST]` abstention rule, zero fabricated APIs/files/metrics, explicit verification commands.
2. **Cache-Friendly Prefix Ordering (`cachePrefix`):** Immutable invariants and contracts placed first, dynamic task/diff last for high KV-cache hit rate.
3. **Programmatic Tool Calling & Context Hygiene (`progTools`):** Batched independent reads, filtered/aggregated outputs before returning to context, compact schemas.
4. **Strict Red→Green TDD & Anti-Cheat Tests (`strictTdd`):** Mandatory failing tests before implementation, real module imports, boundary/negative/mutation assertions, ban on tautological tests or hardcoded mocks.
5. **Decision-Gate & Escalation Framing (`decisionGates`):** Option scoring, confidence thresholds, and explicit human-in-the-loop (HITL) approval gates before destructive/irreversible actions.
6. **Multi-Agent Anti-Echo Role Separation (`antiEcho`):** Distinct role boundaries, mandatory missing-information surfacing across agents, independent adversarial verifier.

## 4. Added Features
- **5 Target Agent Profiles:** `claude-code`, `codex`, `cursor`, `multi-agent`, and `local-llm`, each adapting prompt formatting and execution constraints.
- **Deterministic Readiness Scorer (0–100):** Live `#scorePill` badge, `#latencyPill` readout, and detailed Validate modal breakdown.
- **23-File Complete Project Package Scaffold:** Generates full ATDD/SDD project files (`README.md`, `prd.md`, `spec.md`, `CLAUDE.md`, `AGENTS.md`, `DONE.md`, `tdd.md`, `agent.md`, `drift.md`, `capabilities.md`, `architectural.md`, `prompt-sequence.md`, `Makefile`, `.gitignore`, dependency manifests, `src/before/*`, `src/after/*`, `tests/*`), verified in the File Viewer and `.zip` export.
- **Quick-Start Example Chips:** One-click sample tasks for Single Prompt and Complete Project Package modes.

## 5. Files Changed / Added
- `prompt-forge-engine.js` — New Instant Engine compiler, task analyzer, Dec 2026 guardrail modules, target profiles, and 0–100 Readiness Scorer.
- `prompt-forge.html` — Integrated Instant Engine, Dec 2026 guardrail toggles, Target Agent profiles, Readiness Scorer, latency readout, quick-start chips, upgraded LLM meta-prompts, 1,500 ms health checks + fallback, and 1440 px header fix.
- `index.html` — Root entrypoint for Vercel static hosting.
- `vercel.json` — Vercel static hosting configuration and root rewrite.
- `PRD.md` — Product Requirements Document with root-cause audit and verified binary acceptance criteria.
- `UPDATES.md` — This changelog detailing all v2.0 changes, metrics, and verification results.
- `test_v2_unit.js` — Unit test suite for `prompt-forge-engine.js`.
- `test_v2_tdd.js` — Real headless Chrome Playwright E2E GUI test suite covering every button, mode, guardrail toggle, profile, copy/export flow, and anti-boilerplate verification.
- `package.json` — Added v2 test scripts.

## 6. Red→Green TDD Verification Results
- **RED Baseline (pre-implementation):** `test_v2_tdd.js` — 1 passed, 14 failed.
- **GREEN Final:** **59/59 passing**
  - `node test_v2_unit.js`: **7 passed, 0 failed**
  - `node test_v2_tdd.js` (real Chrome via Playwright): **52 passed, 0 failed** (0 console errors, 0 page errors, 0 missing project files, 0.43 anti-boilerplate line overlap across distinct domains).
- **Live Production Verification:** Verified HTTP 200 and full rendering/functionality on https://jdgiles-dev.site/.

---

## v2.1 Final Production Release (December 18, 2026)

- **Live Production Deployment:** `dpl_5bc8FdCuuSKkCLKLrHX1SVnEjGey` (`READY`) at https://jdgiles-dev.site/ (and https://prompt-forge-main-dabbledabble.vercel.app/)
- **Cross-Tab Regression Fix:** Eliminated two 404 console errors when switching to `ASSEMBLY LINE` and `AGENT FORGE` on static/Vercel hosting by fixing `#asOllamaUrl` and gating auto-Ollama refreshes to local `serve.py`.
- **New Production Features (Strict Red → Green TDD):**
  1. **Side-by-Side A/B Profile Comparator (`⚖ A/B COMPARE`):** Compare any two target agent profiles with Score delta, Token delta, Cache % delta, unique structural diffs, and one-click apply.
  2. **MCP Tool-Schema Importer & Context-Hygiene Linter (`🔌 MCP LINTER`):** Lint MCP JSON tool manifests for token bloat, missing descriptions, and unsafe destructive tools, and inject tailored programmatic tool-chaining & HITL gates into the compiled prompt.
  3. **Live Token & KV-Cache Prefix Analyzer (`#cachePill`):** Displays live static-prefix cache-hit ratio % and estimated tokens next to latency and Readiness Score.
  4. **Persistent Prompt Library & Shareable URL State (`★ SAVE`, `📚 LIBRARY`, `🔗 SHARE LINK`):** Persistent `localStorage` library + URL hash (`#pf=...`) encoding and automatic restore/compile on load.
  5. **Keyboard-First Command Palette (`⌘K` / `Ctrl+K`):** Instant fuzzy command palette across all actions, profiles, and modals.
- **Test Verification (`npm run test:v2`):**
  - `test_v2_unit.js`: **10 passed, 0 failed**
  - `test_v2_tdd.js`: **52 passed, 0 failed**
  - `test_v2_1_tdd.js`: **23 passed, 0 failed** (RED baseline before implementation: 3 passed, 7 failed)
  - **Total:** **85 passed, 0 failed** + live Playwright E2E on https://jdgiles-dev.site/ (HTTP 200, 0 console/page errors, 80 ms click-to-DOM, `SCORE 100 · A+`, `CACHE 84%`).
