import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "sqlite",
  schema: "./src/lib/db/schema-sqlite.ts",
  out: "./db/migrations-sqlite",
  dbCredentials: { url: process.env.SQLITE_PATH || "./data/book-logger.db" },
});
