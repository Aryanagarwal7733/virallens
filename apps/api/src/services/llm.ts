import type { Citation, GroundingConfidence } from "@virallens/shared";
import { config, getLlmProviderPref } from "../config.js";
import { extractQueryTerms, type RetrievedChunk } from "./retrieval.js";

export interface GeneratedAnswer {
  content: string;
  citations: Citation[];
  grounded: boolean;
  confidence: GroundingConfidence;
  providerUsed: string;
}

export function resolveLlmProvider():
  | "openai"
  | "gemini"
  | "anthropic"
  | "ollama"
  | "extractive" {
  const pref = getLlmProviderPref();
  if (pref === "extractive") return "extractive";
  if (pref === "openai" && config.openaiApiKey) return "openai";
  if (pref === "gemini" && config.geminiApiKey) return "gemini";
  if (pref === "anthropic" && config.anthropicApiKey) return "anthropic";
  if (pref === "ollama" && process.env.OLLAMA_MODEL) return "ollama";

  if (config.geminiApiKey) return "gemini";
  if (config.openaiApiKey) return "openai";
  if (config.anthropicApiKey) return "anthropic";
  if (process.env.OLLAMA_MODEL) return "ollama";
  return "extractive";
}

function buildContextBlock(chunks: RetrievedChunk[]): string {
  return chunks
    .map((c, idx) => {
      const n = idx + 1;
      const meta = [
        `[${n}] Document: "${c.documentTitle}" (v${c.versionNumber})`,
        c.pageNumber ? `Page ${c.pageNumber}` : null,
        c.sectionPath ? `Section: ${c.sectionPath}` : null,
        `Type: ${c.chunkType}`,
      ]
        .filter(Boolean)
        .join(" | ");
      return `${meta}\n${c.content}`;
    })
    .join("\n\n---\n\n");
}

function buildSystemPrompt(): string {
  return [
    "You are ViralLens Document Analyst, a strictly grounded assistant.",
    "RULES:",
    "1. Answer ONLY using facts explicitly stated in the provided Context Sources [1], [2], etc.",
    "2. Every factual claim, number, date, table value, or quote MUST include an inline citation like [1] or [2].",
    "3. If the provided sources do not contain enough information to answer the question reliably, say clearly: 'I could not find reliable evidence for that in your active documents.' and explain what is missing. NEVER guess or extrapolate.",
    "4. Preserve exact table values, units, and qualifiers. Do not merge rows across different conditions.",
    "5. Keep your answer concise, structured, and easy to verify against the cited sources.",
  ].join("\n");
}

function toCitation(chunk: RetrievedChunk, index: number): Citation {
  const excerpt =
    chunk.content.length > 360
      ? `${chunk.content.slice(0, 357).trim()}...`
      : chunk.content;
  return {
    index,
    chunkId: chunk.chunkId,
    logicalDocId: chunk.logicalDocId,
    versionId: chunk.versionId,
    documentTitle: chunk.documentTitle,
    versionNumber: chunk.versionNumber,
    pageNumber: chunk.pageNumber,
    sectionPath: chunk.sectionPath,
    chunkType: chunk.chunkType,
    excerpt,
    fullContent: chunk.content,
    score: Number(chunk.rrfScore.toFixed(4)),
  };
}

function extractCitedIndices(answerText: string, maxIdx: number): number[] {
  const matches = [...answerText.matchAll(/\[(\d+)\]/g)];
  const indices = new Set<number>();
  for (const m of matches) {
    const n = Number(m[1]);
    if (n >= 1 && n <= maxIdx) indices.add(n);
  }
  return Array.from(indices).sort((a, b) => a - b);
}

async function callGemini(
  systemPrompt: string,
  userPrompt: string
): Promise<string> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    config.geminiModel
  )}:generateContent?key=${encodeURIComponent(config.geminiApiKey!)}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: "user", parts: [{ text: userPrompt }] }],
      generationConfig: { temperature: 0.1 },
    }),
  });
  if (!res.ok) {
    throw new Error(`Gemini error (${res.status}): ${await res.text()}`);
  }
  const json = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const text = json.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error("Empty Gemini response");
  return text.trim();
}

