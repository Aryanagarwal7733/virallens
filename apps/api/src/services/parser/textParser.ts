import type { ParsedBlock, ParsedDocument } from "./types.js";

function isMarkdownTableBlock(lines: string[]): boolean {
  if (lines.length < 2) return false;
  return (
    lines[0].trim().startsWith("|") &&
    /^\|?[\s:-]+\|/.test(lines[1].trim())
  );
}

export function parseTextOrMarkdownBuffer(buffer: Buffer): ParsedDocument {
  const text = buffer.toString("utf8").replace(/\r\n/g, "\n");
  const lines = text.split("\n");

  const blocks: ParsedBlock[] = [];
  const headings: string[] = [];
  let currentSection: string | null = null;
  let tableCount = 0;
  let proseBuffer: string[] = [];

  const flushProse = () => {
    if (proseBuffer.length === 0) return;
    const joined = proseBuffer.join("\n").trim();
    if (joined) {
      blocks.push({
        type: "prose",
        pageNumber: 1,
        sectionPath: currentSection,
        content: joined,
      });
    }
    proseBuffer = [];
  };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    // Markdown heading
    const mdHeadingMatch = trimmed.match(/^(#{1,6})\s+(.+)$/);
    if (mdHeadingMatch) {
      flushProse();
      currentSection = mdHeadingMatch[2].trim();
      headings.push(currentSection);
      blocks.push({
        type: "heading",
        pageNumber: 1,
        sectionPath: currentSection,
        content: currentSection,
      });
      i++;
      continue;
    }

    // Markdown table
    if (trimmed.startsWith("|") && i + 1 < lines.length && isMarkdownTableBlock(lines.slice(i, i + 2))) {
      flushProse();
      let j = i + 2;
      while (j < lines.length && lines[j].trim().startsWith("|")) {
        j++;
      }
      const tableContent = lines.slice(i, j).map((l) => l.trim()).join("\n");
      tableCount++;
      blocks.push({
        type: "table",
        pageNumber: 1,
        sectionPath: currentSection,
        content: tableContent,
      });
      i = j;
      continue;
    }

    proseBuffer.push(line);
    i++;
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
