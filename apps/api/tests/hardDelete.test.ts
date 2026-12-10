import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { createTestContext, registerAndGetAgent } from "./helpers.js";

test("hard deletion removes all DB rows, FTS index entries, files on disk, and redacts citations", async () => {
  const ctx = createTestContext();
  try {
    const { agent, user } = await registerAndGetAgent(ctx.app, {
      email: "del@example.com",
      name: "Delete Tester",
      password: "Password123!",
    });

    const uploadRes = await agent
      .post("/api/documents/upload")
      .attach(
        "file",
        Buffer.from(
          "Top secret acquisition target is Project Nebula valued at $42M."
        ),
        { filename: "nebula-memo.txt", contentType: "text/plain" }
      );
    assert.equal(uploadRes.status, 201);
    const docId = uploadRes.body.document.id as string;
    const versionId = uploadRes.body.document.activeVersion.id as string;

    const userUploadFolder = path.join(ctx.uploadsDir, user.id, versionId);
    assert.equal(fs.existsSync(userUploadFolder), true);

    // Create a chat message citing the document
    const askRes = await agent.post("/api/chat/ask").send({
      question: "What is the valuation of Project Nebula?",
    });
    assert.equal(askRes.status, 200);
    assert.equal(askRes.body.assistantMessage.grounded, true);
    const sessionId = askRes.body.session.id as string;

    // Delete the document
    const delRes = await agent.delete(`/api/documents/${docId}`);
    assert.equal(delRes.status, 200);
    assert.equal(delRes.body.receipt.deletedVersions, 1);
    assert.ok(delRes.body.receipt.deletedChunks >= 1);
    assert.equal(delRes.body.receipt.deletedFiles, 1);

    // Assert zero rows in every table
    const docCnt = ctx.db
      .prepare(`SELECT COUNT(*) AS cnt FROM logical_documents WHERE id = ?`)
      .get(docId) as { cnt: number };
    const verCnt = ctx.db
      .prepare(`SELECT COUNT(*) AS cnt FROM document_versions WHERE logical_doc_id = ?`)
      .get(docId) as { cnt: number };
    const chunkCnt = ctx.db
      .prepare(`SELECT COUNT(*) AS cnt FROM document_chunks WHERE logical_doc_id = ?`)
      .get(docId) as { cnt: number };
    const ftsCnt = ctx.db
      .prepare(`SELECT COUNT(*) AS cnt FROM chunks_fts WHERE logical_doc_id = ?`)
      .get(docId) as { cnt: number };

    assert.equal(docCnt.cnt, 0);
    assert.equal(verCnt.cnt, 0);
    assert.equal(chunkCnt.cnt, 0);
    assert.equal(ftsCnt.cnt, 0);

    // Assert file directory on disk is gone
    assert.equal(fs.existsSync(userUploadFolder), false);

    // Assert stored chat citation text was redacted
    const msgRes = await agent.get(`/api/chat/sessions/${sessionId}/messages`);
    assert.equal(msgRes.status, 200);
    const citedMsg = msgRes.body.messages.find(
      (m: { role: string }) => m.role === "assistant"
    );
    assert.equal(citedMsg.citations[0].redacted, true);
    assert.equal(
      citedMsg.citations[0].fullContent.includes("$42M"),
      false
    );

    // Assert follow-up query cannot retrieve deleted content
    const askAfter = await agent.post("/api/chat/ask").send({
      question: "What is Project Nebula valued at?",
    });
    assert.equal(askAfter.status, 200);
    assert.equal(askAfter.body.assistantMessage.grounded, false);
    assert.equal(askAfter.body.assistantMessage.citations.length, 0);
  } finally {
    ctx.cleanup();
  }
});
