import assert from "node:assert/strict";
import { test } from "node:test";
import { createTestContext, registerAndGetAgent } from "./helpers.js";

test("multi-tenant privacy: user B cannot see, query, or delete user A's documents", async () => {
  const ctx = createTestContext();
  try {
    const alice = await registerAndGetAgent(ctx.app, {
      email: "alice@example.com",
      name: "Alice",
      password: "Password123!",
    });
    const bob = await registerAndGetAgent(ctx.app, {
      email: "bob@example.com",
      name: "Bob",
      password: "Password123!",
    });

    const uploadRes = await alice.agent
      .post("/api/documents/upload")
      .attach("file", Buffer.from("Confidential launch code is OMEGA_FALCON_991 for Project Aurora."), {
        filename: "secret-aurora.txt",
        contentType: "text/plain",
      });
    assert.equal(uploadRes.status, 201);
    const aliceDocId = uploadRes.body.document.id as string;

    // Bob lists documents -> sees 0
    const bobList = await bob.agent.get("/api/documents");
    assert.equal(bobList.status, 200);
    assert.equal(bobList.body.documents.length, 0);

    // Bob tries direct GET / DELETE / chunks on Alice's doc -> 404
    const bobGet = await bob.agent.get(`/api/documents/${aliceDocId}`);
    assert.equal(bobGet.status, 404);

    const bobChunks = await bob.agent.get(`/api/documents/${aliceDocId}/chunks`);
    assert.equal(bobChunks.status, 404);

    const bobDelete = await bob.agent.delete(`/api/documents/${aliceDocId}`);
    assert.equal(bobDelete.status, 404);

    // Bob uploads his own unrelated doc so activeDocumentCount > 0
    await bob.agent
      .post("/api/documents/upload")
      .attach("file", Buffer.from("Bob's grocery list includes apples and bread."), {
        filename: "groceries.txt",
        contentType: "text/plain",
      });

    // Bob asks about Alice's secret code -> must NOT retrieve it
    const bobAsk = await bob.agent.post("/api/chat/ask").send({
      question: "What is the launch code for Project Aurora or OMEGA_FALCON_991?",
    });
    assert.equal(bobAsk.status, 200);
    assert.equal(bobAsk.body.assistantMessage.grounded, false);
    assert.equal(bobAsk.body.assistantMessage.citations.length, 0);
    assert.equal(
      bobAsk.body.assistantMessage.content.includes("OMEGA_FALCON_991"),
      false
    );

    // Alice asks the same question -> gets grounded answer with citation
    const aliceAsk = await alice.agent.post("/api/chat/ask").send({
      question: "What is the launch code for Project Aurora?",
    });
    assert.equal(aliceAsk.status, 200);
    assert.equal(aliceAsk.body.assistantMessage.grounded, true);
    assert.ok(aliceAsk.body.assistantMessage.content.includes("OMEGA_FALCON_991"));
    assert.equal(aliceAsk.body.assistantMessage.citations.length, 1);
  } finally {
    ctx.cleanup();
  }
});
