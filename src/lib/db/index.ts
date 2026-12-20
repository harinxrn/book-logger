import fs from "node:fs";
import path from "node:path";
import { sql } from "drizzle-orm";
import * as sqliteSchema from "./schema-sqlite";
import * as pgSchema from "./schema-pg";

// Database choice:
// - DATABASE_URL set (postgres:// or postgresql://): Postgres, for the cloud.
// - DATABASE_URL empty: a local SQLite file at data/book-logger.db
//   (override the location with SQLITE_PATH).
// Tables are created automatically on first use, so there is no migration
// step to run before starting. drizzle-kit configs are included if you
// prefer managing the schema yourself (npm run db:push:sqlite / db:push:pg).

export type DbKind = "sqlite" | "postgres";

// The two Drizzle drivers have different static types but the same query
// builder shape for everything this app does, so the handle is typed
// loosely here and the row types live in src/lib/types.ts.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyDb = any;

interface DbHandle {
  db: AnyDb;
  tables: typeof sqliteSchema;
  kind: DbKind;
  ready: Promise<void>;
}

let cached: DbHandle | null = null;

const SQLITE_DDL = [
  `CREATE TABLE IF NOT EXISTS books (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    author TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'want',
    total_pages INTEGER,
    current_page INTEGER NOT NULL DEFAULT 0,
    rating INTEGER NOT NULL DEFAULT 0,
    genre TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    quote TEXT NOT NULL DEFAULT '',
    started_on TEXT,
    finished_on TEXT,
    cover_url TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS reading_sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    book_id INTEGER NOT NULL,
    pages INTEGER NOT NULL,
    page_reached INTEGER NOT NULL,
    logged_on TEXT NOT NULL,
    created_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS settings (
    id INTEGER PRIMARY KEY,
    yearly_goal INTEGER,
    goal_year INTEGER,
    theme TEXT NOT NULL DEFAULT 'system'
  )`,
];

const PG_DDL = [
  `CREATE TABLE IF NOT EXISTS books (
    id SERIAL PRIMARY KEY,
    title TEXT NOT NULL,
    author TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'want',
    total_pages INTEGER,
    current_page INTEGER NOT NULL DEFAULT 0,
    rating INTEGER NOT NULL DEFAULT 0,
    genre TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    quote TEXT NOT NULL DEFAULT '',
    started_on TEXT,
    finished_on TEXT,
    cover_url TEXT,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS reading_sessions (
    id SERIAL PRIMARY KEY,
    book_id INTEGER NOT NULL,
    pages INTEGER NOT NULL,
    page_reached INTEGER NOT NULL,
    logged_on TEXT NOT NULL,
    created_at BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS settings (
    id INTEGER PRIMARY KEY,
    yearly_goal INTEGER,
    goal_year INTEGER,
    theme TEXT NOT NULL DEFAULT 'system'
  )`,
];

export function getDb(): DbHandle {
  if (cached) return cached;
  const url = process.env.DATABASE_URL?.trim();

  if (url && /^postgres(ql)?:\/\//.test(url)) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { Pool } = require("pg") as typeof import("pg");
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { drizzle } = require("drizzle-orm/node-postgres") as typeof import("drizzle-orm/node-postgres");
    const pool = new Pool({
      connectionString: url,
      ssl: /sslmode=require|neon\.tech|supabase/.test(url)
        ? { rejectUnauthorized: false }
        : undefined,
    });
    const db = drizzle(pool, { schema: pgSchema });
    const ready = (async () => {
      for (const stmt of PG_DDL) await db.execute(sql.raw(stmt));
    })();
    cached = { db, tables: pgSchema as unknown as typeof sqliteSchema, kind: "postgres", ready };
    return cached;
  }

  const file = process.env.SQLITE_PATH?.trim() || path.join(process.cwd(), "data", "book-logger.db");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // libSQL speaks SQLite and ships prebuilt binaries, so npm install
  // never needs a C++ compiler on your machine.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { createClient } = require("@libsql/client") as typeof import("@libsql/client");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { drizzle } = require("drizzle-orm/libsql") as typeof import("drizzle-orm/libsql");
  const client = createClient({ url: `file:${file}` });
  const db = drizzle(client, { schema: sqliteSchema });
  const ready = (async () => {
    for (const stmt of SQLITE_DDL) await client.execute(stmt);
  })();
  cached = { db, tables: sqliteSchema, kind: "sqlite", ready };
  return cached;
}
