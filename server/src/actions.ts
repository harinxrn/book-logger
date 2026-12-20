import { defineAction, z, type ActionsModule, type Ctx } from "@hatch/space-sdk";
import { asc, desc, eq } from "drizzle-orm";
import * as schema from "./schema";

const statusEnum = z.enum(["want", "reading", "finished"]);
const dateString = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2026-12-17")
  .nullable();

const bookShape = z.object({
  id: z.number(),
  title: z.string(),
  author: z.string(),
  status: statusEnum,
  totalPages: z.number().nullable(),
  currentPage: z.number(),
  rating: z.number(),
  genre: z.string(),
  notes: z.string(),
  quote: z.string(),
  startedOn: z.string().nullable(),
  finishedOn: z.string().nullable(),
  coverUrl: z.string().nullable(),
  hasCover: z.boolean(),
  updatedAt: z.string(),
});

type BookRow = typeof schema.books.$inferSelect;

async function toBook(ctx: Ctx, row: BookRow): Promise<z.infer<typeof bookShape>> {
  let coverUrl: string | null = null;
  if (row.coverBlobKey) {
    coverUrl = await ctx.blobs.getUrl(row.coverBlobKey).catch(() => null);
  }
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
    coverUrl,
    hasCover: Boolean(row.coverBlobKey),
    updatedAt: row.updatedAt.toISOString(),
  };
}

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

