import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import request from "supertest";
import { createApp } from "../src/app.js";
import { createDatabase } from "../src/db/client.js";

process.env.LLM_PROVIDER = "extractive";
process.env.EMBEDDING_PROVIDER = "tfidf";

export interface TestContext {
  tempDir: string;
  uploadsDir: string;
  db: ReturnType<typeof createDatabase>;
  app: ReturnType<typeof createApp>;
  cleanup: () => void;
}

export function createTestContext(): TestContext {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "virallens-test-"));
  const dbPath = path.join(tempDir, "test.sqlite");
  const uploadsDir = path.join(tempDir, "uploads");
  fs.mkdirSync(uploadsDir, { recursive: true });

  const db = createDatabase(dbPath);
  const app = createApp({ db, uploadsRootDir: uploadsDir });

  return {
    tempDir,
    uploadsDir,
    db,
    app,
    cleanup: () => {
      db.close();
      fs.rmSync(tempDir, { recursive: true, force: true });
    },
  };
}

export async function registerAndGetAgent(
  app: ReturnType<typeof createApp>,
  user: { email: string; name: string; password: string }
) {
  const agent = request.agent(app);
  const res = await agent.post("/api/auth/register").send(user);
  if (res.status !== 201) {
    throw new Error(`Register failed (${res.status}): ${JSON.stringify(res.body)}`);
  }
  return { agent, user: res.body.user as { id: string; email: string; name: string } };
}
