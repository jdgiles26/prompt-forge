# PRD: PromptForge v2.0 — Dec 2026 Agentic Prompt Compiler & Performance Overhaul

**Date:** December 18, 2026  
**Owner:** Joshua Giles (`jdgiles26/prompt-forge`)  
**Status:** Completed & Verified (59/59 Tests Passing, Deployed to jdgiles-dev.site)

---

## 1. Root-Cause Audit of v1.0 Failures

1. **Broken Default Backend & Immediate Error on Load**
   - `backend` defaulted to `'ollama'` with `#ollamaUrl` hardcoded to `/ollama`.
   - On `file://` and static HTTPS hosting (e.g. Vercel), `fetch('/ollama/api/tags')` fails immediately with CORS/404, displaying `OLLAMA OFFLINE` and a red error banner before the user even types a character.
2. **Severe Latency ("10 Light Years to Start Writing")**
   - Clicking `▶ FORGE PROMPT` had no local instant compiler.
   - Users without a local Ollama daemon had to switch to WebGPU, which downloads a ~2.5 GB `Qwen3.5-4B-q4f16_1-MLC` checkpoint and compiles shaders before emitting a single token, or configure a remote Hugging Face API key.
   - Ollama startup health check blocked for 4,000 ms even when unreachable.
3. **Outdated, Generic, Hallucination-Prone Prompts**
   - `SYSTEM_PROMPT_SINGLE` and `SYSTEM_PROMPT_PROJECT` lacked December 2026 agentic engineering standards:
     - No evidence-grounding / abstention protocol (`[UNVERIFIED — INSPECT FIRST]`).
     - No cache-friendly prefix ordering (static invariants first, dynamic task last).
     - No programmatic tool-calling / context-hygiene guidance.
     - No decision-gate escalation thresholds or human-in-the-loop (HITL) boundaries.
     - No multi-agent anti-echo-chamber role separation.
     - No anti-cheat TDD rules banning tautological or trivially passing tests.
4. **Missing Vercel Entrypoint**
   - Repository contained `prompt-forge.html` without `index.html` or `vercel.json`, causing root URL `/` to 404 on Vercel.

---

## 2. Product Requirements (v2.0)

### 2.1 Zero-Hang Instant Compiler Engine (`<100ms`)
- Add **⚡ Instant Engine** as the default backend (`backend = 'instant'`).
- Deterministic, client-side, domain-aware prompt & project-package compiler exposed as `window.PromptForgeEngine`:
  - **Task Analyzer**: extracts languages, frameworks, runtime targets, file paths, APIs/symbols, numeric latency/budget constraints, security/compliance requirements, negative constraints ("do not / without / never"), and domain type from the user's raw prompt.
  - **Stack-Aware Test Runner Selection**: automatically selects `pytest`, `vitest`/`jest`, `cargo test`, `go test`, `dotnet test`, or `playwright` based on detected stack.
  - **Single Prompt Mode**: synthesizes a deeply tailored, model-ready Dec 2026 agentic prompt in `<50ms`.
  - **Complete Project Package Mode**: synthesizes all required ATDD/SDD files (`README.md`, `prd.md`, `spec.md`, `CLAUDE.md`, `AGENTS.md`, `DONE.md`, `tdd.md`, `agent.md`, `drift.md`, `capabilities.md`, `architectural.md`, `prompt-sequence.md`, `Makefile`, `.gitignore`, `requirements.txt`/`package.json`, `src/before/*`, `src/after/*`, `tests/*`) tailored to the task and selected `test_types`, passing full `validateOutput()` and `buildProjectZip()` verification in `<150ms`.
  - **Instant Refine**: refines existing output with user delta instructions in `<50ms`.
- Preserve **Ollama**, **Browser AI (WebGPU)**, and **Hugging Face** as optional LLM generation/refinement backends with:
  - Smart `#ollamaUrl` default (`/ollama` only on local `serve.py`, otherwise `http://localhost:11434`).
  - Fast 1,500 ms health-check timeout and one-click fallback to Instant Engine.
  - Upgraded Dec 18, 2026 meta-prompts for all LLM backends.

### 2.2 Dec 18, 2026 Agentic Prompt Engineering & Guardrails
Six individually toggleable, persisted guardrail modules embedded concretely into generated prompts:
1. **Anti-Hallucination & Evidence Grounding** (`antiHallucination`): mandatory read-before-edit, `[UNVERIFIED — INSPECT FIRST]` abstention rule, zero fabricated APIs/files/citations/metrics, explicit verification commands.
2. **Cache-Friendly Prefix Ordering** (`cachePrefix`): immutable invariants & contracts placed at prefix, dynamic task/diff placed last for high KV-cache hit rate (MiniMax Code Dec 2026 pattern).
3. **Programmatic Tool Calling & Context Hygiene** (`progTools`): batch independent read calls, filter/aggregate outputs before returning to context, compact schemas (GitHub Copilot Dec 2026 / `context-mode` pattern).
4. **Strict Red→Green TDD & Anti-Cheat Tests** (`strictTdd`): mandatory failing tests before implementation, real target module imports, boundary/negative/mutation assertions, explicit ban on tautological `assert True` or hardcoded mocks.
5. **Decision-Gate & Escalation Framing** (`decisionGates`): option scoring, confidence thresholds, explicit HITL approval gates before destructive/irreversible actions (Nemotron 3.5 Decision / Ruvo Dec 2026 pattern).
6. **Multi-Agent Anti-Echo Role Separation** (`antiEcho`): distinct role boundaries, mandatory missing-information surfacing across agents, independent adversarial verifier (*More Agents, More Echo* Dec 2026 pattern).

