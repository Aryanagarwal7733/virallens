import assert from "node:assert/strict";
import { test } from "node:test";
import { createTestContext, registerAndGetAgent } from "./helpers.js";

test("grounding gate abstains on unsupported questions and generates document brief", async () => {
  const ctx = createTestContext();
  try {
    const { agent } = await registerAndGetAgent(ctx.app, {
      email: "ground@example.com",
      name: "Grounding Tester",
      password: "Password123!",
    });

    const uploadRes = await agent
      .post("/api/documents/upload")
      .attach(
        "file",
        Buffer.from(
          "# Vendor SLA\n\nAll support tickets receive an initial response within 4 business hours. Refunds apply if monthly uptime drops below 99.5%."
        ),
        { filename: "vendor-sla.md", contentType: "text/markdown" }
      );
    assert.equal(uploadRes.status, 201);

    const brief = uploadRes.body.document.activeVersion.brief;
    assert.ok(brief.summary.length > 10);
    assert.ok(brief.suggestedQuestions.length >= 1);
    assert.ok(brief.outline.includes("Vendor SLA"));

    // Unanswerable question must abstain
    const offTopic = await agent.post("/api/chat/ask").send({
      question: "What is the Martian atmospheric carbon dioxide concentration?",
    });
    assert.equal(offTopic.status, 200);
    assert.equal(offTopic.body.assistantMessage.grounded, false);
    assert.equal(
      offTopic.body.assistantMessage.confidence,
      "insufficient_evidence"
    );
    assert.equal(offTopic.body.assistantMessage.citations.length, 0);
  } finally {
    ctx.cleanup();
  }
});
