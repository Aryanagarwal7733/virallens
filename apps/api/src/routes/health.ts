import { Router } from "express";
import type { SystemCapabilitiesDTO } from "@virallens/shared";
import { resolveEmbeddingProvider } from "../services/embeddings.js";
import { resolveLlmProvider } from "../services/llm.js";

export function createHealthRouter(): Router {
  const router = Router();

  router.get("/", (_req, res) => {
    const llmProvider = resolveLlmProvider();
    const embeddingProvider = resolveEmbeddingProvider();
    const capabilities: SystemCapabilitiesDTO = {
      llmProvider,
      embeddingProvider,
      isExtractiveFallback: llmProvider === "extractive",
    };
    res.json({ ok: true, capabilities });
  });

  return router;
}
