import type { DatabaseSync } from "node:sqlite";
import type { ChunkType, GroundingConfidence } from "@virallens/shared";
import {
  cosineSimilarity,
  deserializeVector,
  embedTexts,
} from "./embeddings.js";

export interface RetrievedChunk {
  chunkId: string;
  logicalDocId: string;
  versionId: string;
  documentTitle: string;
  versionNumber: number;
  pageNumber: number | null;
  sectionPath: string | null;
  chunkType: ChunkType;
  content: string;
  searchText: string;
  bm25Rank: number | null;
  vectorRank: number | null;
  cosineScore: number;
  keywordCoverage: number;
  rrfScore: number;
}

export interface RetrievalOutput {
  chunks: RetrievedChunk[];
  confidence: GroundingConfidence;
  isOverviewQuery: boolean;
  activeDocumentCount: number;
}

const STOP_WORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "been", "by", "can", "could",
  "did", "do", "does", "for", "from", "had", "has", "have", "how", "i", "in",
  "is", "it", "its", "may", "me", "my", "of", "on", "or", "our", "should",
  "that", "the", "their", "them", "there", "these", "they", "this", "to",
  "was", "we", "were", "what", "when", "where", "which", "who", "why", "will",
  "with", "would", "you", "your",
]);

export function extractQueryTerms(question: string): string[] {
  const raw = question
    .toLowerCase()
    .replace(/[^a-z0-9$%.-]+/g, " ")
    .split(/\s+/)
    .map((t) => t.replace(/^[.-]+|[.-]+$/g, ""))
    .filter((t) => t.length >= 2);

  const nonStop = raw.filter((t) => !STOP_WORDS.has(t));
  return Array.from(new Set(nonStop.length > 0 ? nonStop : raw));
}

function buildFtsQuery(terms: string[]): string | null {
  const safeTerms = terms
    .map((t) => t.replace(/[^a-z0-9]/gi, ""))
    .filter((t) => t.length >= 2)
    .slice(0, 14);
  if (safeTerms.length === 0) return null;
  return safeTerms.map((t) => `"${t}"`).join(" OR ");
}

function isOverviewQuestion(question: string): boolean {
  const q = question.toLowerCase().trim();
  return (
    /\b(what (documents|files) do i have|summarize (my|all|the) (documents|files|doc)|overview|what is in (this|these|my) (document|file|doc|docs)|tell me about (this|these|my) (document|file|doc|docs)|key takeaways|main points)\b/.test(
      q
    ) || q.length < 40 && /\b(summary|summarize|overview|contents)\b/.test(q)
  );
}

function computeKeywordCoverage(terms: string[], text: string): number {
  if (terms.length === 0) return 0;
  const lower = text.toLowerCase();
  let hits = 0;
  for (const term of terms) {
    if (lower.includes(term)) hits++;
  }
  return hits / terms.length;
}

interface RawActiveChunkRow {
  chunk_id: string;
  logical_doc_id: string;
  version_id: string;
  document_title: string;
  version_number: number;
  page_number: number | null;
  section_path: string | null;
  chunk_type: string;
  content: string;
  search_text: string;
  embedding_blob: Uint8Array;
  embedding_model: string;
  chunk_index: number;
}

