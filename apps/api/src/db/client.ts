import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { config } from "../config.js";
import { initializeSchema } from "./schema.js";

export function createDatabase(dbPath: string): DatabaseSync {
  if (dbPath !== ":memory:") {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  initializeSchema(db);
  return db;
}

let defaultDb: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (!defaultDb) {
    defaultDb = createDatabase(config.dbPath);
  }
  return defaultDb;
}

export function closeDb(): void {
  if (defaultDb) {
    defaultDb.close();
    defaultDb = null;
  }
}
