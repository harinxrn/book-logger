import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const books = sqliteTable("books", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  author: text("author").notNull().default(""),
  status: text("status", { enum: ["want", "reading", "finished"] })
    .notNull()
    .default("want"),
  totalPages: integer("total_pages"),
  currentPage: integer("current_page").notNull().default(0),
  rating: integer("rating").notNull().default(0),
  genre: text("genre").notNull().default(""),
  notes: text("notes").notNull().default(""),
  quote: text("quote").notNull().default(""),
  startedOn: text("started_on"),
  finishedOn: text("finished_on"),
  coverBlobKey: text("cover_blob_key"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const readingSessions = sqliteTable("reading_sessions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  bookId: integer("book_id").notNull(),
  pages: integer("pages").notNull(),
  pageReached: integer("page_reached").notNull(),
  loggedOn: text("logged_on").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const settings = sqliteTable("settings", {
  id: integer("id").primaryKey(),
  yearlyGoal: integer("yearly_goal"),
  goalYear: integer("goal_year"),
  theme: text("theme", { enum: ["system", "light", "dark"] })
    .notNull()
    .default("system"),
});
