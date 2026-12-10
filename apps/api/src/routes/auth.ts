import crypto from "node:crypto";
import { Router } from "express";
import type { DatabaseSync } from "node:sqlite";
import { LoginSchema, RegisterSchema } from "@virallens/shared";
import {
  createRequireAuth,
  type AuthenticatedRequest,
} from "../middleware/auth.js";
import {
  hashPassword,
  SESSION_COOKIE_NAME,
  signAuthToken,
  verifyPassword,
} from "../services/authService.js";
import { deleteUserAccount } from "../services/deletion.js";

function setSessionCookie(
  req: import("express").Request,
  res: import("express").Response,
  token: string
): void {
  const isHttps =
    req.secure || req.headers["x-forwarded-proto"] === "https";
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttps,
    path: "/",
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

export function createAuthRouter(
  db: DatabaseSync,
  uploadsRootDir?: string
): Router {
  const router = Router();
  const requireAuth = createRequireAuth(db);

  router.post("/register", (req, res) => {
    const parsed = RegisterSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || "Invalid registration input",
      });
      return;
    }

    const email = parsed.data.email.toLowerCase();
    const existing = db
      .prepare("SELECT id FROM users WHERE email = ?")
      .get(email) as { id: string } | undefined;

    if (existing) {
      res
        .status(409)
        .json({ error: "An account with this email already exists." });
      return;
    }

    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const passwordHash = hashPassword(parsed.data.password);

    db.prepare(
      `INSERT INTO users (id, email, name, password_hash, created_at)
       VALUES (?, ?, ?, ?, ?)`
    ).run(id, email, parsed.data.name, passwordHash, now);

    const user = { id, email, name: parsed.data.name, createdAt: now };
    const token = signAuthToken(user);
    setSessionCookie(req, res, token);
    res.status(201).json({ user });
  });

  router.post("/login", (req, res) => {
    const parsed = LoginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || "Invalid login input",
      });
      return;
    }

    const email = parsed.data.email.toLowerCase();
    const row = db
      .prepare(
        `SELECT id, email, name, password_hash, created_at
         FROM users WHERE email = ?`
      )
      .get(email) as
      | {
          id: string;
          email: string;
          name: string;
          password_hash: string;
          created_at: string;
        }
      | undefined;

    if (!row || !verifyPassword(parsed.data.password, row.password_hash)) {
      res.status(401).json({ error: "Invalid email or password." });
      return;
    }

    const user = {
      id: row.id,
      email: row.email,
      name: row.name,
      createdAt: row.created_at,
    };
    const token = signAuthToken(user);
    setSessionCookie(req, res, token);
    res.json({ user });
  });

  router.post("/logout", (_req, res) => {
    res.clearCookie(SESSION_COOKIE_NAME, { path: "/" });
    res.json({ ok: true });
  });

  router.get("/me", requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ user: req.user });
  });

  router.delete(
    "/account",
    requireAuth,
    (req: AuthenticatedRequest, res) => {
      deleteUserAccount(db, req.user!.id, uploadsRootDir);
      res.clearCookie(SESSION_COOKIE_NAME, { path: "/" });
      res.json({ ok: true });
    }
  );

  return router;
}