async function storeUpload(
  ctx: Ctx,
  upload: { dataBase64: string; mimeType: string },
): Promise<string> {
  const allowed = ["image/jpeg", "image/png", "image/webp", "image/gif"];
  if (!allowed.includes(upload.mimeType)) {
    throw new Error("Cover image must be a JPEG, PNG, WebP or GIF.");
  }
  const binary = atob(upload.dataBase64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const key = `book-cover-${crypto.randomUUID()}`;
  await ctx.blobs.put(key, bytes, { contentType: upload.mimeType });
  return key;
}

// Fetch an Open Library cover into owned blob storage. Returns the blob key,
// or null when the cover cannot be fetched (the book is still saved).
async function ensureCatalogCover(ctx: Ctx, coverId: number): Promise<string | null> {
  const key = `ol-cover-${coverId}`;
  const existing = await ctx.blobs.head(key).catch(() => null);
  if (existing) return key;
  try {
    const res = await fetch(`https://covers.openlibrary.org/b/id/${coverId}-L.jpg`, {
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return null;
    const type = res.headers.get("content-type") ?? "";
    if (!type.startsWith("image/")) return null;
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.length < 500) return null;
    await ctx.blobs.put(key, bytes, { contentType: type.split(";")[0] ?? "image/jpeg" });
    return key;
  } catch {
    return null;
  }
}

function shiftDate(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export const Actions = {
  listLibrary: defineAction({
    description:
      "Lists every book on the three shelves with cover images, plus reading stats (finished this year, total pages, pages this week, day streak, last 14 days of activity) and the yearly goal.",
    request: z.object({
      today: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    }),
    response: z.object({
      books: z.array(bookShape),
      stats: z.object({
        finishedThisYear: z.number(),
        totalPagesRead: z.number(),
        pagesThisWeek: z.number(),
        streakDays: z.number(),
        activity: z.array(z.object({ date: z.string(), pages: z.number() })),
      }),
      goal: z.number().nullable(),
      goalYear: z.number().nullable(),
      theme: z.enum(["system", "light", "dark"]),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      // Independent reads in parallel: opening the artifact waits on the
      // slowest one, not the sum of all three.
      const [rows, sessions, [setting]] = await Promise.all([
        db
          .select()
          .from(schema.books)
          .orderBy(desc(schema.books.updatedAt), desc(schema.books.id)),
        db
          .select({
            pages: schema.readingSessions.pages,
            loggedOn: schema.readingSessions.loggedOn,
          })
          .from(schema.readingSessions)
          .orderBy(asc(schema.readingSessions.loggedOn)),
        db.select().from(schema.settings).where(eq(schema.settings.id, 1)),
      ]);

      const year = args.today.slice(0, 4);
      const finishedThisYear = rows.filter(
        (b) => b.status === "finished" && b.finishedOn?.startsWith(year),
      ).length;
      const totalPagesRead = rows.reduce((sum, b) => sum + b.currentPage, 0);

      const weekStart = shiftDate(args.today, -6);
      const pagesThisWeek = sessions
        .filter((s) => s.loggedOn >= weekStart && s.loggedOn <= args.today)
        .reduce((sum, s) => sum + Math.max(0, s.pages), 0);

      const activeDays = new Set(
        sessions.filter((s) => s.pages > 0).map((s) => s.loggedOn),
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
          .filter((s) => s.loggedOn === date)
          .reduce((sum, s) => sum + Math.max(0, s.pages), 0);
        return { date, pages };
      });

      return {
        books: await Promise.all(rows.map((row) => toBook(ctx, row))),
        stats: { finishedThisYear, totalPagesRead, pagesThisWeek, streakDays, activity },
        goal: setting?.yearlyGoal ?? null,
        goalYear: setting?.goalYear ?? null,
        theme: setting?.theme ?? "system",
      };
    },
  }),

  searchCatalog: defineAction({
    description:
      "Searches Open Library for book editions matching a title or author, returning candidates with cover thumbnails, author and page count for the user to pick from.",
    request: z.object({ query: z.string().trim().min(2).max(200) }),
    response: z.object({
      candidates: z.array(
        z.object({
          title: z.string(),
          author: z.string(),
          totalPages: z.number().nullable(),
          coverId: z.number().nullable(),
          coverUrl: z.string().nullable(),
          firstPublishYear: z.number().nullable(),
        }),
      ),
      error: z.string().nullable(),
    }),
    async handler(ctx, args) {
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
        const docs = (data.docs ?? []).filter((doc) => {
          if (!doc.title) return false;
          const key = `${doc.title.toLowerCase()}|${(doc.author_name?.[0] ?? "").toLowerCase()}`;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        }).slice(0, 8);

        const candidates = await Promise.all(
          docs.map(async (doc) => {
            const coverId = typeof doc.cover_i === "number" ? doc.cover_i : null;
            let coverUrl: string | null = null;
            if (coverId != null) {
              const key = await ensureCatalogCover(ctx, coverId);
              if (key) coverUrl = await ctx.blobs.getUrl(key).catch(() => null);
            }
            return {
              title: doc.title ?? "",
              author: (doc.author_name ?? []).join(", "),
              totalPages:
                typeof doc.number_of_pages_median === "number" &&
                doc.number_of_pages_median > 0
                  ? doc.number_of_pages_median
                  : null,
              coverId,
              coverUrl,
              firstPublishYear:
                typeof doc.first_publish_year === "number" ? doc.first_publish_year : null,
            };
          }),
        );
        return { candidates, error: null };
      } catch {
        return {
          candidates: [],
          error: "Could not reach the book catalog. You can still add the book manually.",
        };
      }
    },
  }),

  addBook: defineAction({
    description:
      "Adds a book to a shelf (want, reading or finished) with pages, rating, dates, notes and a cover from the catalog or an uploaded image.",
    request: z.object({
      ...bookFields,
      coverId: z.number().int().positive().nullable().default(null),
      coverUpload,
    }),
    response: z.object({ book: bookShape, coverError: z.string().nullable() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      let coverBlobKey: string | null = null;
      let coverError: string | null = null;
      if (args.coverUpload) {
        coverBlobKey = await storeUpload(ctx, args.coverUpload);
      } else if (args.coverId != null) {
        coverBlobKey = await ensureCatalogCover(ctx, args.coverId);
        if (!coverBlobKey) coverError = "Book saved, but its cover could not be fetched.";
      }
      const norm = normalizeBook(args);
      const [row] = await db
        .insert(schema.books)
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
          coverBlobKey,
        })
        .returning();
      if (!row) throw new Error("Could not save the book.");
      ctx.invalidateQueries();
      return { book: await toBook(ctx, row), coverError };
    },
  }),

  updateBook: defineAction({
    description:
      "Updates a book's shelf, pages, rating, dates, notes, quote or cover; moving it to finished fills in the final page.",
    request: z.object({
      id: z.number().int().positive(),
      ...bookFields,
      coverId: z.number().int().positive().nullable().default(null),
      coverUpload,
      removeCover: z.boolean().default(false),
    }),
    response: z.object({ book: bookShape, coverError: z.string().nullable() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [existing] = await db
        .select()
        .from(schema.books)
        .where(eq(schema.books.id, args.id));
      if (!existing) throw new Error("That book is no longer in your library.");

      let coverBlobKey = existing.coverBlobKey;
      let coverError: string | null = null;
      if (args.coverUpload) {
        coverBlobKey = await storeUpload(ctx, args.coverUpload);
      } else if (args.coverId != null) {
        const key = await ensureCatalogCover(ctx, args.coverId);
        if (key) coverBlobKey = key;
        else coverError = "Changes saved, but the new cover could not be fetched.";
      } else if (args.removeCover) {
        coverBlobKey = null;
      }

      const norm = normalizeBook(args);
      const [row] = await db
        .update(schema.books)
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
          coverBlobKey,
          updatedAt: new Date(),
        })
        .where(eq(schema.books.id, args.id))
        .returning();
      if (!row) throw new Error("Could not save the changes.");
      ctx.invalidateQueries();
      return { book: await toBook(ctx, row), coverError };
    },
  }),

  deleteBook: defineAction({
    description: "Removes a book and its page-logging history from the library.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [existing] = await db
        .select()
        .from(schema.books)
        .where(eq(schema.books.id, args.id));
      await db
        .delete(schema.readingSessions)
        .where(eq(schema.readingSessions.bookId, args.id));
      await db.delete(schema.books).where(eq(schema.books.id, args.id));
      if (existing?.coverBlobKey?.startsWith("book-cover-")) {
        await ctx.blobs.delete(existing.coverBlobKey).catch(() => undefined);
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  logProgress: defineAction({
    description:
      "Logs the page reached in a book today, updating its progress bar, pages-this-week and streak; reaching the last page marks it finished.",
    request: z.object({
      bookId: z.number().int().positive(),
      pageReached: z.number().int().min(0).max(20000),
      today: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    }),
    response: z.object({
      book: bookShape,
      pagesLogged: z.number(),
      justFinished: z.boolean(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [existing] = await db
        .select()
        .from(schema.books)
        .where(eq(schema.books.id, args.bookId));
      if (!existing) throw new Error("That book is no longer in your library.");

      let page = args.pageReached;
      if (existing.totalPages != null) page = Math.min(page, existing.totalPages);
      const delta = page - existing.currentPage;
      const justFinished =
        existing.totalPages != null &&
        page >= existing.totalPages &&
        existing.status !== "finished";

      const [row] = await db
        .update(schema.books)
        .set({
          currentPage: page,
          status: justFinished || (existing.totalPages != null && page >= existing.totalPages)
            ? "finished"
            : "reading",
          startedOn: existing.startedOn ?? args.today,
          finishedOn:
            existing.totalPages != null && page >= existing.totalPages
              ? (existing.finishedOn ?? args.today)
              : null,
          updatedAt: new Date(),
        })
        .where(eq(schema.books.id, args.bookId))
        .returning();
      if (!row) throw new Error("Could not log those pages.");

      if (delta !== 0) {
        await db.insert(schema.readingSessions).values({
          bookId: args.bookId,
          pages: delta,
          pageReached: page,
          loggedOn: args.today,
        });
      }
      ctx.invalidateQueries();
      return { book: await toBook(ctx, row), pagesLogged: delta, justFinished };
    },
  }),

  setGoal: defineAction({
    description: "Sets or clears the yearly reading goal (number of books to finish this year).",
    request: z.object({
      goal: z.number().int().min(1).max(1000).nullable(),
      year: z.number().int().min(2000).max(2100),
    }),
    response: z.object({ goal: z.number().nullable(), goalYear: z.number().nullable() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [existing] = await db
        .select()
        .from(schema.settings)
        .where(eq(schema.settings.id, 1));
      if (existing) {
        await db
          .update(schema.settings)
          .set({ yearlyGoal: args.goal, goalYear: args.goal == null ? null : args.year })
          .where(eq(schema.settings.id, 1));
      } else {
        await db.insert(schema.settings).values({
          id: 1,
          yearlyGoal: args.goal,
          goalYear: args.goal == null ? null : args.year,
        });
      }
      ctx.invalidateQueries();
      return { goal: args.goal, goalYear: args.goal == null ? null : args.year };
    },
  }),

  setTheme: defineAction({
    description:
      "Sets the artifact theme preference: light, dark, or system to follow the device or app setting.",
    request: z.object({
      theme: z.enum(["system", "light", "dark"]),
    }),
    response: z.object({ theme: z.enum(["system", "light", "dark"]) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [existing] = await db
        .select()
        .from(schema.settings)
        .where(eq(schema.settings.id, 1));
      if (existing) {
        await db
          .update(schema.settings)
          .set({ theme: args.theme })
          .where(eq(schema.settings.id, 1));
      } else {
        await db.insert(schema.settings).values({ id: 1, theme: args.theme });
      }
      ctx.invalidateQueries();
      return { theme: args.theme };
    },
  }),
} satisfies ActionsModule;
