import type { ParsedBlock, ParsedDocument } from "./types.js";

function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      result.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

export function parseCsvBuffer(buffer: Buffer): ParsedDocument {
  const raw = buffer.toString("utf8").replace(/\r\n/g, "\n").trim();
  const lines = raw.split("\n").filter((l) => l.trim().length > 0);
  if (lines.length === 0) {
    return {
      pageCount: 1,
      blocks: [],
      headings: [],
      tableCount: 0,
      wordCount: 0,
    };
  }

  const rows = lines.map(parseCsvLine);
  const colCount = Math.max(...rows.map((r) => r.length));
  const normalized = rows.map((r) => {
    const padded = [...r];
    while (padded.length < colCount) padded.push("");
    return padded.map((c) => c.replace(/\|/g, "\\|").replace(/\s+/g, " ").trim());
  });

  const header = normalized[0];
  const sep = header.map(() => "---");
  const body = normalized.slice(1);
  const md = [
    `| ${header.join(" | ")} |`,
    `| ${sep.join(" | ")} |`,
    ...body.map((r) => `| ${r.join(" | ")} |`),
  ].join("\n");

  const blocks: ParsedBlock[] = [
    {
      type: "table",
      pageNumber: 1,
      sectionPath: "CSV Table",
      content: md,
    },
  ];

  const wordCount = md.split(/\s+/).filter(Boolean).length;
  return {
    pageCount: 1,
    blocks,
    headings: ["CSV Table"],
    tableCount: 1,
    wordCount,
  };
}
