import fs from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type { Citation, DeleteReceipt } from "@virallens/shared";
import { config } from "../config.js";

function removeVersionFiles(storagePaths: string[], uploadsRoot: string): number {
  let deletedFiles = 0;
  const resolvedRoot = path.resolve(uploadsRoot);
  for (const sp of storagePaths) {
    const resolvedFile = path.resolve(sp);
    if (!resolvedFile.startsWith(resolvedRoot)) continue;
    const versionDir = path.dirname(resolvedFile);
    if (fs.existsSync(resolvedFile)) {
      deletedFiles++;
    }
    if (versionDir.startsWith(resolvedRoot) && fs.existsSync(versionDir)) {
      fs.rmSync(versionDir, { recursive: true, force: true });
    }
  }
  return deletedFiles;
}

function redactCitationsForDeletedDocs(
  db: DatabaseSync,
  userId: string,
  opts: { logicalDocId?: string; versionId?: string }
): void {
  const messages = db
    .prepare(
      `SELECT id, citations_json FROM chat_messages
       WHERE user_id = ? AND citations_json != '[]'`
    )
    .all(userId) as Array<{ id: string; citations_json: string }>;

  const updateStmt = db.prepare(
    `UPDATE chat_messages SET citations_json = ? WHERE id = ? AND user_id = ?`
  );

  for (const msg of messages) {
    let citations: Citation[];
    try {
      citations = JSON.parse(msg.citations_json) as Citation[];
    } catch {
      continue;
    }
    let changed = false;
    const next = citations.map((c) => {
      const matches =
        (opts.logicalDocId && c.logicalDocId === opts.logicalDocId) ||
        (opts.versionId && c.versionId === opts.versionId);
      if (!matches) return c;
      changed = true;
      return {
        ...c,
        excerpt: "[Removed when document was deleted]",
        fullContent: "[Removed when document was deleted]",
        redacted: true,
      };
    });
    if (changed) {
      updateStmt.run(JSON.stringify(next), msg.id, userId);
    }
  }
}

export function deleteLogicalDocument(
  db: DatabaseSync,
  userId: string,
  logicalDocId: string,
  uploadsRootDir?: string
): DeleteReceipt | null {
  const doc = db
    .prepare(
      `SELECT id FROM logical_documents WHERE id = ? AND user_id = ?`
    )
    .get(logicalDocId, userId) as { id: string } | undefined;

  if (!doc) return null;

  const versions = db
    .prepare(
      `SELECT id, storage_path FROM document_versions
       WHERE logical_doc_id = ? AND user_id = ?`
    )
    .all(logicalDocId, userId) as Array<{ id: string; storage_path: string }>;

  const chunkCountRow = db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM document_chunks
       WHERE logical_doc_id = ? AND user_id = ?`
    )
    .get(logicalDocId, userId) as { cnt: number };

  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare(
      `DELETE FROM chunks_fts WHERE logical_doc_id = ? AND user_id = ?`
    ).run(logicalDocId, userId);
    db.prepare(
      `DELETE FROM document_chunks WHERE logical_doc_id = ? AND user_id = ?`
    ).run(logicalDocId, userId);
    db.prepare(
      `DELETE FROM document_versions WHERE logical_doc_id = ? AND user_id = ?`
    ).run(logicalDocId, userId);
    db.prepare(
      `UPDATE chat_sessions SET scoped_logical_doc_id = NULL
       WHERE scoped_logical_doc_id = ? AND user_id = ?`
    ).run(logicalDocId, userId);
    db.prepare(
      `DELETE FROM logical_documents WHERE id = ? AND user_id = ?`
    ).run(logicalDocId, userId);

    redactCitationsForDeletedDocs(db, userId, { logicalDocId });
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }

  const deletedFiles = removeVersionFiles(
    versions.map((v) => v.storage_path),
    uploadsRootDir || config.uploadsDir
  );

  return {
    deletedLogicalDocId: logicalDocId,
    deletedVersions: versions.length,
    deletedChunks: chunkCountRow?.cnt ?? 0,
    deletedFiles,
  };
}

export function deleteDocumentVersion(
  db: DatabaseSync,
  userId: string,
  logicalDocId: string,
  versionId: string,
  uploadsRootDir?: string
): DeleteReceipt | null {
  const version = db
    .prepare(
      `SELECT id, storage_path, is_active
       FROM document_versions
       WHERE id = ? AND logical_doc_id = ? AND user_id = ?`
    )
    .get(versionId, logicalDocId, userId) as
    | { id: string; storage_path: string; is_active: number }
    | undefined;

  if (!version) return null;

  const remainingCountRow = db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM document_versions
       WHERE logical_doc_id = ? AND user_id = ? AND id != ?`
    )
    .get(logicalDocId, userId, versionId) as { cnt: number };

  if (remainingCountRow.cnt === 0) {
    return deleteLogicalDocument(db, userId, logicalDocId, uploadsRootDir);
  }

  const chunkCountRow = db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM document_chunks
       WHERE version_id = ? AND user_id = ?`
    )
    .get(versionId, userId) as { cnt: number };

  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare(
      `DELETE FROM chunks_fts WHERE version_id = ? AND user_id = ?`
    ).run(versionId, userId);
    db.prepare(
      `DELETE FROM document_chunks WHERE version_id = ? AND user_id = ?`
    ).run(versionId, userId);
    db.prepare(
      `DELETE FROM document_versions WHERE id = ? AND user_id = ?`
    ).run(versionId, userId);

    if (version.is_active === 1) {
      // Do not silently resurrect an old superseded version
      db.prepare(
        `UPDATE logical_documents SET active_version_id = NULL, updated_at = ?
         WHERE id = ? AND user_id = ?`
      ).run(new Date().toISOString(), logicalDocId, userId);
    }

    redactCitationsForDeletedDocs(db, userId, { versionId });
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }

  const deletedFiles = removeVersionFiles(
    [version.storage_path],
    uploadsRootDir || config.uploadsDir
  );

  return {
    deletedVersionId: versionId,
    deletedVersions: 1,
    deletedChunks: chunkCountRow?.cnt ?? 0,
    deletedFiles,
  };
}

export function deleteUserAccount(
  db: DatabaseSync,
  userId: string,
  uploadsRootDir?: string
): void {
  const uploadsRoot = uploadsRootDir || config.uploadsDir;
  const userUploadDir = path.resolve(path.join(uploadsRoot, userId));
  const resolvedRoot = path.resolve(uploadsRoot);

  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare(`DELETE FROM chunks_fts WHERE user_id = ?`).run(userId);
    db.prepare(`DELETE FROM users WHERE id = ?`).run(userId);
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }

  if (
    userUploadDir.startsWith(resolvedRoot) &&
    userUploadDir !== resolvedRoot &&
    fs.existsSync(userUploadDir)
  ) {
    fs.rmSync(userUploadDir, { recursive: true, force: true });
  }
}
