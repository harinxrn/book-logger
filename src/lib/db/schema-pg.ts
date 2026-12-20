import { bigint, integer, pgTable, serial, text } from "drizzle-orm/pg-core";

// Same tables and columns as schema-sqlite.ts, in Postgres types.
// Timestamps are stored as epoch milliseconds in both databases so the
// application code is identical either way.
export const books = pgTable("books", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  author: text("author").notNull().default(""),
  status: text("status", { enum: ["want", "reading", "finished"] }).notNull().default("want"),
  totalPages: integer("total_pages"),
  currentPage: integer("current_page").notNull().default(0),
  rating: integer("rating").notNull().default(0),
  genre: text("genre").notNull().default(""),
  notes: text("notes").notNull().default(""),
  quote: text("quote").notNull().default(""),
  startedOn: text("started_on"),
  finishedOn: text("finished_on"),
  coverUrl: text("cover_url"),
  createdAt: bigint("created_at", { mode: "number" }).notNull().$defaultFn(() => Date.now()),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull().$defaultFn(() => Date.now()),
});

export const readingSessions = pgTable("reading_sessions", {
  id: serial("id").primaryKey(),
  bookId: integer("book_id").notNull(),
  pages: integer("pages").notNull(),
  pageReached: integer("page_reached").notNull(),
  loggedOn: text("logged_on").notNull(),
  createdAt: bigint("created_at", { mode: "number" }).notNull().$defaultFn(() => Date.now()),
});

export const settings = pgTable("settings", {
  id: integer("id").primaryKey(),
  yearlyGoal: integer("yearly_goal"),
  goalYear: integer("goal_year"),
  theme: text("theme", { enum: ["system", "light", "dark"] }).notNull().default("system"),
});
