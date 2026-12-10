import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import type { DatabaseSync } from "node:sqlite";
import { config } from "./config.js";
import { createAuthRouter } from "./routes/auth.js";
import { createChatRouter } from "./routes/chat.js";
import { createDocumentsRouter } from "./routes/documents.js";
import { createHealthRouter } from "./routes/health.js";

export interface AppOptions {
  db: DatabaseSync;
  uploadsRootDir?: string;
}

export function createApp(options: AppOptions): express.Express {
  const app = express();
  app.set("trust proxy", 1);

  app.use(
    cors({
      origin: config.webOrigin,
      credentials: true,
    })
  );
  app.use(express.json({ limit: "2mb" }));
  app.use(cookieParser());

  app.use("/api/health", createHealthRouter());
  app.use("/api/auth", createAuthRouter(options.db, options.uploadsRootDir));
  app.use(
    "/api/documents",
    createDocumentsRouter(options.db, options.uploadsRootDir)
  );
  app.use("/api/chat", createChatRouter(options.db));

  app.use(
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      if (err instanceof Error && "code" in err && err.code === "LIMIT_FILE_SIZE") {
        res.status(413).json({ error: "File exceeds maximum 25 MB limit." });
        return;
      }
      console.error("[api] Unhandled error:", err);
      res.status(500).json({ error: "Internal server error" });
    }
  );

  return app;
}
