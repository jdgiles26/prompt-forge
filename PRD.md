# PromptForge v3.0 (Architect Edition) — PRD

## 1. Verified Defects in v1 & v2 (PR #10)
1. **Cold-Load Failure (v1):** Defaulting to Ollama at `/ollama` caused immediate `OLLAMA OFFLINE` errors and failed network calls on static hosting.
2. **Tautological Vanity Score (v2):** `scorePrompt()` graded the compiler's own boilerplate output via regex, awarding 100/100 to 3-word inputs like `"make an app"`.
3. **0% KV-Cache Hit Rate (v2):** `compileSinglePrompt()` interpolated task-specific fields (`a.title`, `a.slug`, `techList`) inside static guardrails and placed dynamic content before static rules, breaking Anthropic/OpenAI/vLLM prefix caching.
4. **644 KB Duplicate `index.html` (v2):** Duplicating the 10,870-line monolith guaranteed drift on the first edit.
5. **Prose-Only Guardrails (v2):** Guardrail toggles appended static markdown paragraphs rather than executable schemas, contracts, or runnable tests.

## 2. v3.0 Architecture (Zero Build Step, Single Source of Truth)
- `prompt-forge.html`: Single canonical UI shell loading modular zero-dependency UMD scripts from `engine/`.
- `index.html`: <500-byte zero-JS `<meta http-equiv="refresh">` redirect stub; `vercel.json` rewrites `/` -> `/prompt-forge.html` with COOP/COEP headers.
- `engine/pf-analyzer.js`: Deterministic task AST extractor.
- `engine/pf-linter.js`: Honest 0–100 Input Spec Readiness linter (`[FILL: ...]` = 0 pts).
- `engine/pf-compiler.js`: Two-stage KV-cache compiler with byte-identical `staticPrefix` + 8-hex `prefixHash`, `local-llm` token budget enforcement, and 23+ file project packages.
- `engine/pf-modules.js`: Decision-Gate JSON Schema Draft 2020-12 + YAML, Blind-Verifier Anti-Echo contract, and runnable `tests/visual.spec.mjs`.
- `engine/pf-exporters.js`: Markdown, Claude XML, Anthropic JSON, OpenAI JSON, Repo Rules, POSIX heredoc CLI, and `#pf=...` shareable URLs.
- `engine/pf-diff.js` & `engine/pf-polish.js`: LCS line diff, `validatePolish()`, and progressive streaming polish on `dynamicSuffix` only.
