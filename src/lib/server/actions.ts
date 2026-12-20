import { asc, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "../db";
import { authEnabled } from "../auth";
import type { Book } from "../types";

// All app operations, ported from the original Muse space version.
// Covers: catalog covers keep their Open Library URL, uploaded covers are
// stored as data URLs in the cover_url column, so no file storage service
// is needed in either database.

const statusEnum = z.enum(["want", "reading", "finished"]);
const dateString = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2026-12-17")
  .nullable();

const bookFields = {
  title: z.string().trim().min(1, "Give the book a title").max(300),
  author: z.string().trim().max(200).default(""),
  status: statusEnum.default("want"),
  totalPages: z.number().int().min(1).max(20000).nullable().default(null),
  currentPage: z.number().int().min(0).max(20000).default(0),
  rating: z.number().int().min(0).max(5).default(0),
  genre: z.string().trim().max(80).default(""),
  notes: z.string().max(4000).default(""),
  quote: z.string().max(1000).default(""),
  startedOn: dateString.default(null),
  finishedOn: dateString.default(null),
};

const coverUpload = z
  .object({
    dataBase64: z.string().min(1).max(9_000_000),
    mimeType: z.string().max(60),
  })
  .nullable()
  .default(null);

interface BookRow {
  id: number;
  title: string;
  author: string;
  status: "want" | "reading" | "finished";
  totalPages: number | null;
  currentPage: number;
  rating: number;
  genre: string;
  notes: string;
  quote: string;
  startedOn: string | null;
  finishedOn: string | null;
  coverUrl: string | null;
  createdAt: number;
  updatedAt: number;
}

function toBook(row: BookRow): Book {
  return {
    id: row.id,
    title: row.title,
    author: row.author,
    status: row.status,
    totalPages: row.totalPages,
    currentPage: row.currentPage,
    rating: row.rating,
    genre: row.genre,
    notes: row.notes,
    quote: row.quote,
    startedOn: row.startedOn,
    finishedOn: row.finishedOn,
    coverUrl: row.coverUrl,
    hasCover: Boolean(row.coverUrl),
    updatedAt: new Date(Number(row.updatedAt)).toISOString(),
  };
}

function normalizeBook(args: {
  status: "want" | "reading" | "finished";
  totalPages: number | null;
  currentPage: number;
  startedOn: string | null;
  finishedOn: string | null;
}) {
  let { currentPage, finishedOn } = args;
  if (args.totalPages != null) currentPage = Math.min(currentPage, args.totalPages);
  if (args.status === "finished") {
    if (args.totalPages != null) currentPage = args.totalPages;
  } else {
    finishedOn = null;
  }
  if (args.status === "want") currentPage = 0;
  return { currentPage, finishedOn };
}

function uploadToDataUrl(upload: { dataBase64: string; mimeType: string }): string {
  const allowed = ["image/jpeg", "image/png", "image/webp", "image/gif"];
  if (!allowed.includes(upload.mimeType)) {
    throw new Error("Cover image must be a JPEG, PNG, WebP or GIF.");
  }
  return `data:${upload.mimeType};base64,${upload.dataBase64}`;
}

function catalogCoverUrl(coverId: number): string {
  return `https://covers.openlibrary.org/b/id/${coverId}-L.jpg`;
}

function shiftDate(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

async function handle() {
  const handle = getDb();
  await handle.ready;
  return handle;
}

export const actions = {
  async listLibrary(raw: unknown) {
    const args = z.object({ today: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).parse(raw);
    const { db, tables } = await handle();
    const [rows, sessions, settingRows] = await Promise.all([
      db.select().from(tables.books).orderBy(desc(tables.books.updatedAt), desc(tables.books.id)),
      db
        .select({ pages: tables.readingSessions.pages, loggedOn: tables.readingSessions.loggedOn })
        .from(tables.readingSessions)
        .orderBy(asc(tables.readingSessions.loggedOn)),
      db.select().from(tables.settings).where(eq(tables.settings.id, 1)),
    ]);
    const setting = settingRows[0];

    const year = args.today.slice(0, 4);
    const finishedThisYear = rows.filter(
      (b: BookRow) => b.status === "finished" && b.finishedOn?.startsWith(year),
    ).length;
    const totalPagesRead = rows.reduce((sum: number, b: BookRow) => sum + b.currentPage, 0);

    const weekStart = shiftDate(args.today, -6);
    const pagesThisWeek = sessions
      .filter((s: { loggedOn: string }) => s.loggedOn >= weekStart && s.loggedOn <= args.today)
      .reduce((sum: number, s: { pages: number }) => sum + Math.max(0, s.pages), 0);

    const activeDays = new Set(
      sessions.filter((s: { pages: number }) => s.pages > 0).map((s: { loggedOn: string }) => s.loggedOn),
    );
    let streakDays = 0;
    let cursor = activeDays.has(args.today) ? args.today : shiftDate(args.today, -1);
    while (activeDays.has(cursor)) {
      streakDays += 1;
      cursor = shiftDate(cursor, -1);
    }

    const activity = Array.from({ length: 14 }, (_, i) => {
      const date = shiftDate(args.today, i - 13);
      const pages = sessions
        .filter((s: { loggedOn: string }) => s.loggedOn === date)
        .reduce((sum: number, s: { pages: number }) => sum + Math.max(0, s.pages), 0);
      return { date, pages };
    });

    return {
      books: rows.map(toBook),
      stats: { finishedThisYear, totalPagesRead, pagesThisWeek, streakDays, activity },
      goal: setting?.yearlyGoal ?? null,
      goalYear: setting?.goalYear ?? null,
      theme: setting?.theme ?? "system",
      authEnabled: authEnabled(),
    };
  },

  async searchCatalog(raw: unknown) {
    const args = z.object({ query: z.string().trim().min(2).max(200) }).parse(raw);
    try {
      const url =
        "https://openlibrary.org/search.json?limit=12&fields=title,author_name,cover_i,number_of_pages_median,first_publish_year&q=" +
        encodeURIComponent(args.query);
      const res = await fetch(url, {
        signal: AbortSignal.timeout(12000),
        headers: { accept: "application/json" },
      });
      if (!res.ok) throw new Error(`catalog ${res.status}`);
      const data = (await res.json()) as {
        docs?: Array<{
          title?: string;
          author_name?: string[];
          cover_i?: number;
          number_of_pages_median?: number;
          first_publish_year?: number;
        }>;
      };
      const seen = new Set<string>();
      const docs = (data.docs ?? [])
        .filter((doc) => {
          if (!doc.title) return false;
          const key = `${doc.title.toLowerCase()}|${(doc.author_name?.[0] ?? "").toLowerCase()}`;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        })
        .slice(0, 8);

      const candidates = docs.map((doc) => {
        const coverId = typeof doc.cover_i === "number" ? doc.cover_i : null;
        return {
          title: doc.title ?? "",
          author: (doc.author_name ?? []).join(", "),
          totalPages:
            typeof doc.number_of_pages_median === "number" && doc.number_of_pages_median > 0
              ? doc.number_of_pages_median
              : null,
          coverId,
          coverUrl: coverId != null ? catalogCoverUrl(coverId) : null,
          firstPublishYear:
            typeof doc.first_publish_year === "number" ? doc.first_publish_year : null,
        };
      });
      return { candidates, error: null };
    } catch {
      return {
        candidates: [],
        error: "Could not reach the book catalog. You can still add the book manually.",
      };
    }
  },

  async addBook(raw: unknown) {
    const args = z
      .object({
        ...bookFields,
        coverId: z.number().int().positive().nullable().default(null),
        coverUpload,
      })
      .parse(raw);
    const { db, tables } = await handle();
    let coverUrl: string | null = null;
    if (args.coverUpload) coverUrl = uploadToDataUrl(args.coverUpload);
    else if (args.coverId != null) coverUrl = catalogCoverUrl(args.coverId);

    const norm = normalizeBook(args);
    const now = Date.now();
    const rows = await db
      .insert(tables.books)
      .values({
        title: args.title,
        author: args.author,
        status: args.status,
        totalPages: args.totalPages,
        currentPage: norm.currentPage,
        rating: args.rating,
        genre: args.genre,
        notes: args.notes,
        quote: args.quote,
        startedOn: args.startedOn,
        finishedOn: norm.finishedOn,
        coverUrl,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    const row = rows[0] as BookRow | undefined;
    if (!row) throw new Error("Could not save the book.");
    return { book: toBook(row), coverError: null };
  },

  async updateBook(raw: unknown) {
    const args = z
      .object({
        id: z.number().int().positive(),
        ...bookFields,
        coverId: z.number().int().positive().nullable().default(null),
        coverUpload,
        removeCover: z.boolean().default(false),
      })
      .parse(raw);
    const { db, tables } = await handle();
    const existingRows = await db.select().from(tables.books).where(eq(tables.books.id, args.id));
    const existing = existingRows[0] as BookRow | undefined;
    if (!existing) throw new Error("That book is no longer in your library.");

    let coverUrl = existing.coverUrl;
    if (args.coverUpload) coverUrl = uploadToDataUrl(args.coverUpload);
    else if (args.coverId != null) coverUrl = catalogCoverUrl(args.coverId);
    else if (args.removeCover) coverUrl = null;

    const norm = normalizeBook(args);
    const rows = await db
      .update(tables.books)
      .set({
        title: args.title,
        author: args.author,
        status: args.status,
        totalPages: args.totalPages,
        currentPage: norm.currentPage,
        rating: args.rating,
        genre: args.genre,
        notes: args.notes,
        quote: args.quote,
        startedOn: args.startedOn,
        finishedOn: norm.finishedOn,
        coverUrl,
        updatedAt: Date.now(),
      })
      .where(eq(tables.books.id, args.id))
      .returning();
    const row = rows[0] as BookRow | undefined;
    if (!row) throw new Error("Could not save the changes.");
    return { book: toBook(row), coverError: null };
  },

  async deleteBook(raw: unknown) {
    const args = z.object({ id: z.number().int().positive() }).parse(raw);
    const { db, tables } = await handle();
    await db.delete(tables.readingSessions).where(eq(tables.readingSessions.bookId, args.id));
    await db.delete(tables.books).where(eq(tables.books.id, args.id));
    return { ok: true };
  },

  async logProgress(raw: unknown) {
    const args = z
      .object({
        bookId: z.number().int().positive(),
        pageReached: z.number().int().min(0).max(20000),
        today: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      })
      .parse(raw);
    const { db, tables } = await handle();
    const existingRows = await db
      .select()
      .from(tables.books)
      .where(eq(tables.books.id, args.bookId));
    const existing = existingRows[0] as BookRow | undefined;
    if (!existing) throw new Error("That book is no longer in your library.");

    let page = args.pageReached;
    if (existing.totalPages != null) page = Math.min(page, existing.totalPages);
    const delta = page - existing.currentPage;
    const justFinished =
      existing.totalPages != null && page >= existing.totalPages && existing.status !== "finished";

    const rows = await db
      .update(tables.books)
      .set({
        currentPage: page,
        status:
          justFinished || (existing.totalPages != null && page >= existing.totalPages)
            ? "finished"
            : "reading",
        startedOn: existing.startedOn ?? args.today,
        finishedOn:
          existing.totalPages != null && page >= existing.totalPages
            ? (existing.finishedOn ?? args.today)
            : null,
        updatedAt: Date.now(),
      })
      .where(eq(tables.books.id, args.bookId))
      .returning();
    const row = rows[0] as BookRow | undefined;
    if (!row) throw new Error("Could not log those pages.");

    if (delta !== 0) {
      await db.insert(tables.readingSessions).values({
        bookId: args.bookId,
        pages: delta,
        pageReached: page,
        loggedOn: args.today,
        createdAt: Date.now(),
      });
    }
    return { book: toBook(row), pagesLogged: delta, justFinished };
  },

  async setGoal(raw: unknown) {
    const args = z
      .object({
        goal: z.number().int().min(1).max(1000).nullable(),
        year: z.number().int().min(2000).max(2100),
      })
      .parse(raw);
    const { db, tables } = await handle();
    const existingRows = await db.select().from(tables.settings).where(eq(tables.settings.id, 1));
    if (existingRows[0]) {
      await db
        .update(tables.settings)
        .set({ yearlyGoal: args.goal, goalYear: args.goal == null ? null : args.year })
        .where(eq(tables.settings.id, 1));
    } else {
      await db.insert(tables.settings).values({
        id: 1,
        yearlyGoal: args.goal,
        goalYear: args.goal == null ? null : args.year,
      });
    }
    return { goal: args.goal, goalYear: args.goal == null ? null : args.year };
  },

  async setTheme(raw: unknown) {
    const args = z.object({ theme: z.enum(["system", "light", "dark"]) }).parse(raw);
    const { db, tables } = await handle();
    const existingRows = await db.select().from(tables.settings).where(eq(tables.settings.id, 1));
    if (existingRows[0]) {
      await db
        .update(tables.settings)
        .set({ theme: args.theme })
        .where(eq(tables.settings.id, 1));
    } else {
      await db.insert(tables.settings).values({ id: 1, theme: args.theme });
    }
    return { theme: args.theme };
  },
};

export type ActionName = keyof typeof actions;
