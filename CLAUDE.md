# CLAUDE.md — ViralLens Docs AI Setup & Engineering Rules

This file defines the architectural invariants, coding standards, main prompts, and real-world failure cases caught during development of **ViralLens Docs**.

---

## Core Architectural Invariants (Never Violate)

1. **Tenant Isolation at Every Query Layer**
   - Every table (`logical_documents`, `document_versions`, `document_chunks`, `chunks_fts`, `chat_sessions`, `chat_messages`) is scoped by `user_id`.
   - Retrieval queries (both SQLite FTS5 `bm25()` and dense vector scans) MUST enforce `user_id = ?` inside the SQL query—never fetch globally and filter in application code.
   - Uploaded raw files live under `data/uploads/<user_id>/<version_id>/` and are never exposed via unauthenticated static file middleware.

2. **Strict Version Activation & Supersession**
   - Answers may ONLY come from `document_versions` where `is_active = 1 AND status = 'ready'`.
   - Uploading a new version of a document atomically (inside `BEGIN IMMEDIATE ... COMMIT`):
     1. Marks prior versions `is_active = 0` with `superseded_at`.
     2. Deletes prior versions' rows from `chunks_fts` so stale tokens cannot match.
     3. Activates the newly parsed version only after chunking & embedding succeed (if a broken upload fails, the prior active version stays intact).

3. **No Hallucinated Answers**
   - When retrieval confidence is `insufficient_evidence` (no BM25 hits, low keyword coverage, and low cosine similarity), abstain immediately without calling the LLM.
   - When calling an LLM, enforce strict citation-per-claim (`[1]`, `[2]`) and preserve table values verbatim.

4. **Table-Aware Parsing & Chunking**
   - PDFs must be parsed via `pdfjs-dist` coordinate geometry (`x`, `y`, font height) to cluster lines, align columns, and emit Markdown tables—never raw flattened text dumps.
   - Never split mid-table unless a table exceeds `MAX_TABLE_CHARS`, in which case repeat the Markdown header + separator on every sub-chunk.

5. **Verified Hard Deletion**
   - Deleting a document or version permanently removes rows from `logical_documents`, `document_versions`, `document_chunks`, and `chunks_fts`, unlinks the file directory from disk, and redacts stored citation excerpts in `chat_messages`.

---

## Main Prompts Used During Development

1. **Initial Architecture & Invariant Prompt**
   > "Build a TypeScript monorepo (`apps/web` Next.js + Tailwind, `apps/api` Express, `packages/shared`) for private, version-aware, citation-grounded RAG using embedded SQLite + FTS5 so the whole app starts in one command with zero external DB setup. Address all 6 user pain points: strict abstention + inline citations, per-user isolation, atomic version supersession, layout-aware PDF table reconstruction, automatic Document Briefs for unfamiliar files, and verified hard deletion."

2. **PDF Table Reconstruction Prompt**
   > "Implement `pdfParser.ts` with `pdfjs-dist` `getTextContent()` using `(x, y)` coordinates and median font height to group visual rows, cluster column X-anchors across consecutive multi-cell lines (handling empty cells without column shifting), and reconstruct Markdown tables with section breadcrumbs."

3. **Zero-Key Resilience & Verification Prompt**
   > "Ensure the app works out-of-the-box with zero paid API keys via Hybrid FTS5 BM25 + deterministic 384-dim vectors + grounded extractive synthesis, while seamlessly upgrading to Gemini, OpenAI, Anthropic, or Ollama when configured in `.env`. Write integration tests (`isolation`, `versioning`, `pdfTableParsing`, `ragGrounding`, `hardDelete`) and smoke-test the full Next.js -> Express cookie proxy."

---

## One Place the AI Was Wrong (and How We Caught It)

### Bug Caught: ESM Import Hoisting + Native `onnxruntime-node` DLL Failure on Node 26 Windows
- **What the AI generated initially:**
  1. `apps/api/src/config.ts` exported an eagerly evaluated `export const config = loadConfig()` snapshot at module load time.
  2. `apps/api/tests/helpers.ts` set `process.env.EMBEDDING_PROVIDER = "tfidf"` *after* its static `import { createApp } from "../src/app.js"` statement.
  3. `apps/api/package.json` included `@huggingface/transformers`, which eagerly loads native `onnxruntime-node` bindings.
- **Why it was wrong:**
  - In ES modules, static `import` declarations are hoisted and evaluated *before* the importing module's body runs. Therefore `config.embeddingProvider` froze at `"auto"` before `helpers.ts` mutated `process.env`!
  - Furthermore, on Windows + Node `v26.13.1` (and with npm 11's default `allowScripts` blocking postinstall scripts), `onnxruntime-node` failed at runtime with `ERR_DLOPEN_FAILED: A dynamic link library (DLL) initialization routine failed`.
- **How we caught it:**
  - Running `npm test` revealed `[embeddings] Local transformer model unavailable, falling back to hashed-tfidf-384` in stdout even though `helpers.ts` explicitly set `EMBEDDING_PROVIDER=tfidf`.
- **How we fixed it:**
  - Added dynamic environment readers (`getEmbeddingProviderPref()`, `getLlmProviderPref()`) in `apps/api/src/config.ts` so runtime/test env overrides work cleanly.
  - Removed the fragile native `onnxruntime-node` dependency from `apps/api/package.json` and kept embeddings 100% dependency-free locally (`tfidf:hashed-384` + SQLite FTS5 Porter BM25) with clean API-based upgrades for OpenAI, Gemini, and Ollama.

*(Secondary catch during production smoke-testing: `auth.ts` originally set `secure: process.env.NODE_ENV === "production"` on the session cookie, which breaks `http://localhost:3000` over plain HTTP in some clients during `npm start`; fixed to check `req.secure || req.headers["x-forwarded-proto"] === "https"` with `app.set("trust proxy", 1)`.)*
