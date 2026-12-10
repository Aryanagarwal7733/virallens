import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type {
  DocumentBrief,
  DocumentVersionDTO,
  LogicalDocumentDTO,
} from "@virallens/shared";
import { config } from "../config.js";
import { generateDocumentBrief } from "./briefGenerator.js";
import { chunkParsedDocument } from "./chunker.js";
import { embedTexts, serializeVector } from "./embeddings.js";
import { isSupportedFile, parseDocumentBuffer } from "./parser/index.js";

export function normalizeDocumentName(filename: string): string {
  const base = path.basename(filename).trim().toLowerCase();
  const ext = path.extname(base);
  const stem = base
    .slice(0, base.length - ext.length)
    .replace(/\s*\(\d+\)\s*$/, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return `${stem}${ext}`;
}

export function displayTitleFromFilename(filename: string): string {
  const base = path.basename(filename).trim();
  const ext = path.extname(base);
  return base.slice(0, base.length - ext.length) || base;
}

function safeFilename(filename: string): string {
  return path
    .basename(filename)
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .slice(0, 120);
}

interface VersionRow {
  id: string;
  logical_doc_id: string;
  version_number: number;
  original_filename: string;
  mime_type: string;
  byte_size: number;
  page_count: number;
  status: string;
  is_active: number;
  superseded_at: string | null;
  brief_json: string | null;
  error_message: string | null;
  created_at: string;
}

interface LogicalDocRow {
  id: string;
  title: string;
  normalized_name: string;
  active_version_id: string | null;
  created_at: string;
  updated_at: string;
}

function mapVersionRow(row: VersionRow): DocumentVersionDTO {
  let brief: DocumentBrief | null = null;
  if (row.brief_json) {
    try {
      brief = JSON.parse(row.brief_json) as DocumentBrief;
    } catch {
      brief = null;
    }
  }
  return {
    id: row.id,
    logicalDocId: row.logical_doc_id,
    versionNumber: row.version_number,
    originalFilename: row.original_filename,
    mimeType: row.mime_type,
    byteSize: row.byte_size,
    pageCount: row.page_count,
    status: row.status as DocumentVersionDTO["status"],
    isActive: row.is_active === 1,
    supersededAt: row.superseded_at,
    createdAt: row.created_at,
    brief,
    errorMessage: row.error_message,
  };
}

export function listUserDocuments(
  db: DatabaseSync,
  userId: string
): LogicalDocumentDTO[] {
  const logicalRows = db
    .prepare(
      `SELECT id, title, normalized_name, active_version_id, created_at, updated_at
       FROM logical_documents
       WHERE user_id = ?
       ORDER BY updated_at DESC`
    )
    .all(userId) as unknown as LogicalDocRow[];

  if (logicalRows.length === 0) return [];

  const versionRows = db
    .prepare(
      `SELECT id, logical_doc_id, version_number, original_filename, mime_type,
              byte_size, page_count, status, is_active, superseded_at,
              brief_json, error_message, created_at
       FROM document_versions
       WHERE user_id = ?
       ORDER BY version_number DESC`
    )
    .all(userId) as unknown as VersionRow[];

  const versionsByDoc = new Map<string, DocumentVersionDTO[]>();
  for (const v of versionRows) {
    const list = versionsByDoc.get(v.logical_doc_id) || [];
    list.push(mapVersionRow(v));
    versionsByDoc.set(v.logical_doc_id, list);
  }

  return logicalRows.map((doc) => {
    const versions = versionsByDoc.get(doc.id) || [];
    const activeVersion =
      versions.find((v) => v.id === doc.active_version_id) ||
      versions.find((v) => v.isActive) ||
      null;
    return {
      id: doc.id,
      title: doc.title,
      normalizedName: doc.normalized_name,
      activeVersionId: doc.active_version_id,
      createdAt: doc.created_at,
      updatedAt: doc.updated_at,
      activeVersion,
      versions,
    };
  });
}

export function getUserDocument(
  db: DatabaseSync,
  userId: string,
  logicalDocId: string
): LogicalDocumentDTO | null {
  const doc = db
    .prepare(
      `SELECT id, title, normalized_name, active_version_id, created_at, updated_at
       FROM logical_documents
       WHERE id = ? AND user_id = ?`
    )
    .get(logicalDocId, userId) as LogicalDocRow | undefined;

  if (!doc) return null;

  const versionRows = db
    .prepare(
      `SELECT id, logical_doc_id, version_number, original_filename, mime_type,
              byte_size, page_count, status, is_active, superseded_at,
              brief_json, error_message, created_at
       FROM document_versions
       WHERE logical_doc_id = ? AND user_id = ?
       ORDER BY version_number DESC`
    )
    .all(logicalDocId, userId) as unknown as VersionRow[];

  const versions = versionRows.map(mapVersionRow);
  const activeVersion =
    versions.find((v) => v.id === doc.active_version_id) ||
    versions.find((v) => v.isActive) ||
    null;

  return {
    id: doc.id,
    title: doc.title,
    normalizedName: doc.normalized_name,
    activeVersionId: doc.active_version_id,
    createdAt: doc.created_at,
    updatedAt: doc.updated_at,
    activeVersion,
    versions,
  };
}

export async function ingestDocumentUpload(
  db: DatabaseSync,
  params: {
    userId: string;
    originalFilename: string;
    mimeType: string;
    buffer: Buffer;
    targetLogicalDocId?: string;
    uploadsRootDir?: string;
  }
): Promise<LogicalDocumentDTO> {
  if (!isSupportedFile(params.originalFilename, params.mimeType)) {
    throw new Error(
      "Unsupported file type. Supported formats: PDF, DOCX, CSV, Markdown (.md), and Text (.txt)."
    );
  }
  if (params.buffer.length === 0) {
    throw new Error("Uploaded file is empty.");
  }

  const now = new Date().toISOString();
  const normalizedName = normalizeDocumentName(params.originalFilename);
  const fileHash = crypto
    .createHash("sha256")
    .update(params.buffer)
    .digest("hex");

  let logicalDoc: LogicalDocRow | undefined;
  if (params.targetLogicalDocId) {
    logicalDoc = db
      .prepare(
        `SELECT id, title, normalized_name, active_version_id, created_at, updated_at
         FROM logical_documents
         WHERE id = ? AND user_id = ?`
      )
      .get(params.targetLogicalDocId, params.userId) as
      | LogicalDocRow
      | undefined;
    if (!logicalDoc) {
      throw new Error("Target document not found.");
    }
  } else {
    logicalDoc = db
      .prepare(
        `SELECT id, title, normalized_name, active_version_id, created_at, updated_at
         FROM logical_documents
         WHERE user_id = ? AND normalized_name = ?`
      )
      .get(params.userId, normalizedName) as LogicalDocRow | undefined;
  }

  const isNewLogicalDoc = !logicalDoc;
  const logicalDocId = logicalDoc ? logicalDoc.id : crypto.randomUUID();
  const docTitle = logicalDoc
    ? logicalDoc.title
    : displayTitleFromFilename(params.originalFilename);

  let nextVersionNumber = 1;
  if (logicalDoc) {
    const maxRow = db
      .prepare(
        `SELECT COALESCE(MAX(version_number), 0) AS max_v
         FROM document_versions
         WHERE logical_doc_id = ? AND user_id = ?`
      )
      .get(logicalDocId, params.userId) as { max_v: number };
    nextVersionNumber = (maxRow?.max_v ?? 0) + 1;
  }

  const versionId = crypto.randomUUID();
  const uploadsRoot = params.uploadsRootDir || config.uploadsDir;
  const versionDir = path.join(uploadsRoot, params.userId, versionId);
  fs.mkdirSync(versionDir, { recursive: true });
  const storagePath = path.join(versionDir, safeFilename(params.originalFilename));
  fs.writeFileSync(storagePath, params.buffer);

  // Create initial processing records
  db.exec("BEGIN IMMEDIATE");
  try {
    if (isNewLogicalDoc) {
      db.prepare(
        `INSERT INTO logical_documents
         (id, user_id, title, normalized_name, active_version_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, NULL, ?, ?)`
      ).run(
        logicalDocId,
        params.userId,
        docTitle,
        normalizedName,
        now,
        now
      );
    }

    db.prepare(
      `INSERT INTO document_versions
       (id, logical_doc_id, user_id, version_number, original_filename, storage_path,
        file_hash, mime_type, byte_size, page_count, status, is_active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'processing', 0, ?)`
    ).run(
      versionId,
      logicalDocId,
      params.userId,
      nextVersionNumber,
      params.originalFilename,
      storagePath,
      fileHash,
      params.mimeType || "application/octet-stream",
      params.buffer.length,
      now
    );
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    fs.rmSync(versionDir, { recursive: true, force: true });
    throw err;
  }

  // Parse, chunk, embed, and atomically activate new version
  try {
    const parsed = await parseDocumentBuffer(
      params.buffer,
      params.originalFilename
    );
    const chunks = chunkParsedDocument(parsed, docTitle);
    if (chunks.length === 0) {
      throw new Error(
        "No extractable text found in this document (if it is a scanned image-only PDF, OCR is required)."
      );
    }

    const embeddings = await embedTexts(chunks.map((c) => c.searchText));
    const brief = generateDocumentBrief(docTitle, parsed, chunks);
    const briefJson = JSON.stringify(brief);
    const activatedAt = new Date().toISOString();

    db.exec("BEGIN IMMEDIATE");
    try {
      // Supersede all prior versions and purge their FTS entries
      db.prepare(
        `UPDATE document_versions
         SET is_active = 0,
             superseded_at = COALESCE(superseded_at, ?)
         WHERE logical_doc_id = ? AND user_id = ? AND id != ?`
      ).run(activatedAt, logicalDocId, params.userId, versionId);

      db.prepare(
        `DELETE FROM chunks_fts
         WHERE logical_doc_id = ? AND user_id = ? AND version_id != ?`
      ).run(logicalDocId, params.userId, versionId);

      // Insert new chunks & FTS5 rows
      const insertChunk = db.prepare(
        `INSERT INTO document_chunks
         (id, version_id, logical_doc_id, user_id, chunk_index, chunk_type,
          page_number, section_path, content, search_text, embedding_blob,
          embedding_model, token_count, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      const insertFts = db.prepare(
        `INSERT INTO chunks_fts
         (chunk_id, user_id, logical_doc_id, version_id, search_text)
         VALUES (?, ?, ?, ?, ?)`
      );

      for (let i = 0; i < chunks.length; i++) {
        const chunk = chunks[i];
        const emb = embeddings[i];
        const chunkId = crypto.randomUUID();
        insertChunk.run(
          chunkId,
          versionId,
          logicalDocId,
          params.userId,
          chunk.chunkIndex,
          chunk.chunkType,
          chunk.pageNumber,
          chunk.sectionPath,
          chunk.content,
          chunk.searchText,
          serializeVector(emb.vector),
          emb.model,
          chunk.tokenCount,
          activatedAt
        );
        insertFts.run(
          chunkId,
          params.userId,
          logicalDocId,
          versionId,
          chunk.searchText
        );
      }

      // Activate new version
      db.prepare(
        `UPDATE document_versions
         SET status = 'ready',
             is_active = 1,
             page_count = ?,
             brief_json = ?
         WHERE id = ? AND user_id = ?`
      ).run(parsed.pageCount, briefJson, versionId, params.userId);

      db.prepare(
        `UPDATE logical_documents
         SET active_version_id = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`
      ).run(versionId, activatedAt, logicalDocId, params.userId);

      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Document processing failed";
    db.prepare(
      `UPDATE document_versions
       SET status = 'failed', is_active = 0, error_message = ?
       WHERE id = ? AND user_id = ?`
    ).run(message, versionId, params.userId);
    throw new Error(message);
  }

  const updated = getUserDocument(db, params.userId, logicalDocId);
  if (!updated) {
    throw new Error("Document vanished after ingestion.");
  }
  return updated;
}
