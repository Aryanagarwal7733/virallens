import assert from "node:assert/strict";
import { test } from "node:test";
import PDFDocument from "pdfkit";
import { createTestContext, registerAndGetAgent } from "./helpers.js";

function buildTablePdfBuffer(): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 50 });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    doc.fontSize(18).text("Acme Cloud Enterprise Guide", 50, 50);
    doc.fontSize(11).text(
      "This manual outlines service tiers, uptime commitments, and regional support policies.",
      50,
      85
    );

    doc.fontSize(14).text("2. Pricing and SLA Tiers", 50, 130);

    const startY = 165;
    const rowH = 24;
    const cols = [50, 160, 270, 380];
    const rows = [
      ["Plan", "Monthly", "Seats", "SLA"],
      ["Starter", "$19", "5", "99.0%"],
      ["Growth", "$79", "25", "99.9%"],
      ["Enterprise", "$299", "Unlimited", "99.99%"],
    ];

    doc.fontSize(10);
    rows.forEach((row, rIdx) => {
      const y = startY + rIdx * rowH;
      row.forEach((cell, cIdx) => {
        doc.text(cell, cols[cIdx], y, { width: 95, lineBreak: false });
      });
    });

    doc.addPage();
    doc.fontSize(14).text("3. Incident Response", 50, 50);
    doc.fontSize(11).text(
      "Critical severity-1 outages are acknowledged within 15 minutes for Enterprise customers.",
      50,
      85
    );

    doc.end();
  });
}

test("layout-aware PDF parser reconstructs multi-column tables and cites page numbers", async () => {
  const ctx = createTestContext();
  try {
    const { agent } = await registerAndGetAgent(ctx.app, {
      email: "pdf@example.com",
      name: "PDF Tester",
      password: "Password123!",
    });

    const pdfBuffer = await buildTablePdfBuffer();
    const uploadRes = await agent
      .post("/api/documents/upload")
      .attach("file", pdfBuffer, {
        filename: "acme-guide.pdf",
        contentType: "application/pdf",
      });

    assert.equal(uploadRes.status, 201);
    const docId = uploadRes.body.document.id as string;
    assert.equal(uploadRes.body.document.activeVersion.pageCount, 2);
    assert.ok(uploadRes.body.document.activeVersion.brief.stats.tables >= 1);

    const chunksRes = await agent.get(`/api/documents/${docId}/chunks`);
    assert.equal(chunksRes.status, 200);
    const tableChunk = chunksRes.body.chunks.find(
      (c: { chunkType: string }) => c.chunkType === "table"
    );
    assert.ok(tableChunk, "Expected at least one extracted table chunk");
    assert.ok(tableChunk.content.includes("| Plan | Monthly | Seats | SLA |"));
    assert.ok(tableChunk.content.includes("| Growth | $79 | 25 | 99.9% |"));
    assert.equal(tableChunk.pageNumber, 1);

    // Ask question spanning table columns
    const askRes = await agent.post("/api/chat/ask").send({
      question: "What is the Monthly price and SLA for the Growth plan?",
    });
    assert.equal(askRes.status, 200);
    assert.equal(askRes.body.assistantMessage.grounded, true);
    assert.ok(askRes.body.assistantMessage.content.includes("$79"));
    assert.ok(askRes.body.assistantMessage.content.includes("99.9%"));
    assert.equal(askRes.body.assistantMessage.citations[0].chunkType, "table");
    assert.equal(askRes.body.assistantMessage.citations[0].pageNumber, 1);
  } finally {
    ctx.cleanup();
  }
});
