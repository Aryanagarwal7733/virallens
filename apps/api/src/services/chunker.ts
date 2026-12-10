import type { ChunkType } from "@virallens/shared";
import type { ParsedDocument } from "./parser/types.js";

export interface DocumentChunkInput {
  chunkIndex: number;
  chunkType: ChunkType;
  pageNumber: number | null;
  sectionPath: string | null;
  content: string;
  searchText: string;
  tokenCount: number;
}

const MAX_PROSE_CHARS = 1800;
const PROSE_OVERLAP_CHARS = 260;
const MAX_TABLE_CHARS = 2800;

export function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

function splitSentences(text: string): string[] {
  const raw = text
    .replace(/\n{2,}/g, "\n\n")
    .split(/(?<=[.!?])\s+|\n\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
  return raw.length > 0 ? raw : [text.trim()];
}

function chunkProse(text: string): string[] {
  const cleaned = text.trim();
  if (!cleaned) return [];
  if (cleaned.length <= MAX_PROSE_CHARS) return [cleaned];

  const units = splitSentences(cleaned);
  const chunks: string[] = [];
  let current = "";

  for (const unit of units) {
    if (unit.length > MAX_PROSE_CHARS) {
      if (current) {
        chunks.push(current.trim());
        current = "";
      }
      // Hard wrap overly long single unit on word boundaries
      let start = 0;
      while (start < unit.length) {
        let end = Math.min(unit.length, start + MAX_PROSE_CHARS);
        if (end < unit.length) {
          const lastSpace = unit.lastIndexOf(" ", end);
          if (lastSpace > start + MAX_PROSE_CHARS * 0.5) {
            end = lastSpace;
          }
        }
        chunks.push(unit.slice(start, end).trim());
        if (end >= unit.length) break;
        start = Math.max(start + 1, end - PROSE_OVERLAP_CHARS);
      }
      continue;
    }

    const candidate = current ? `${current} ${unit}` : unit;
    if (candidate.length <= MAX_PROSE_CHARS) {
      current = candidate;
    } else {
      if (current) chunks.push(current.trim());
      // Carry sentence tail overlap
      const tail =
        current.length > PROSE_OVERLAP_CHARS
          ? current.slice(-PROSE_OVERLAP_CHARS)
          : current;
      const tailClean = tail.replace(/^\S*\s+/, "").trim();
      current = tailClean ? `${tailClean} ${unit}` : unit;
    }
  }

  if (current.trim()) {
    chunks.push(current.trim());
  }
  return chunks;
}

function chunkMarkdownTable(tableMd: string): string[] {
  const trimmed = tableMd.trim();
  if (trimmed.length <= MAX_TABLE_CHARS) return [trimmed];

  const lines = trimmed.split("\n").filter((l) => l.trim().length > 0);
  if (lines.length <= 3) return [trimmed];

  const headerLine = lines[0];
  const sepLine = lines[1];
  const headerBlock = `${headerLine}\n${sepLine}`;
  const dataRows = lines.slice(2);

  const chunks: string[] = [];
  let currentRows: string[] = [];
  let currentLen = headerBlock.length;

  for (const row of dataRows) {
    if (
      currentRows.length > 0 &&
      currentLen + row.length + 1 > MAX_TABLE_CHARS
    ) {
      chunks.push(`${headerBlock}\n${currentRows.join("\n")}`);
      currentRows = [row];
      currentLen = headerBlock.length + row.length + 1;
    } else {
      currentRows.push(row);
      currentLen += row.length + 1;
    }
  }

  if (currentRows.length > 0) {
    chunks.push(`${headerBlock}\n${currentRows.join("\n")}`);
  }
  return chunks;
}

function formatSearchText(
  documentTitle: string,
  sectionPath: string | null,
  pageNumber: number | null,
  content: string
): string {
  const metaParts = [`Document: ${documentTitle}`];
  if (sectionPath) metaParts.push(`Section: ${sectionPath}`);
  if (pageNumber) metaParts.push(`Page ${pageNumber}`);
  return `[${metaParts.join(" | ")}]\n${content}`;
}

export function chunkParsedDocument(
  parsed: ParsedDocument,
  documentTitle: string
): DocumentChunkInput[] {
  const result: DocumentChunkInput[] = [];
  let idx = 0;

  for (const block of parsed.blocks) {
    if (block.type === "heading") {
      // Headings are preserved via sectionPath on adjacent blocks,
      // unless standalone heading has no following block; skip redundant tiny heading chunks.
      continue;
    }

    if (block.type === "table") {
      const tableChunks = chunkMarkdownTable(block.content);
      for (const content of tableChunks) {
        const searchText = formatSearchText(
          documentTitle,
          block.sectionPath,
          block.pageNumber,
          content
        );
        result.push({
          chunkIndex: idx++,
          chunkType: "table",
          pageNumber: block.pageNumber,
          sectionPath: block.sectionPath,
          content,
          searchText,
          tokenCount: estimateTokens(content),
        });
      }
      continue;
    }

    const proseChunks = chunkProse(block.content);
    for (const content of proseChunks) {
      const searchText = formatSearchText(
        documentTitle,
        block.sectionPath,
        block.pageNumber,
        content
      );
      result.push({
        chunkIndex: idx++,
        chunkType: "prose",
        pageNumber: block.pageNumber,
        sectionPath: block.sectionPath,
        content,
        searchText,
        tokenCount: estimateTokens(content),
      });
    }
  }

  // Fallback if document only had headings
  if (result.length === 0 && parsed.blocks.length > 0) {
    const combined = parsed.blocks.map((b) => b.content).join("\n");
    result.push({
      chunkIndex: 0,
      chunkType: "prose",
      pageNumber: 1,
      sectionPath: null,
      content: combined,
      searchText: formatSearchText(documentTitle, null, 1, combined),
      tokenCount: estimateTokens(combined),
    });
  }

  return result;
}
