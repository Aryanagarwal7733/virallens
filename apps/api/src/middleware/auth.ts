import type { NextFunction, Request, Response } from "express";
import type { DatabaseSync } from "node:sqlite";
import type { UserDTO } from "@virallens/shared";
import { SESSION_COOKIE_NAME, verifyAuthToken } from "../services/authService.js";

export interface AuthenticatedRequest extends Request {
  user?: UserDTO;
}

export function createRequireAuth(db: DatabaseSync) {
  return function requireAuth(
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): void {
    const cookieToken = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const authHeader = req.headers.authorization;
    const bearerToken =
      authHeader && authHeader.startsWith("Bearer ")
        ? authHeader.slice("Bearer ".length).trim()
        : undefined;

    const token = cookieToken || bearerToken;
    if (!token) {
      res.status(401).json({ error: "Authentication required" });
      return;
    }

    const payload = verifyAuthToken(token);
    if (!payload) {
      res.status(401).json({ error: "Invalid or expired session" });
      return;
    }

    const row = db
      .prepare("SELECT id, email, name, created_at FROM users WHERE id = ?")
      .get(payload.sub) as
      | { id: string; email: string; name: string; created_at: string }
      | undefined;

    if (!row) {
      res.status(401).json({ error: "Account no longer exists" });
      return;
    }

    req.user = {
      id: row.id,
      email: row.email,
      name: row.name,
      createdAt: row.created_at,
    };
    next();
  };
}
