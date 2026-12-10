# ViralLens Docs — Private, Version-Aware Document Chat (RAG)

A full-stack TypeScript retrieval-augmented generation (RAG) application built from scratch with **Next.js + Tailwind CSS** (`apps/web`), **Express** (`apps/api`), and **embedded SQLite + FTS5** (`node:sqlite`).

Designed around six core user promises:
1. **Grounded Answers or Abstention** — Refuses to guess when evidence is missing; every claim links `[1]` to its exact document, version, page, section, and verbatim excerpt/table.
2. **Strict Multi-Tenant Privacy** — Per-account isolated vaults; every SQL, FTS5, and vector query enforces `user_id = ?` inside the retrieval query itself.
3. **Version-Safe Retrieval** — Uploading a newer version atomically supersedes the old version and purges its FTS5 index entries so outdated answers cannot resurface.
4. **Table-Aware PDF Parsing** — Uses `pdfjs-dist` `(x, y)` coordinate clustering to reconstruct multi-column PDF tables into structured Markdown tables and keeps tables intact during chunking.
5. **Document Briefs for Unfamiliar Files** — Automatically extracts document type, summary, key figures/dates, section outline, extracted table/chunk preview, and clickable starter questions on upload.
6. **Verified Hard Deletion** — Deleting a document or account permanently removes DB rows, FTS5 entries, vectors, raw files on disk, and redacts stored citation excerpts.

---

## Quick Start (One Command)

**Prerequisites:** Node.js `>= 22.5.0` (uses built-in `node:sqlite` with FTS5 — no Docker, Postgres, or C++ build tools required).

```bash
# 1. Install dependencies
npm install

# 2. (Optional) Configure an LLM/embedding key in .env
cp .env.example .env

# 3. Start both Express API (:4000) and Next.js Web (:3000) in one command
npm run dev
```

