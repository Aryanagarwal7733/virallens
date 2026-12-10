import mammoth from "mammoth";
import type { ParsedBlock, ParsedDocument } from "./types.js";

function stripHtmlTags(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function htmlTableToMarkdown(tableHtml: string): string | null {
  const rowMatches = [...tableHtml.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)];
  if (rowMatches.length === 0) return null;

  const rows: string[][] = [];
  for (const rowMatch of rowMatches) {
    const cellMatches = [
      ...rowMatch[1].matchAll(/<(t[hd])[^>]*>([\s\S]*?)<\/\1>/gi),
    ];
    const cells = cellMatches.map((m) =>
      stripHtmlTags(m[2]).replace(/\|/g, "\\|")
    );
    if (cells.length > 0) rows.push(cells);
  }

  if (rows.length === 0) return null;
  const colCount = Math.max(...rows.map((r) => r.length));
  const padded = rows.map((r) => {
    const copy = [...r];
    while (copy.length < colCount) copy.push("");
    return copy;
  });

  const header = padded[0];
  const sep = header.map(() => "---");
  const body = padded.slice(1);
  return [
    `| ${header.join(" | ")} |`,
    `| ${sep.join(" | ")} |`,
    ...body.map((r) => `| ${r.join(" | ")} |`),
  ].join("\n");
}

export async function parseDocxBuffer(buffer: Buffer): Promise<ParsedDocument> {
  const { value: html } = await mammoth.convertToHtml({ buffer });
  const blocks: ParsedBlock[] = [];
  const headings: string[] = [];
  let currentSection: string | null = null;
  let tableCount = 0;

  // Tokenize top-level headings, tables, paragraphs, list items in order
  const tokenRegex =
    /<(h[1-6]|table|p|ul|ol)[^>]*>[\s\S]*?<\/\1>/gi;
  const matches = [...html.matchAll(tokenRegex)];

  let proseBuffer: string[] = [];
  const flushProse = () => {
    if (proseBuffer.length === 0) return;
    const text = proseBuffer.join("\n\n").trim();
    if (text) {
      blocks.push({
        type: "prose",
        pageNumber: null,
        sectionPath: currentSection,
        content: text,
      });
    }
    proseBuffer = [];
  };

  for (const match of matches) {
    const tag = match[1].toLowerCase();
    const raw = match[0];

    if (tag.startsWith("h")) {
      flushProse();
      const text = stripHtmlTags(raw);
      if (text) {
        currentSection = text;
        headings.push(text);
        blocks.push({
          type: "heading",
          pageNumber: null,
          sectionPath: currentSection,
          content: text,
        });
      }
    } else if (tag === "table") {
      flushProse();
      const md = htmlTableToMarkdown(raw);
      if (md) {
        tableCount++;
        blocks.push({
          type: "table",
          pageNumber: null,
          sectionPath: currentSection,
          content: md,
        });
      }
    } else if (tag === "ul" || tag === "ol") {
      const items = [...raw.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)]
        .map((m) => `- ${stripHtmlTags(m[1])}`)
        .filter((s) => s.length > 2);
      if (items.length > 0) {
        proseBuffer.push(items.join("\n"));
      }
    } else {
      const text = stripHtmlTags(raw);
      if (text) proseBuffer.push(text);
    }
  }
  flushProse();

  const wordCount = blocks.reduce(
    (sum, b) => sum + b.content.split(/\s+/).filter(Boolean).length,
    0
  );

  return {
    pageCount: 1,
    blocks,
    headings: Array.from(new Set(headings)),
    tableCount,
    wordCount,
  };
}