export async function retrieveRelevantChunks(
  db: DatabaseSync,
  params: {
    userId: string;
    question: string;
    scopedLogicalDocId?: string | null;
    topK?: number;
  }
): Promise<RetrievalOutput> {
  const topK = params.topK ?? 6;
  const overview = isOverviewQuestion(params.question);

  // Count active ready documents strictly for this user
  const docCountRow = db
    .prepare(
      `SELECT COUNT(DISTINCT ld.id) as cnt
       FROM logical_documents ld
       JOIN document_versions dv ON dv.id = ld.active_version_id
       WHERE ld.user_id = ?
         AND dv.user_id = ?
         AND dv.is_active = 1
         AND dv.status = 'ready'
         ${params.scopedLogicalDocId ? "AND ld.id = ?" : ""}`
    )
    .get(
      ...(params.scopedLogicalDocId
        ? [params.userId, params.userId, params.scopedLogicalDocId]
        : [params.userId, params.userId])
    ) as { cnt: number };

  const activeDocumentCount = docCountRow?.cnt ?? 0;
  if (activeDocumentCount === 0) {
    return {
      chunks: [],
      confidence: "insufficient_evidence",
      isOverviewQuery: overview,
      activeDocumentCount: 0,
    };
  }

  // Load only active, ready chunks belonging strictly to params.userId
  const sql = `
    SELECT
      dc.id AS chunk_id,
      dc.logical_doc_id,
      dc.version_id,
      ld.title AS document_title,
      dv.version_number,
      dc.page_number,
      dc.section_path,
      dc.chunk_type,
      dc.content,
      dc.search_text,
      dc.embedding_blob,
      dc.embedding_model,
      dc.chunk_index
    FROM document_chunks dc
    JOIN document_versions dv ON dv.id = dc.version_id
    JOIN logical_documents ld ON ld.id = dc.logical_doc_id
    WHERE dc.user_id = ?
      AND dv.user_id = ?
      AND ld.user_id = ?
      AND dv.is_active = 1
      AND dv.status = 'ready'
      ${params.scopedLogicalDocId ? "AND dc.logical_doc_id = ?" : ""}
    ORDER BY ld.updated_at DESC, dc.chunk_index ASC
  `;

  const rows = db
    .prepare(sql)
    .all(
      ...(params.scopedLogicalDocId
        ? [params.userId, params.userId, params.userId, params.scopedLogicalDocId]
        : [params.userId, params.userId, params.userId])
    ) as unknown as RawActiveChunkRow[];

  if (rows.length === 0) {
    return {
      chunks: [],
      confidence: "insufficient_evidence",
      isOverviewQuery: overview,
      activeDocumentCount,
    };
  }

  // Overview shortcut: pick representative early chunks across active documents
  if (overview) {
    const picked: RetrievedChunk[] = [];
    const seenPerDoc = new Map<string, number>();
    for (const row of rows) {
      const count = seenPerDoc.get(row.logical_doc_id) ?? 0;
      if (count >= 2) continue;
      seenPerDoc.set(row.logical_doc_id, count + 1);
      picked.push({
        chunkId: row.chunk_id,
        logicalDocId: row.logical_doc_id,
        versionId: row.version_id,
        documentTitle: row.document_title,
        versionNumber: row.version_number,
        pageNumber: row.page_number,
        sectionPath: row.section_path,
        chunkType: row.chunk_type as ChunkType,
        content: row.content,
        searchText: row.search_text,
        bm25Rank: null,
        vectorRank: null,
        cosineScore: 0.75,
        keywordCoverage: 1,
        rrfScore: 1,
      });
      if (picked.length >= topK) break;
    }
    return {
      chunks: picked,
      confidence: "high",
      isOverviewQuery: true,
      activeDocumentCount,
    };
  }

  const rowMap = new Map<string, RawActiveChunkRow>();
  for (const r of rows) rowMap.set(r.chunk_id, r);

  // 1. Sparse BM25 via FTS5 (strictly scoped by user_id & active join)
  const terms = extractQueryTerms(params.question);
  const ftsQuery = buildFtsQuery(terms);
  const bm25RankMap = new Map<string, number>();

  if (ftsQuery) {
    try {
      const ftsSql = `
        SELECT f.chunk_id, bm25(chunks_fts) AS score
        FROM chunks_fts f
        JOIN document_versions dv ON dv.id = f.version_id
        WHERE chunks_fts MATCH ?
          AND f.user_id = ?
          AND dv.user_id = ?
          AND dv.is_active = 1
          AND dv.status = 'ready'
          ${params.scopedLogicalDocId ? "AND f.logical_doc_id = ?" : ""}
        ORDER BY score ASC
        LIMIT 30
      `;
      const ftsRows = db
        .prepare(ftsSql)
        .all(
          ...(params.scopedLogicalDocId
            ? [ftsQuery, params.userId, params.userId, params.scopedLogicalDocId]
            : [ftsQuery, params.userId, params.userId])
        ) as Array<{ chunk_id: string; score: number }>;

      ftsRows.forEach((r, idx) => {
        if (rowMap.has(r.chunk_id)) {
          bm25RankMap.set(r.chunk_id, idx + 1);
        }
      });
    } catch (err) {
      console.warn("[retrieval] FTS5 query error, continuing with dense search:", err);
    }
  }

  // 2. Dense vector similarity grouped by chunk embedding_model
  const modelsPresent = Array.from(new Set(rows.map((r) => r.embedding_model)));
  const queryVecByModel = new Map<string, Float32Array>();
  for (const modelName of modelsPresent) {
    const [res] = await embedTexts([params.question], modelName);
    queryVecByModel.set(modelName, res.vector);
  }

  const vectorScored: Array<{ chunkId: string; cosine: number }> = [];
  for (const row of rows) {
    const qVec = queryVecByModel.get(row.embedding_model);
    if (!qVec) continue;
    const cVec = deserializeVector(row.embedding_blob);
    const sim = cosineSimilarity(qVec, cVec);
    vectorScored.push({ chunkId: row.chunk_id, cosine: sim });
  }
  vectorScored.sort((a, b) => b.cosine - a.cosine);

  const vectorRankMap = new Map<string, { rank: number; cosine: number }>();
  vectorScored.forEach((item, idx) => {
    vectorRankMap.set(item.chunkId, { rank: idx + 1, cosine: item.cosine });
  });

  // 3. Reciprocal Rank Fusion + lexical coverage + table precision bonus
  const RRF_K = 40;
  const scoredChunks: RetrievedChunk[] = [];

  for (const row of rows) {
    const bm25Rank = bm25RankMap.get(row.chunk_id) ?? null;
    const vecInfo = vectorRankMap.get(row.chunk_id);
    const vectorRank = vecInfo ? vecInfo.rank : null;
    const cosineScore = vecInfo ? vecInfo.cosine : 0;
    const keywordCoverage = computeKeywordCoverage(terms, row.search_text);

    let rrfScore = 0;
    if (bm25Rank !== null) {
      rrfScore += 1.15 / (RRF_K + bm25Rank);
    }
    if (vectorRank !== null && cosineScore > 0.12) {
      rrfScore += 1.0 / (RRF_K + vectorRank);
    }
    // Boost strong exact keyword coverage (crucial for policy clauses, table keys, numbers)
    rrfScore += keywordCoverage * 0.035;

    // Slight boost for structured table chunks when query asks for numbers/pricing/rates/comparison
    if (
      row.chunk_type === "table" &&
      /\b(how much|cost|price|pricing|fee|rate|limit|sla|tier|plan|table|compare|percentage|days|hours|amount|\$)\b/i.test(
        params.question
      )
    ) {
      rrfScore += 0.006;
    }

    scoredChunks.push({
      chunkId: row.chunk_id,
      logicalDocId: row.logical_doc_id,
      versionId: row.version_id,
      documentTitle: row.document_title,
      versionNumber: row.version_number,
      pageNumber: row.page_number,
      sectionPath: row.section_path,
      chunkType: row.chunk_type as ChunkType,
      content: row.content,
      searchText: row.search_text,
      bm25Rank,
      vectorRank,
      cosineScore,
      keywordCoverage,
      rrfScore,
    });
  }

  scoredChunks.sort((a, b) => b.rrfScore - a.rrfScore);

  const top = scoredChunks[0];
  if (!top) {
    return {
      chunks: [],
      confidence: "insufficient_evidence",
      isOverviewQuery: false,
      activeDocumentCount,
    };
  }

  // Groundedness / Abstention Gate:
  // Reject if neither sparse BM25 nor meaningful keyword coverage nor strong semantic similarity exists
  const hasLexicalSignal =
    top.bm25Rank !== null || top.keywordCoverage >= 0.34;
  const hasSemanticSignal = top.cosineScore >= 0.28;

  if (!hasLexicalSignal && !hasSemanticSignal) {
    return {
      chunks: [],
      confidence: "insufficient_evidence",
      isOverviewQuery: false,
      activeDocumentCount,
    };
  }

  // Filter out completely irrelevant tail chunks
  const relevant = scoredChunks.filter(
    (c) =>
      c.bm25Rank !== null ||
      c.keywordCoverage >= 0.25 ||
      c.cosineScore >= Math.max(0.24, top.cosineScore * 0.65)
  );

  // MMR-inspired diversity selection: avoid saturating topK with near-duplicate chunks
  const selected: RetrievedChunk[] = [];
  for (const cand of relevant) {
    if (selected.length >= topK) break;
    const isNearDuplicate = selected.some((picked) => {
      if (picked.versionId !== cand.versionId) return false;
      const a = picked.content.slice(0, 120);
      const b = cand.content.slice(0, 120);
      return a === b;
    });
    if (!isNearDuplicate) {
      selected.push(cand);
    }
  }

  const confidence: GroundingConfidence =
    top.bm25Rank !== null && (top.keywordCoverage >= 0.5 || top.cosineScore >= 0.4)
      ? "high"
      : top.keywordCoverage >= 0.34 || top.cosineScore >= 0.32
        ? "medium"
        : "insufficient_evidence";

  if (confidence === "insufficient_evidence") {
    return {
      chunks: [],
      confidence: "insufficient_evidence",
      isOverviewQuery: false,
      activeDocumentCount,
    };
  }

  return {
    chunks: selected,
    confidence,
    isOverviewQuery: false,
    activeDocumentCount,
  };
}
