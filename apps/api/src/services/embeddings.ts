import { config, getEmbeddingProviderPref } from "../config.js";

export interface EmbeddingResult {
  vector: Float32Array;
  model: string;
}

const HASH_DIM = 384;

function l2Normalize(vec: Float32Array): Float32Array {
  let normSq = 0;
  for (let i = 0; i < vec.length; i++) {
    normSq += vec[i] * vec[i];
  }
  const norm = Math.sqrt(normSq);
  if (norm > 0) {
    for (let i = 0; i < vec.length; i++) {
      vec[i] /= norm;
    }
  }
  return vec;
}

function fnv1aHash(str: string, seed = 2166136261): number {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

export function computeDeterministicVector(text: string): Float32Array {
  const vec = new Float32Array(HASH_DIM);
  const normalized = text
    .toLowerCase()
    .replace(/[^a-z0-9$%.\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!normalized) return vec;

  const tokens = normalized.split(" ").filter(Boolean);
  for (const tok of tokens) {
    const h = fnv1aHash(tok);
    const idx = h % HASH_DIM;
    const sign = (h & 1) === 0 ? 1 : -1;
    vec[idx] += sign * 1.5;

    if (tok.length >= 4) {
      const padded = `^${tok}$`;
      for (let i = 0; i <= padded.length - 3; i++) {
        const tri = padded.slice(i, i + 3);
        const th = fnv1aHash(tri, 0x811c9dc5 ^ 0x9e3779b9);
        const tidx = th % HASH_DIM;
        const tsign = (th & 1) === 0 ? 1 : -1;
        vec[tidx] += tsign * 0.35;
      }
    }
  }

  for (let i = 0; i < tokens.length - 1; i++) {
    const bg = `${tokens[i]}_${tokens[i + 1]}`;
    const h = fnv1aHash(bg, 0x517cc1b7);
    const idx = h % HASH_DIM;
    const sign = (h & 1) === 0 ? 1 : -1;
    vec[idx] += sign * 1.1;
  }

  return l2Normalize(vec);
}

async function embedWithOpenAI(texts: string[]): Promise<EmbeddingResult[]> {
  const res = await fetch(`${config.openaiBaseUrl.replace(/\/$/, "")}/embeddings`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${config.openaiApiKey}`,
    },
    body: JSON.stringify({
      model: "text-embedding-3-small",
      input: texts,
    }),
  });
  if (!res.ok) {
    throw new Error(`OpenAI embeddings error (${res.status}): ${await res.text()}`);
  }
  const json = (await res.json()) as {
    data: Array<{ embedding: number[]; index: number }>;
  };
  const sorted = [...json.data].sort((a, b) => a.index - b.index);
  return sorted.map((item) => ({
    vector: l2Normalize(Float32Array.from(item.embedding)),
    model: "openai:text-embedding-3-small",
  }));
}

async function embedWithGemini(texts: string[]): Promise<EmbeddingResult[]> {
  const results: EmbeddingResult[] = [];
  for (const text of texts) {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/text-embedding-004:embedContent?key=${encodeURIComponent(
        config.geminiApiKey!
      )}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: "models/text-embedding-004",
          content: { parts: [{ text }] },
        }),
      }
    );
    if (!res.ok) {
      throw new Error(`Gemini embeddings error (${res.status}): ${await res.text()}`);
    }
    const json = (await res.json()) as { embedding: { values: number[] } };
    results.push({
      vector: l2Normalize(Float32Array.from(json.embedding.values)),
      model: "gemini:text-embedding-004",
    });
  }
  return results;
}

async function embedWithOllama(texts: string[]): Promise<EmbeddingResult[]> {
  const model = process.env.OLLAMA_EMBED_MODEL || "nomic-embed-text";
  const results: EmbeddingResult[] = [];
  for (const input of texts) {
    const res = await fetch(
      `${config.ollamaBaseUrl.replace(/\/$/, "")}/api/embeddings`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model, prompt: input }),
      }
    );
    if (!res.ok) {
      throw new Error(`Ollama embeddings error (${res.status}): ${await res.text()}`);
    }
    const json = (await res.json()) as { embedding: number[] };
    results.push({
      vector: l2Normalize(Float32Array.from(json.embedding)),
      model: `ollama:${model}`,
    });
  }
  return results;
}

export function resolveEmbeddingProvider():
  | "openai"
  | "gemini"
  | "ollama"
  | "tfidf" {
  const pref = getEmbeddingProviderPref();
  if (pref === "tfidf") return "tfidf";
  if (pref === "openai" && config.openaiApiKey) return "openai";
  if (pref === "gemini" && config.geminiApiKey) return "gemini";
  if (pref === "local" && process.env.OLLAMA_EMBED_MODEL) return "ollama";

  if (config.openaiApiKey && !config.geminiApiKey) return "openai";
  if (config.geminiApiKey && !config.openaiApiKey) return "gemini";
  if (process.env.OLLAMA_EMBED_MODEL) return "ollama";
  return "tfidf";
}

export async function embedTexts(
  texts: string[],
  forcedModel?: string
): Promise<EmbeddingResult[]> {
  if (texts.length === 0) return [];

  const mode = forcedModel
    ? forcedModel.startsWith("openai:")
      ? "openai"
      : forcedModel.startsWith("gemini:")
        ? "gemini"
        : forcedModel.startsWith("ollama:")
          ? "ollama"
          : "tfidf"
    : resolveEmbeddingProvider();

  if (mode === "openai" && config.openaiApiKey) {
    try {
      return await embedWithOpenAI(texts);
    } catch (err) {
      console.warn("[embeddings] OpenAI failed, falling back to tfidf:", err);
    }
  }

  if (mode === "gemini" && config.geminiApiKey) {
    try {
      return await embedWithGemini(texts);
    } catch (err) {
      console.warn("[embeddings] Gemini failed, falling back to tfidf:", err);
    }
  }

  if (mode === "ollama") {
    try {
      return await embedWithOllama(texts);
    } catch (err) {
      console.warn("[embeddings] Ollama failed, falling back to tfidf:", err);
    }
  }

  return texts.map((t) => ({
    vector: computeDeterministicVector(t),
    model: "tfidf:hashed-384",
  }));
}

export function serializeVector(vec: Float32Array): Buffer {
  return Buffer.from(vec.buffer, vec.byteOffset, vec.byteLength);
}

export function deserializeVector(blob: Uint8Array): Float32Array {
  const aligned = new ArrayBuffer(blob.byteLength);
  new Uint8Array(aligned).set(blob);
  return new Float32Array(aligned);
}

export function cosineSimilarity(a: Float32Array, b: Float32Array): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
  }
  return dot;
}
