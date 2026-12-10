import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Load .env from repo root if present, then apps/api/.env
dotenv.config({ path: path.resolve(__dirname, "../../../.env") });
dotenv.config({ path: path.resolve(__dirname, "../../.env") });

export interface AppConfig {
  port: number;
  webOrigin: string;
  jwtSecret: string;
  dataDir: string;
  dbPath: string;
  uploadsDir: string;
  llmProvider: "auto" | "openai" | "gemini" | "anthropic" | "ollama" | "extractive";
  embeddingProvider: "auto" | "local" | "openai" | "gemini" | "tfidf";
  openaiApiKey?: string;
  openaiBaseUrl: string;
  openaiModel: string;
  geminiApiKey?: string;
  geminiModel: string;
  anthropicApiKey?: string;
  anthropicModel: string;
  ollamaBaseUrl: string;
  ollamaModel: string;
  maxUploadBytes: number;
}

export function loadConfig(): AppConfig {
  const apiRoot = path.resolve(__dirname, "../..");
  const rawDataDir = process.env.DATA_DIR || path.join(apiRoot, "data");
  const dataDir = path.isAbsolute(rawDataDir)
    ? rawDataDir
    : path.resolve(apiRoot, rawDataDir);

  return {
    port: Number(process.env.API_PORT || 4000),
    webOrigin: process.env.WEB_ORIGIN || "http://localhost:3000",
    jwtSecret:
      process.env.JWT_SECRET ||
      "virallens-dev-only-secret-change-in-production-32chars",
    dataDir,
    dbPath: process.env.DB_PATH || path.join(dataDir, "virallens.sqlite"),
    uploadsDir: path.join(dataDir, "uploads"),
    llmProvider: (process.env.LLM_PROVIDER as AppConfig["llmProvider"]) || "auto",
    embeddingProvider:
      (process.env.EMBEDDING_PROVIDER as AppConfig["embeddingProvider"]) || "auto",
    openaiApiKey: process.env.OPENAI_API_KEY || undefined,
    openaiBaseUrl: process.env.OPENAI_BASE_URL || "https://api.openai.com/v1",
    openaiModel: process.env.OPENAI_MODEL || "gpt-4o-mini",
    geminiApiKey: process.env.GEMINI_API_KEY || undefined,
    geminiModel: process.env.GEMINI_MODEL || "gemini-2.5-flash",
    anthropicApiKey: process.env.ANTHROPIC_API_KEY || undefined,
    anthropicModel: process.env.ANTHROPIC_MODEL || "claude-3-5-haiku-latest",
    ollamaBaseUrl: process.env.OLLAMA_BASE_URL || "http://localhost:11434",
    ollamaModel: process.env.OLLAMA_MODEL || "llama3.2",
    maxUploadBytes: 25 * 1024 * 1024, // 25 MB
  };
}

export const config = loadConfig();

export function getLlmProviderPref(): AppConfig["llmProvider"] {
  return (
    (process.env.LLM_PROVIDER as AppConfig["llmProvider"]) || config.llmProvider
  );
}

export function getEmbeddingProviderPref(): AppConfig["embeddingProvider"] {
  return (
    (process.env.EMBEDDING_PROVIDER as AppConfig["embeddingProvider"]) ||
    config.embeddingProvider
  );
}
