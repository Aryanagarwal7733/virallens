import type { DocumentBrief } from "@virallens/shared";
import type { DocumentChunkInput } from "./chunker.js";
import type { ParsedDocument } from "./parser/types.js";

function inferDocumentType(text: string, tableCount: number): string {
  const sample = text.slice(0, 6000).toLowerCase();
  if (
    /\b(agreement|hereinafter|indemnify|termination|confidentiality|governing law|liability|party|parties)\b/.test(
      sample
    )
  ) {
    return "Contract / Legal Agreement";
  }
  if (
    /\b(policy|employees|pto|benefits|compliance|code of conduct|reimbursement|guideline)\b/.test(
      sample
    )
  ) {
    return "Policy / Handbook";
  }
  if (
    /\b(revenue|ebitda|quarter|fiscal|pricing|invoice|budget|forecast|margin)\b/.test(
      sample
    )
  ) {
    return "Financial / Pricing Document";
  }
  if (
    /\b(manual|setup|installation|troubleshooting|step 1|procedure|architecture|api)\b/.test(
      sample
    )
  ) {
    return "Manual / Technical Guide";
  }
  if (tableCount >= 2) {
    return "Table-Heavy Report";
  }
  return "General Document";
}

function extractKeyTopics(text: string, headings: string[]): string[] {
  const stop = new Set([
    "about", "above", "after", "again", "against", "between", "could", "every",
    "first", "found", "having", "other", "shall", "should", "since", "still",
    "such", "their", "there", "these", "those", "through", "under", "until",
    "where", "which", "while", "within", "without", "would", "section", "page",
    "document", "table", "total", "using", "based", "including",
  ]);
  const counts = new Map<string, number>();
  const words = text.toLowerCase().match(/\b[a-z][a-z-]{3,20}\b/g) || [];
  for (const w of words) {
    if (stop.has(w)) continue;
    counts.set(w, (counts.get(w) ?? 0) + 1);
  }
  const topWords = Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([w]) => w);

  const combined = [...headings.slice(0, 4), ...topWords];
  return Array.from(new Set(combined)).slice(0, 7);
}

function extractEntitiesOrDates(text: string): string[] {
  const found = new Set<string>();
  const dateMatches =
    text.match(
      /\b(?:\d{4}-\d{2}-\d{2}|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{1,2},?\s+\d{4})\b/gi
    ) || [];
  for (const d of dateMatches.slice(0, 4)) found.add(d.trim());

  const moneyMatches =
    text.match(/\$[\d,]+(?:\.\d{1,2})?(?:\s*(?:M|K|B|million|billion))?/gi) ||
    [];
  for (const m of moneyMatches.slice(0, 4)) found.add(m.trim());

  const pctMatches = text.match(/\b\d+(?:\.\d+)?%/g) || [];
  for (const p of pctMatches.slice(0, 3)) found.add(p.trim());

  return Array.from(found).slice(0, 8);
}

function buildSuggestedQuestions(
  title: string,
  parsed: ParsedDocument,
  docType: string
): string[] {
  const questions: string[] = [];

  if (parsed.headings.length > 0) {
    questions.push(
      `What does "${title}" say about ${parsed.headings[0]}?`
    );
  }
  if (parsed.tableCount > 0) {
    const firstTable = parsed.blocks.find((b) => b.type === "table");
    if (firstTable) {
      const headerRow = firstTable.content.split("\n")[0] || "";
      const cols = headerRow
        .split("|")
        .map((c) => c.trim())
        .filter(Boolean)
        .slice(0, 3);
      if (cols.length >= 2) {
        questions.push(
          `Compare the values across ${cols.join(", ")} in "${title}".`
        );
      }
    }
  }
  if (docType.includes("Contract")) {
    questions.push(`What are the key obligations, limits, or termination terms in "${title}"?`);
  } else if (docType.includes("Policy")) {
    questions.push(`What rules, eligibility requirements, or deadlines are stated in "${title}"?`);
  } else {
    questions.push(`Summarize the main takeaways from "${title}".`);
  }

  if (parsed.headings.length > 1) {
    questions.push(
      `What details are covered under "${parsed.headings[1]}"?`
    );
  }

  return Array.from(new Set(questions)).slice(0, 4);
}

export function generateDocumentBrief(
  title: string,
  parsed: ParsedDocument,
  chunks: DocumentChunkInput[]
): DocumentBrief {
  const fullText = parsed.blocks.map((b) => b.content).join("\n\n");
  const documentType = inferDocumentType(fullText, parsed.tableCount);

  const firstProse = parsed.blocks.find(
    (b) => b.type === "prose" && b.content.length > 30
  );
  let summary = "";
  if (firstProse) {
    const sentences = firstProse.content
      .replace(/\n+/g, " ")
      .split(/(?<=[.!?])\s+/)
      .slice(0, 2)
      .join(" ");
    summary =
      sentences.length > 280 ? `${sentences.slice(0, 277).trim()}...` : sentences;
  } else if (parsed.tableCount > 0) {
    summary = `Structured ${documentType.toLowerCase()} containing ${parsed.tableCount} extracted table${
      parsed.tableCount === 1 ? "" : "s"
    } across ${parsed.pageCount} page${parsed.pageCount === 1 ? "" : "s"}.`;
  } else {
    summary = `${documentType} spanning ${parsed.pageCount} page${
      parsed.pageCount === 1 ? "" : "s"
    } (${parsed.wordCount} words).`;
  }

  return {
    summary,
    documentType,
    keyTopics: extractKeyTopics(fullText, parsed.headings),
    entitiesOrDates: extractEntitiesOrDates(fullText),
    outline: parsed.headings.slice(0, 12),
    suggestedQuestions: buildSuggestedQuestions(title, parsed, documentType),
    stats: {
      pages: parsed.pageCount,
      tables: parsed.tableCount,
      chunks: chunks.length,
      words: parsed.wordCount,
    },
  };
}
