import path from "node:path";
import { parseCsvBuffer } from "./csvParser.js";
import { parseDocxBuffer } from "./docxParser.js";
import { parsePdfBuffer } from "./pdfParser.js";
import { parseTextOrMarkdownBuffer } from "./textParser.js";
import type { ParsedDocument } from "./types.js";

export type { ParsedBlock, ParsedDocument } from "./types.js";

const SUPPORTED_EXTENSIONS = new Set([".pdf", ".docx", ".csv", ".md", ".markdown", ".txt"]);

export function isSupportedFile(filename: string, _mimeType?: string): boolean {
  const ext = path.extname(filename).toLowerCase();
  return SUPPORTED_EXTENSIONS.has(ext);
}

export async function parseDocumentBuffer(
  buffer: Buffer,
  filename: string
): Promise<ParsedDocument> {
  const ext = path.extname(filename).toLowerCase();
  switch (ext) {
    case ".pdf":
      return parsePdfBuffer(buffer);
    case ".docx":
      return parseDocxBuffer(buffer);
    case ".csv":
      return parseCsvBuffer(buffer);
    case ".md":
    case ".markdown":
    case ".txt":
      return parseTextOrMarkdownBuffer(buffer);
    default:
      throw new Error(`Unsupported file format: ${ext || "unknown"}`);
  }
}