async function callOpenAI(
  systemPrompt: string,
  userPrompt: string
): Promise<string> {
  const url = `${config.openaiBaseUrl.replace(/\/$/, "")}/chat/completions`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${config.openaiApiKey}`,
    },
    body: JSON.stringify({
      model: config.openaiModel,
      temperature: 0.1,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
    }),
  });
  if (!res.ok) {
    throw new Error(`OpenAI error (${res.status}): ${await res.text()}`);
  }
  const json = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const text = json.choices?.[0]?.message?.content;
  if (!text) throw new Error("Empty OpenAI response");
  return text.trim();
}

async function callAnthropic(
  systemPrompt: string,
  userPrompt: string
): Promise<string> {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": config.anthropicApiKey!,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: config.anthropicModel,
      max_tokens: 1024,
      temperature: 0.1,
      system: systemPrompt,
      messages: [{ role: "user", content: userPrompt }],
    }),
  });
  if (!res.ok) {
    throw new Error(`Anthropic error (${res.status}): ${await res.text()}`);
  }
  const json = (await res.json()) as {
    content?: Array<{ type: string; text?: string }>;
  };
  const text = json.content?.find((c) => c.type === "text")?.text;
  if (!text) throw new Error("Empty Anthropic response");
  return text.trim();
}

async function callOllama(
  systemPrompt: string,
  userPrompt: string
): Promise<string> {
  const res = await fetch(
    `${config.ollamaBaseUrl.replace(/\/$/, "")}/api/chat`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: config.ollamaModel,
        stream: false,
        options: { temperature: 0.1 },
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
      }),
    }
  );
  if (!res.ok) {
    throw new Error(`Ollama error (${res.status}): ${await res.text()}`);
  }
  const json = (await res.json()) as { message?: { content?: string } };
  const text = json.message?.content;
  if (!text) throw new Error("Empty Ollama response");
  return text.trim();
}

function scoreSentence(sentence: string, terms: string[]): number {
  const lower = sentence.toLowerCase();
  let score = 0;
  for (const t of terms) {
    if (lower.includes(t)) score += 1;
  }
  // Prefer informative sentences with concrete values or verbs
  if (/\d/.test(sentence)) score += 0.3;
  return score;
}

function generateExtractiveAnswer(
  question: string,
  chunks: RetrievedChunk[],
  isOverviewQuery: boolean
): { text: string; usedIndices: number[] } {
  if (isOverviewQuery) {
    const lines = chunks.map((c, idx) => {
      const n = idx + 1;
      const preview = c.content
        .replace(/\n+/g, " ")
        .slice(0, 220)
        .trim();
      const loc = [
        `v${c.versionNumber}`,
        c.pageNumber ? `p.${c.pageNumber}` : null,
        c.sectionPath || null,
      ]
        .filter(Boolean)
        .join(", ");
      return `- **${c.documentTitle}** (${loc}): ${preview}${
        c.content.length > 220 ? "..." : ""
      } [${n}]`;
    });
    return {
      text: `Here is what was found across your active documents:\n\n${lines.join(
        "\n"
      )}`,
      usedIndices: chunks.map((_, i) => i + 1),
    };
  }

  const terms = extractQueryTerms(question);
  const parts: string[] = [];
  const usedIndices = new Set<number>();

  // Extract best matching table rows or prose sentences from top chunks
  for (let i = 0; i < Math.min(chunks.length, 4); i++) {
    const chunk = chunks[i];
    const citeIdx = i + 1;

    if (chunk.chunkType === "table") {
      const lines = chunk.content.split("\n").filter((l) => l.trim().startsWith("|"));
      if (lines.length >= 3) {
        const header = lines[0];
        const sep = lines[1];
        const dataRows = lines.slice(2);
        const scoredRows = dataRows
          .map((row) => ({ row, score: scoreSentence(row, terms) }))
          .sort((a, b) => b.score - a.score);
        const topRows = scoredRows.filter((r) => r.score > 0).slice(0, 5);
        const chosenRows =
          topRows.length > 0 ? topRows.map((r) => r.row) : dataRows.slice(0, 4);

        parts.push(
          `From **${chunk.documentTitle}** (v${chunk.versionNumber}${
            chunk.pageNumber ? `, Page ${chunk.pageNumber}` : ""
          }) [${citeIdx}]:\n\n${header}\n${sep}\n${chosenRows.join("\n")}`
        );
        usedIndices.add(citeIdx);
        continue;
      }
    }

    const sentences = chunk.content
      .replace(/\n+/g, " ")
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 15);

    const ranked = sentences
      .map((s) => ({ s, score: scoreSentence(s, terms) }))
      .sort((a, b) => b.score - a.score);

    const best = ranked.filter((r) => r.score > 0).slice(0, 2);
    const chosen = best.length > 0 ? best : ranked.slice(0, 1);

    if (chosen.length > 0) {
      parts.push(`- ${chosen.map((c) => c.s).join(" ")} [${citeIdx}]`);
      usedIndices.add(citeIdx);
    } else {
      parts.push(`- ${chunk.content.slice(0, 260).trim()} [${citeIdx}]`);
      usedIndices.add(citeIdx);
    }
  }

  return {
    text: parts.join("\n\n"),
    usedIndices: Array.from(usedIndices).sort((a, b) => a - b),
  };
}

export async function generateGroundedAnswer(params: {
  question: string;
  chunks: RetrievedChunk[];
  confidence: GroundingConfidence;
  isOverviewQuery: boolean;
  activeDocumentCount: number;
  history?: Array<{ role: "user" | "assistant"; content: string }>;
}): Promise<GeneratedAnswer> {
  if (params.activeDocumentCount === 0) {
    return {
      content:
        "You do not have any ready active documents yet. Upload a PDF, DOCX, CSV, Markdown, or text file on the left to start asking questions.",
      citations: [],
      grounded: false,
      confidence: "insufficient_evidence",
      providerUsed: resolveLlmProvider(),
    };
  }

  if (
    params.chunks.length === 0 ||
    params.confidence === "insufficient_evidence"
  ) {
    return {
      content:
        "I could not find reliable evidence for that in your active documents. Because wrong answers are worse than no answer, I will not guess—please try rephrasing, check that the right document version is active, or upload a document covering this topic.",
      citations: [],
      grounded: false,
      confidence: "insufficient_evidence",
      providerUsed: resolveLlmProvider(),
    };
  }

  const provider = resolveLlmProvider();
  const contextBlock = buildContextBlock(params.chunks);
  const systemPrompt = buildSystemPrompt();
  const historyBlock =
    params.history && params.history.length > 0
      ? `Recent conversation:\n${params.history
          .slice(-4)
          .map((m) => `${m.role.toUpperCase()}: ${m.content}`)
          .join("\n")}\n\n`
      : "";
  const userPrompt = `${historyBlock}Question: ${params.question}\n\nContext Sources:\n${contextBlock}`;

  if (provider !== "extractive") {
    try {
      let answerText = "";
      if (provider === "gemini") {
        answerText = await callGemini(systemPrompt, userPrompt);
      } else if (provider === "openai") {
        answerText = await callOpenAI(systemPrompt, userPrompt);
      } else if (provider === "anthropic") {
        answerText = await callAnthropic(systemPrompt, userPrompt);
      } else if (provider === "ollama") {
        answerText = await callOllama(systemPrompt, userPrompt);
      }

      const abstained =
        /could not find reliable evidence|not found in your (active )?documents|cannot find.*in (the )?provided/i.test(
          answerText
        );

      const citedIndices = extractCitedIndices(
        answerText,
        params.chunks.length
      );
      const citations =
        citedIndices.length > 0
          ? citedIndices.map((idx) => toCitation(params.chunks[idx - 1], idx))
          : abstained
            ? []
            : params.chunks.slice(0, 3).map((c, i) => toCitation(c, i + 1));

      return {
        content: answerText,
        citations,
        grounded: !abstained && citations.length > 0,
        confidence: abstained ? "insufficient_evidence" : params.confidence,
        providerUsed: provider,
      };
    } catch (err) {
      console.warn(
        `[llm] Provider ${provider} failed, falling back to extractive mode:`,
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  // Deterministic Local Extractive Mode (zero external API keys required)
  const extractive = generateExtractiveAnswer(
    params.question,
    params.chunks,
    params.isOverviewQuery
  );
  const citations = extractive.usedIndices.map((idx) =>
    toCitation(params.chunks[idx - 1], idx)
  );

  return {
    content: extractive.text,
    citations,
    grounded: citations.length > 0,
    confidence: params.confidence,
    providerUsed: "extractive",
  };
}