### 2.3 Target Agent Profiles
- `claude-code` — Claude Code (Anthropic)
- `codex` — Codex / OpenCode CLI
- `cursor` — Cursor / Windsurf IDE Agent
- `multi-agent` — Multi-Agent Mesh (AWT / AgentMesh-X)
- `local-llm` — Compact Local LLM (Ollama / vLLM / llama.cpp)

### 2.4 Prompt Readiness Scorer & UI/UX Polish
- Deterministic 0–100 **Readiness Score** badge (`#scorePill`) and latency readout (`#latencyPill`) in the output toolbar, plus detailed breakdown in the Validate modal.
- Quick-start example task chips so users can test Single Prompt and Project Package flows in one click.
- Clean, high-contrast engineering UI with zero console errors on load, zero broken buttons, and full backward compatibility with existing DOM IDs and tabs (`FORGE`, `ASSEMBLY LINE`, `AGENT FORGE`).

### 2.5 Vercel Production Deployment
- Add `vercel.json` rewrite (`/ -> /prompt-forge.html`) and `index.html` entry so static deployment serves cleanly at root `/`.
- Target domain: `jdgiles-dev.site` (team `main-dabbledabble`).

---

## 3. Acceptance Criteria (Binary Verification)
- [x] Initial page load has 0 console errors, 0 page errors, status `INSTANT READY`, no `OLLAMA OFFLINE` banner.
- [x] Single-prompt forge completes in `<200ms` and produces a prompt tailored to the exact input entities, stack, constraints, and test runner.
- [x] Two distinct tasks produce distinct outputs (`<45%` line overlap) with task-specific test cases and commands.
- [x] Every Dec 2026 guardrail toggle visibly adds/removes its concrete clauses in the output.
- [x] Every Target Agent profile and Template produces distinct, accurate adaptations.
- [x] Complete Project Package mode generates all required files in `<300ms`, passes `validateOutput()` with 0 missing required files, renders in File Viewer, and exports a verified `.zip`.
- [x] All toolbar buttons (`FORGE`, `COPY`, `DOWNLOAD`, `VALIDATE`, `HISTORY`, `REFINE`, `REGEN`, `CLEAR`, `HELP`, `VIEW TOGGLE`, `TABS`, `BACKENDS`, `EXAMPLES`) work cleanly in headless Chrome Playwright tests.

---

## 4. PromptForge v2.1 Production-Ready Additions (Verified Dec 18, 2026)

- [x] **Cross-Tab Zero-Error Regression Fix:** Defaulted `#asOllamaUrl` to `http://localhost:11434` and prevented `asEnsureInit()` / `afEnsureInit()` from firing doomed `/ollama` 404 requests on static/HTTPS hosting.
- [x] **Side-by-Side A/B Profile & Guardrail Comparator (`#compareModal`):** Compares any two Target Agent profiles side-by-side (`PromptForgeEngine.compareProfiles()`) with Readiness Score delta, token count delta, KV-cache prefix ratio delta, structural line diffs, and one-click apply.
- [x] **MCP Tool-Schema Importer & Context-Hygiene Linter (`#mcpModal`):** Parses MCP JSON manifests (`PromptForgeEngine.lintMcpManifest()`), flags token bloat, missing descriptions, and destructive tools lacking HITL approval gates, and injects tailored programmatic tool-chaining rules directly into the forged prompt.
- [x] **Live Token & KV-Cache Prefix Analyzer (`#cachePill`):** Displays real-time static-prefix cache-hit ratio % and token estimate alongside latency and Readiness Score.
- [x] **Persistent Prompt Library & Shareable URL State (`#libraryModal`, `#shareLinkBtn`):** Save/search/load/delete named forged prompts in `localStorage` (`pf.library.v1`) and encode/restore full prompt state via URL hash (`#pf=<base64url>`).
- [x] **Keyboard-First Command Palette (`Cmd/Ctrl+K`, `#cmdModal`):** Fuzzy-searchable command palette for profiles, modes, comparator, MCP linter, library, share link, and exports.
- [x] **Final Verification:** 10/10 unit tests + 52/52 v2.0 Playwright GUI tests + 23/23 v2.1 Playwright GUI tests (85/85 GREEN) + live Playwright E2E on `https://jdgiles-dev.site/` (deployment `dpl_5bc8FdCuuSKkCLKLrHX1SVnEjGey`).
