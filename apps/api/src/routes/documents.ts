import { Router } from "express";
import multer from "multer";
import type { DatabaseSync } from "node:sqlite";
import { config } from "../config.js";
import {
  createRequireAuth,
  type AuthenticatedRequest,
} from "../middleware/auth.js";
import {
  deleteDocumentVersion,
  deleteLogicalDocument,
} from "../services/deletion.js";
import {
  getUserDocument,
  ingestDocumentUpload,
  listUserDocuments,
} from "../services/ingestion.js";

export function createDocumentsRouter(
  db: DatabaseSync,
  uploadsRootDir?: string
): Router {
  const router = Router();
  const requireAuth = createRequireAuth(db);

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: config.maxUploadBytes },
  });

  router.use(requireAuth);

  router.get("/", (req: AuthenticatedRequest, res) => {
    const documents = listUserDocuments(db, req.user!.id);
    res.json({ documents });
  });

  router.post(
    "/upload",
    upload.single("file"),
    async (req: AuthenticatedRequest, res) => {
      if (!req.file) {
        res.status(400).json({ error: "No file uploaded." });
        return;
      }

      const targetLogicalDocId =
        typeof req.body?.targetLogicalDocId === "string" &&
        req.body.targetLogicalDocId.trim().length > 0
          ? req.body.targetLogicalDocId.trim()
          : undefined;

      try {
        const document = await ingestDocumentUpload(db, {
          userId: req.user!.id,
          originalFilename: req.file.originalname,
          mimeType: req.file.mimetype,
          buffer: req.file.buffer,
          targetLogicalDocId,
          uploadsRootDir,
        });
        res.status(201).json({ document });
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Failed to process document";
        res.status(400).json({ error: message });
      }
    }
  );

  router.get("/:id", (req: AuthenticatedRequest, res) => {
    const id = String(req.params.id);
    const document = getUserDocument(db, req.user!.id, id);
    if (!document) {
      res.status(404).json({ error: "Document not found." });
      return;
    }
    res.json({ document });
  });

  router.get("/:id/chunks", (req: AuthenticatedRequest, res) => {
    const id = String(req.params.id);
    const document = getUserDocument(db, req.user!.id, id);
    if (!document || !document.activeVersion) {
      res.status(404).json({ error: "Active document version not found." });
      return;
    }

    const chunks = db
      .prepare(
        `SELECT id, chunk_index, chunk_type, page_number, section_path, content, token_count
         FROM document_chunks
         WHERE version_id = ? AND user_id = ?
         ORDER BY chunk_index ASC
         LIMIT 100`
      )
      .all(document.activeVersion.id, req.user!.id) as Array<{
      id: string;
      chunk_index: number;
      chunk_type: string;
      page_number: number | null;
      section_path: string | null;
      content: string;
      token_count: number;
    }>;

    res.json({
      versionId: document.activeVersion.id,
      versionNumber: document.activeVersion.versionNumber,
      chunks: chunks.map((c) => ({
        id: c.id,
        chunkIndex: c.chunk_index,
        chunkType: c.chunk_type,
        pageNumber: c.page_number,
        sectionPath: c.section_path,
        content: c.content,
        tokenCount: c.token_count,
      })),
    });
  });

  router.delete("/:id", (req: AuthenticatedRequest, res) => {
    const id = String(req.params.id);
    const receipt = deleteLogicalDocument(
      db,
      req.user!.id,
      id,
      uploadsRootDir
    );
    if (!receipt) {
      res.status(404).json({ error: "Document not found." });
      return;
    }
    res.json({ receipt });
  });

  router.delete(
    "/:id/versions/:versionId",
    (req: AuthenticatedRequest, res) => {
      const id = String(req.params.id);
      const versionId = String(req.params.versionId);
      const receipt = deleteDocumentVersion(
        db,
        req.user!.id,
        id,
        versionId,
        uploadsRootDir
      );
      if (!receipt) {
        res.status(404).json({ error: "Document version not found." });
        return;
      }
      res.json({ receipt });
    }
  );

  return router;
}
