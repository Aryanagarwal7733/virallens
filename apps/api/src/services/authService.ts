import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import { config } from "../config.js";

export const SESSION_COOKIE_NAME = "virallens_session";

export interface AuthTokenPayload {
  sub: string;
  email: string;
  name: string;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(":");
  if (parts.length !== 2) return false;
  const [salt, originalHex] = parts;
  if (!salt || !originalHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const original = Buffer.from(originalHex, "hex");
  if (derived.length !== original.length) return false;
  return crypto.timingSafeEqual(derived, original);
}

export function signAuthToken(user: {
  id: string;
  email: string;
  name: string;
}): string {
  const payload: AuthTokenPayload = {
    sub: user.id,
    email: user.email,
    name: user.name,
  };
  return jwt.sign(payload, config.jwtSecret, { expiresIn: "7d" });
}

export function verifyAuthToken(token: string): AuthTokenPayload | null {
  try {
    const decoded = jwt.verify(token, config.jwtSecret);
    if (
      typeof decoded === "object" &&
      decoded !== null &&
      typeof decoded.sub === "string" &&
      typeof decoded.email === "string" &&
      typeof decoded.name === "string"
    ) {
      return {
        sub: decoded.sub,
        email: decoded.email,
        name: decoded.name,
      };
    }
    return null;
  } catch {
    return null;
  }
}