Open **[http://localhost:3000](http://localhost:3000)** in your browser.

### Production Build & Start
```bash
npm run build
npm start
```

### Zero-Key Mode vs. External LLM Mode
- **Out of the box (no API keys required):** Runs in **Local Extractive Mode** using hybrid SQLite FTS5 BM25 + 384-dim feature-hashed vectors + deterministic sentence/table-row citation extraction. You can sign up, upload PDFs with tables, test versioning, privacy, abstention, and hard deletion immediately.
- **With an LLM key in `.env`:** Set any one of `GEMINI_API_KEY`, `OPENAI_API_KEY` (or OpenAI-compatible `OPENAI_BASE_URL`), `ANTHROPIC_API_KEY`, or `OLLAMA_MODEL` for full generative synthesis with strict inline `[n]` citation enforcement.

### Running Automated Tests
```bash
npm test
```
Runs integration tests in `apps/api/tests/`:
- `isolation.test.ts` — proves User B cannot list, view, query, or delete User A's documents.
- `versioning.test.ts` — proves uploading `v2` supersedes `v1`, purges `v1` from `chunks_fts`, and only retrieves `v2`.
- `pdfTableParsing.test.ts` — generates a real multi-page PDF via `pdfkit` with a 4-column pricing/SLA table and verifies Markdown table reconstruction and row-column accuracy.
- `ragGrounding.test.ts` — proves abstention (`grounded: false`) on unsupported questions and verifies Document Brief generation.
- `hardDelete.test.ts` — proves deletion leaves 0 DB/FTS rows, removes files from disk, redacts historical citations, and blocks subsequent retrieval.

---

## How It Works

```
Browser (Next.js :3000)
   │  Same-origin /api/* rewrite proxy + HttpOnly JWT Cookie
   ▼
Express API (:4000)
   ├── Auth & Isolation     scrypt password hashing + JWT cookie + requireAuth
   ├── Ingestion Pipeline   PDF (pdfjs-dist x/y table layout), DOCX (mammoth), CSV, MD, TXT
   │                        ──▶ Structure-aware chunker (preserves whole Markdown tables)
   │                        ──▶ Document Brief extractor + Embeddings
   │                        ──▶ Atomic SQLite transaction (supersede old version + purge old FTS)
   ├── Hybrid Retrieval     Scoped strictly by (user_id, is_active = 1, status = 'ready')
   │                        ──▶ FTS5 BM25 + Cosine Vector Similarity + RRF + Keyword Gate
   ├── Grounded Answerer    Abstains if insufficient evidence; otherwise generates cited [n] answer
   └── Hard Deletion        Deletes chunks, chunks_fts, versions, disk files + redacts citations
```

---

## Key Decisions & Trade-Offs

| Decision | Why | Trade-off |
| --- | --- | --- |
| **Embedded `node:sqlite` + FTS5 + Float32 BLOB vectors** instead of Postgres/pgvector or Pinecone | Enables a true **one-command startup** (`npm run dev`) with zero Docker/external DB friction for evaluators and single-node deployments. | Linear cosine scan over a user's active chunks is sub-5ms for thousands of chunks, but would need HNSW/pgvector sharding beyond ~100k chunks per user. |
| **Custom `pdfjs-dist` coordinate parser** instead of `pdf-parse` | `pdf-parse` flattens multi-column tables into mixed text lines, destroying row-column relationships. Clustering `(x, y)` coordinates recovers column anchors and emits Markdown tables. | Heuristic X-anchor clustering handles standard digital PDFs well, but borderless irregular layouts or rotated tables can still misalign. |
| **Auto-versioning only on normalized exact filename + explicit "New ver" button** | Prevents accidentally overwriting `contract-2025.pdf` with `contract-2026.pdf`, while making re-uploads of `policy.pdf` seamless and supporting explicit version linking for renamed revisions. | Users who rename `v1.pdf` to `v2_final.pdf` must click **New ver** on the existing card rather than dropping it globally. |
| **Same-origin Next.js `/api/*` rewrite proxy + `HttpOnly` cookie** | Eliminates browser CORS/cookie domain mismatches and keeps JWTs inaccessible to client-side JS (XSS protection). | `next.config.ts` `rewrites()` binds `API_PORT` at build time for `next start` (default `4000`). |
| **Zero-native-DLL local embeddings fallback (`tfidf:hashed-384` + FTS5 Porter BM25)** | Avoided `onnxruntime-node` after catching `ERR_DLOPEN_FAILED` on Node 26 Windows (`npm` script blocking + ABI mismatch). Keeps `npm install` fast and cross-platform. | Pure lexical + subword hashing lacks deep synonym matching unless `OPENAI_API_KEY`, `GEMINI_API_KEY`, or `OLLAMA_EMBED_MODEL` is configured. |

---

## What We Chose Not to Build (and Why)

1. **OCR for Scanned Image-Only PDFs (e.g., Tesseract):** Adding native OCR binaries significantly complicates cross-platform one-command setup. Instead, image-only PDFs fail loudly with a clear message rather than silently indexing empty text.
2. **Real-Time Streaming (SSE) & Multi-User Team Sharing:** Streaming adds parser complexity for inline `[n]` citation validation, and shared workspaces blur the strict single-owner privacy guarantee requested by early users. Both are straightforward extensions once single-vault trust is solid.
3. **Background Job Queue (Redis / BullMQ):** Files up to 25 MB process in under a second locally; an external Redis broker would break zero-dependency setup.

---

## Biggest Risks in This Product

1. **Complex Scanned or Visual-Only PDFs (Charts, Nested Merged-Cell Tables):** Text-coordinate extraction fails on scanned PDFs and complex nested cell spans; production scale would pair multimodal VLM page parsing or dedicated layout models (e.g. Docling/Unstructured) with OCR.
2. **Citation Faithfulness Drift Under LLM Synthesis:** Even when retrieved chunks are accurate, an LLM can subtly misread a qualifier ("up to \$500" vs "\$500"). We mitigate this with verbatim source inspection (`[1]` opens the exact raw table/excerpt), strict low temperature (`0.1`), and an abstention gate—yet human verification via the Evidence Panel remains essential for high-stakes decisions.
3. **Embedding Space Drift Across Config Changes:** Switching `EMBEDDING_PROVIDER` mid-lifecycle changes vector dimensions. We store `embedding_model` per chunk and query each model separately, but production would add a background re-indexing job when switching providers.
4. **Local Filesystem & SQLite Single-Node Limits:** Moving beyond a single machine requires migrating `node:sqlite` to PostgreSQL + `pgvector` and `data/uploads/` to encrypted object storage (S3/GCS with per-tenant KMS or envelope encryption).

---

## AI Setup

See [CLAUDE.md](./CLAUDE.md) for the rules, main prompts used, and a documented case where the AI got something wrong (ESM import hoisting vs `process.env` + `onnxruntime-node` DLL failure) and how it was caught and fixed.
