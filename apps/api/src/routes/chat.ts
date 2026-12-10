import crypto from "node:crypto";
import { Router } from "express";
import type { DatabaseSync } from "node:sqlite";
import {
  ChatQuerySchema,
  type ChatMessageDTO,
  type ChatSessionDTO,
  type Citation,
  type GroundingConfidence,
} from "@virallens/shared";
import {
  createRequireAuth,
  type AuthenticatedRequest,
} from "../middleware/auth.js";
import { generateGroundedAnswer } from "../services/llm.js";
import { retrieveRelevantChunks } from "../services/retrieval.js";

interface SessionRow {
  id: string;
  title: string;
  scoped_logical_doc_id: string | null;
  created_at: string;
  updated_at: string;
}

interface MessageRow {
  id: string;
  session_id: string;
  role: string;
  content: string;
  citations_json: string;
  grounded: number;
  confidence: string;
  provider_used: string;
  created_at: string;
}

function mapSession(r: SessionRow): ChatSessionDTO {
  return {
    id: r.id,
    title: r.title,
    scopedLogicalDocId: r.scoped_logical_doc_id,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function mapMessage(r: MessageRow): ChatMessageDTO {
  let citations: Citation[] = [];
  try {
    citations = JSON.parse(r.citations_json) as Citation[];
  } catch {
    citations = [];
  }
  return {
    id: r.id,
    sessionId: r.session_id,
    role: r.role as "user" | "assistant",
    content: r.content,
    citations,
    grounded: r.grounded === 1,
    confidence: r.confidence as GroundingConfidence,
    providerUsed: r.provider_used,
    createdAt: r.created_at,
  };
}

export function createChatRouter(db: DatabaseSync): Router {
  const router = Router();
  const requireAuth = createRequireAuth(db);
  router.use(requireAuth);

  router.get("/sessions", (req: AuthenticatedRequest, res) => {
    const rows = db
      .prepare(
        `SELECT id, title, scoped_logical_doc_id, created_at, updated_at
         FROM chat_sessions
         WHERE user_id = ?
         ORDER BY updated_at DESC`
      )
      .all(req.user!.id) as unknown as SessionRow[];
    res.json({ sessions: rows.map(mapSession) });
  });

  router.post("/sessions", (req: AuthenticatedRequest, res) => {
    const scopedLogicalDocId =
      typeof req.body?.scopedLogicalDocId === "string"
        ? req.body.scopedLogicalDocId
        : null;

    if (scopedLogicalDocId) {
      const owns = db
        .prepare(
          `SELECT id FROM logical_documents WHERE id = ? AND user_id = ?`
        )
        .get(scopedLogicalDocId, req.user!.id);
      if (!owns) {
        res.status(404).json({ error: "Scoped document not found." });
        return;
      }
    }

    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const title =
      typeof req.body?.title === "string" && req.body.title.trim()
        ? req.body.title.trim().slice(0, 80)
        : "New conversation";

    db.prepare(
      `INSERT INTO chat_sessions (id, user_id, title, scoped_logical_doc_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(id, req.user!.id, title, scopedLogicalDocId, now, now);

    res.status(201).json({
      session: {
        id,
        title,
        scopedLogicalDocId,
        createdAt: now,
        updatedAt: now,
      },
    });
  });

  router.get("/sessions/:id/messages", (req: AuthenticatedRequest, res) => {
    const sessionId = String(req.params.id);
    const session = db
      .prepare(
        `SELECT id, title, scoped_logical_doc_id, created_at, updated_at
         FROM chat_sessions WHERE id = ? AND user_id = ?`
      )
      .get(sessionId, req.user!.id) as SessionRow | undefined;

    if (!session) {
      res.status(404).json({ error: "Chat session not found." });
      return;
    }

    const rows = db
      .prepare(
        `SELECT id, session_id, role, content, citations_json, grounded, confidence, provider_used, created_at
         FROM chat_messages
         WHERE session_id = ? AND user_id = ?
         ORDER BY created_at ASC`
      )
      .all(sessionId, req.user!.id) as unknown as MessageRow[];

    res.json({
      session: mapSession(session),
      messages: rows.map(mapMessage),
    });
  });

  router.delete("/sessions/:id", (req: AuthenticatedRequest, res) => {
    const sessionId = String(req.params.id);
    const result = db
      .prepare(`DELETE FROM chat_sessions WHERE id = ? AND user_id = ?`)
      .run(sessionId, req.user!.id);
    if (result.changes === 0) {
      res.status(404).json({ error: "Chat session not found." });
      return;
    }
    res.json({ ok: true });
  });

  router.post("/ask", async (req: AuthenticatedRequest, res) => {
    const parsed = ChatQuerySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || "Invalid chat query",
      });
      return;
    }

    const userId = req.user!.id;
    const { question, scopedLogicalDocId } = parsed.data;

    if (scopedLogicalDocId) {
      const owns = db
        .prepare(
          `SELECT id FROM logical_documents WHERE id = ? AND user_id = ?`
        )
        .get(scopedLogicalDocId, userId);
      if (!owns) {
        res.status(404).json({ error: "Scoped document not found." });
        return;
      }
    }

    const now = new Date().toISOString();
    let session: SessionRow | undefined;

    if (parsed.data.sessionId) {
      session = db
        .prepare(
          `SELECT id, title, scoped_logical_doc_id, created_at, updated_at
           FROM chat_sessions WHERE id = ? AND user_id = ?`
        )
        .get(parsed.data.sessionId, userId) as SessionRow | undefined;
      if (!session) {
        res.status(404).json({ error: "Chat session not found." });
        return;
      }
    } else {
      const sessionId = crypto.randomUUID();
      const title =
        question.length > 52 ? `${question.slice(0, 49).trim()}...` : question;
      db.prepare(
        `INSERT INTO chat_sessions (id, user_id, title, scoped_logical_doc_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      ).run(sessionId, userId, title, scopedLogicalDocId ?? null, now, now);
      session = {
        id: sessionId,
        title,
        scoped_logical_doc_id: scopedLogicalDocId ?? null,
        created_at: now,
        updated_at: now,
      };
    }

    // Fetch brief recent history before inserting current turn
    const historyRows = db
      .prepare(
        `SELECT role, content FROM chat_messages
         WHERE session_id = ? AND user_id = ?
         ORDER BY created_at DESC LIMIT 6`
      )
      .all(session.id, userId) as Array<{
      role: "user" | "assistant";
      content: string;
    }>;
    const history = [...historyRows].reverse();

    const userMsgId = crypto.randomUUID();
    const userMsgTime = new Date().toISOString();
    db.prepare(
      `INSERT INTO chat_messages
       (id, session_id, user_id, role, content, citations_json, grounded, confidence, provider_used, created_at)
       VALUES (?, ?, ?, 'user', ?, '[]', 1, 'high', 'user', ?)`
    ).run(userMsgId, session.id, userId, question, userMsgTime);

    const effectiveScope =
      scopedLogicalDocId !== undefined
        ? scopedLogicalDocId
        : session.scoped_logical_doc_id;

    const retrieval = await retrieveRelevantChunks(db, {
      userId,
      question,
      scopedLogicalDocId: effectiveScope,
      topK: 6,
    });

    const answer = await generateGroundedAnswer({
      question,
      chunks: retrieval.chunks,
      confidence: retrieval.confidence,
      isOverviewQuery: retrieval.isOverviewQuery,
      activeDocumentCount: retrieval.activeDocumentCount,
      history,
    });

    const assistantMsgId = crypto.randomUUID();
    const assistantMsgTime = new Date().toISOString();
    db.prepare(
      `INSERT INTO chat_messages
       (id, session_id, user_id, role, content, citations_json, grounded, confidence, provider_used, created_at)
       VALUES (?, ?, ?, 'assistant', ?, ?, ?, ?, ?, ?)`
    ).run(
      assistantMsgId,
      session.id,
      userId,
      answer.content,
      JSON.stringify(answer.citations),
      answer.grounded ? 1 : 0,
      answer.confidence,
      answer.providerUsed,
      assistantMsgTime
    );

    // Update session title if it was generic "New conversation"
    const nextTitle =
      session.title === "New conversation"
        ? question.length > 52
          ? `${question.slice(0, 49).trim()}...`
          : question
        : session.title;

    db.prepare(
      `UPDATE chat_sessions
       SET title = ?, scoped_logical_doc_id = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`
    ).run(nextTitle, effectiveScope ?? null, assistantMsgTime, session.id, userId);

    const updatedSession: ChatSessionDTO = {
      id: session.id,
      title: nextTitle,
      scopedLogicalDocId: effectiveScope ?? null,
      createdAt: session.created_at,
      updatedAt: assistantMsgTime,
    };

    const userMessage: ChatMessageDTO = {
      id: userMsgId,
      sessionId: session.id,
      role: "user",
      content: question,
      citations: [],
      grounded: true,
      confidence: "high",
      providerUsed: "user",
      createdAt: userMsgTime,
    };

    const assistantMessage: ChatMessageDTO = {
      id: assistantMsgId,
      sessionId: session.id,
      role: "assistant",
      content: answer.content,
      citations: answer.citations,
      grounded: answer.grounded,
      confidence: answer.confidence,
      providerUsed: answer.providerUsed,
      createdAt: assistantMsgTime,
    };

    res.json({
      session: updatedSession,
      userMessage,
      assistantMessage,
    });
  });

  return router;
}
