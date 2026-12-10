import assert from "node:assert/strict";
import { test } from "node:test";
import { createTestContext, registerAndGetAgent } from "./helpers.js";

test("document versioning: uploading v2 supersedes v1 and excludes v1 from retrieval", async () => {
  const ctx = createTestContext();
  try {
    const { agent, user } = await registerAndGetAgent(ctx.app, {
      email: "ver@example.com",
      name: "Version Tester",
      password: "Password123!",
    });

    // Upload v1
    const v1Res = await agent
      .post("/api/documents/upload")
      .attach(
        "file",
        Buffer.from(
          "# Remote Work Policy\n\nThe annual home office equipment stipend is $400 per employee."
        ),
        { filename: "remote-policy.md", contentType: "text/markdown" }
      );
    assert.equal(v1Res.status, 201);
    const logicalDocId = v1Res.body.document.id as string;
    const v1Id = v1Res.body.document.activeVersion.id as string;
    assert.equal(v1Res.body.document.activeVersion.versionNumber, 1);

    // Query v1
    const q1 = await agent.post("/api/chat/ask").send({
      question: "What is the annual home office equipment stipend?",
    });
    assert.equal(q1.status, 200);
    assert.ok(q1.body.assistantMessage.content.includes("$400"));
    assert.equal(q1.body.assistantMessage.citations[0].versionNumber, 1);

    // Upload v2 (auto-matched by normalized filename)
    const v2Res = await agent
      .post("/api/documents/upload")
      .attach(
        "file",
        Buffer.from(
          "# Remote Work Policy\n\nThe annual home office equipment stipend is $1,250 per employee."
        ),
        { filename: "remote-policy.md", contentType: "text/markdown" }
      );
    assert.equal(v2Res.status, 201);
    assert.equal(v2Res.body.document.id, logicalDocId);
    assert.equal(v2Res.body.document.activeVersion.versionNumber, 2);
    assert.equal(v2Res.body.document.versions.length, 2);

    const oldV1 = v2Res.body.document.versions.find(
      (v: { id: string }) => v.id === v1Id
    );
    assert.equal(oldV1.isActive, false);
    assert.ok(oldV1.supersededAt);

    // Verify FTS5 has 0 entries for superseded v1
    const ftsOldCount = ctx.db
      .prepare(`SELECT COUNT(*) AS cnt FROM chunks_fts WHERE version_id = ? AND user_id = ?`)
      .get(v1Id, user.id) as { cnt: number };
    assert.equal(ftsOldCount.cnt, 0);

    // Query after v2 -> MUST return $1,250 and NEVER $400
    const q2 = await agent.post("/api/chat/ask").send({
      question: "What is the annual home office equipment stipend?",
    });
    assert.equal(q2.status, 200);
    assert.equal(q2.body.assistantMessage.grounded, true);
    assert.ok(q2.body.assistantMessage.content.includes("$1,250"));
    assert.equal(q2.body.assistantMessage.content.includes("$400"), false);
    assert.equal(q2.body.assistantMessage.citations[0].versionNumber, 2);
  } finally {
    ctx.cleanup();
  }
});
