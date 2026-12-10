export interface ParsedBlock {
  type: "heading" | "prose" | "table";
  pageNumber: number | null;
  sectionPath: string | null;
  content: string;
}

export interface ParsedDocument {
  pageCount: number;
  blocks: ParsedBlock[];
  headings: string[];
  tableCount: number;
  wordCount: number;
}
