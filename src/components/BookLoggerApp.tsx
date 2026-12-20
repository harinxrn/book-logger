"use client";

import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
BookCheck,
BookOpen,
BarChart3,
Bookmark,
Check,
Download,
Flame,
Library,
Monitor,
Moon,
Pencil,
Plus,
Quote,
Search,
Share2,
Star,
Sun,
Target,
Trash2,
Upload,
X,
} from "lucide-react";
import { api } from "@/lib/api";
import type { Book, Candidate, LibraryData, Status, ThemePref } from "@/lib/types";

type ShelfFilter = "all" | Status;
type SortKey = "recent" | "title" | "author" | "rating" | "progress";
type Tab = "home" | "shelves" | "stats";

const SHELVES: { key: ShelfFilter; label: string }[] = [
  { key: "all", label: "All books" },
  { key: "reading", label: "Reading" },
  { key: "want", label: "Want to read" },
  { key: "finished", label: "Finished" },
];

const STATUS_LABEL: Record<Status, string> = {
  want: "Want to read",
  reading: "Currently reading",
  finished: "Finished",
};

function todayLocal(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

async function fileToBase64(file: File): Promise<{ dataBase64: string; mimeType: string }> {
  const buffer = await file.arrayBuffer();
  let binary = "";
  const bytes = new Uint8Array(buffer);
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return { dataBase64: btoa(binary), mimeType: file.type };
}

function fmtDate(value: string | null): string {
  if (!value) return "";
  return new Date(`${value}T00:00:00`).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function progressPct(book: Book): number | null {
  if (!book.totalPages) return null;
  return Math.min(100, Math.round((book.currentPage / book.totalPages) * 100));
}

const CLOTH = ["#27503a", "#5b3a4e", "#33475e", "#8a4b21", "#4a5d23", "#7c3a26", "#2f5450", "#54426e"];
function clothFor(title: string): string {
  let hash = 0;
  for (let i = 0; i < title.length; i++) hash = (hash * 31 + title.charCodeAt(i)) >>> 0;
  return CLOTH[hash % CLOTH.length] ?? "#31513f";
}

function Cover({
  title,
  author,
  coverUrl,
  className = "",
  priority = false,
}: {
  title: string;
  author: string;
  coverUrl: string | null;
  className?: string;
  /** Above-the-fold cover (the currently-reading hero): load it first. */
  priority?: boolean;
}) {
  if (coverUrl) {
    return (
      <img
        src={coverUrl}
        alt={`Cover of ${title}`}
        className={`book-cover aspect-[2/3] w-full rounded-r-md rounded-l-[2px] object-cover ${className}`}
        loading={priority ? "eager" : "lazy"}
        fetchPriority={priority ? "high" : undefined}
        decoding="async"
      />
    );
  }
  return (
    <div
      aria-label={`Cover placeholder for ${title}`}
      role="img"
      className={`book-cover flex aspect-[2/3] w-full flex-col justify-between rounded-r-md rounded-l-[2px] p-3 pl-4 text-[#f2ead8] ${className}`}
      style={{ backgroundColor: clothFor(title) }}
    >
      <div className="border-t-2 border-[#d9a94f]/80 pt-2">
        <p className="font-serif text-base leading-snug font-semibold">{title}</p>
        {author && <p className="mt-1 text-xs tracking-wide opacity-80">{author}</p>}
      </div>
      <BookOpen size={18} className="opacity-70" aria-hidden />
    </div>
  );
}

function Stars({
  value,
  onChange,
  size = 16,
}: {
  value: number;
  onChange?: (rating: number) => void;
  size?: number;
}) {
  return (
    <div className="flex items-center gap-0.5" role={onChange ? "radiogroup" : undefined} aria-label={onChange ? "Your rating" : `Rated ${value} of 5`}>
      {[1, 2, 3, 4, 5].map((star) =>
        onChange ? (
          <button
            key={star}
            type="button"
            role="radio"
            aria-checked={value === star}
            aria-label={`Rate ${star} star${star > 1 ? "s" : ""}`}
            onClick={() => onChange(value === star ? 0 : star)}
            className="flex h-9 w-8 items-center justify-center"
          >
            <Star
              size={size + 4}
              className={star <= value ? "fill-[var(--brass)] text-[var(--brass)]" : "text-[var(--dim)]"}
              aria-hidden
            />
          </button>
        ) : (
          <Star
            key={star}
            size={size}
            className={star <= value ? "fill-[var(--brass)] text-[var(--brass)]" : "text-[var(--dim)] opacity-40"}
            aria-hidden
          />
        ),
      )}
    </div>
  );
}

function ProgressBar({ book }: { book: Book }) {
  const pct = progressPct(book);
  if (pct == null) {
    return book.currentPage > 0 ? (
      <p className="text-xs text-[var(--dim)]">Page {book.currentPage}</p>
    ) : null;
  }
  return (
    <div>
      <div
        className="h-1.5 overflow-hidden rounded-full bg-[var(--surface-2)]"
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={`${book.title} progress`}
      >
        <div className="h-full rounded-full bg-[var(--accent)]" style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-1 text-[11px] text-[var(--dim)]">
        Page {book.currentPage} of {book.totalPages} · {pct}%
      </p>
    </div>
  );
}

const THEME_CYCLE: { key: ThemePref; label: string; Icon: typeof Sun }[] = [
  { key: "light", label: "Light", Icon: Sun },
  { key: "dark", label: "Dark", Icon: Moon },
  { key: "system", label: "System", Icon: Monitor },
];

function ThemeToggle({
  value,
  saving,
  onChange,
}: {
  value: ThemePref;
  saving: boolean;
  onChange: (theme: ThemePref) => void;
}) {
  const index = THEME_CYCLE.findIndex((option) => option.key === value);
  const current = THEME_CYCLE[index] ?? { key: "system" as ThemePref, label: "System", Icon: Monitor };
  const next =
    THEME_CYCLE[(index + 1) % THEME_CYCLE.length] ??
    ({ key: "light", label: "Light", Icon: Sun } as const);
  const { Icon, label } = current;
  return (
    <button
      type="button"
      disabled={saving}
      onClick={() => onChange(next.key)}
      title={`Theme: ${label}. Tap for ${next.label}.`}
      aria-label={`Theme: ${label}. Tap to switch to ${next.label} theme.`}
      className="flex h-9 items-center gap-1 rounded-full px-2 text-[11px] font-medium text-[var(--dim)] opacity-80 transition-opacity hover:opacity-100 disabled:opacity-50"
    >
      <Icon size={15} aria-hidden />
      {label}
    </button>
  );
}

const LIBRARY_CACHE_KEY = "book-logger-library-cache-v1";

/** Last library snapshot from this device, shown instantly on reopen
 *  while the fresh copy loads behind it. Never trusted over the server:
 *  the query still refetches on every open and replaces it. */
function readLibraryCache(): LibraryData | undefined {
  try {
    const raw = window.localStorage.getItem(LIBRARY_CACHE_KEY);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as LibraryData;
    if (!Array.isArray(parsed.books) || !parsed.stats) return undefined;
    return parsed;
  } catch {
    return undefined;
  }
}

function LibrarySkeleton() {
  return (
    <div role="status" aria-label="Opening your shelves" className="animate-pulse pt-1">
      <div aria-hidden className="space-y-3">
        <div className="card-soft rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <div className="h-3 w-32 rounded-full bg-[var(--surface-2)]" />
          <div className="mt-3 flex gap-4">
            <div className="aspect-[2/3] w-24 shrink-0 rounded-r-md rounded-l-[2px] bg-[var(--surface-2)]" />
            <div className="min-w-0 flex-1 space-y-2.5 pt-1">
              <div className="h-6 w-4/5 rounded-full bg-[var(--surface-2)]" />
              <div className="h-4 w-2/5 rounded-full bg-[var(--surface-2)]" />
              <div className="h-2.5 w-full rounded-full bg-[var(--surface-2)]" />
              <div className="h-9 w-3/5 rounded-full bg-[var(--surface-2)]" />
            </div>
          </div>
        </div>
        <div className="h-28 rounded-3xl bg-[var(--shelf)] opacity-70" />
        <div className="grid grid-cols-3 gap-2">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-16 rounded-2xl border border-[var(--border)] bg-[var(--surface)]" />
          ))}
        </div>
      </div>
      <p className="mt-5 text-center font-serif text-lg text-[var(--dim)] italic">Opening your shelves…</p>
    </div>
  );
}

export function App() {
  const queryClient = useQueryClient();
  const today = todayLocal();
  const year = Number(today.slice(0, 4));

  const [cachedLibrary] = useState<LibraryData | undefined>(() => readLibraryCache());
  const library = useQuery({
    queryKey: ["library", today],
    queryFn: () => api.listLibrary({ today }),
    placeholderData: cachedLibrary,
  });

  // Keep the reopen snapshot current with every fresh server copy.
  useEffect(() => {
    if (!library.data || library.isPlaceholderData) return;
    try {
      window.localStorage.setItem(LIBRARY_CACHE_KEY, JSON.stringify(library.data));
    } catch {
      // Cache is only a speed-up; the server copy still loads normally.
    }
  }, [library.data, library.isPlaceholderData]);
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["library"] });

  const [shelf, setShelf] = useState<ShelfFilter>("all");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<SortKey>("recent");
  const [minRating, setMinRating] = useState(0);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Book | null>(null);
  const [notice, setNotice] = useState("");
  const [tab, setTab] = useState<Tab>("home");
  // Theme: the saved setting wins once loaded; the cached copy only
  // avoids a flash of the wrong theme while the library loads.
  const [cachedTheme] = useState<ThemePref | null>(() => {
    try {
      const saved = window.localStorage.getItem("book-logger-theme");
      return saved === "light" || saved === "dark" || saved === "system" ? saved : null;
    } catch {
      return null;
    }
  });
  const [themeOverride, setThemeOverride] = useState<ThemePref | null>(null);
  const theme: ThemePref = themeOverride ?? library.data?.theme ?? cachedTheme ?? "system";

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      window.localStorage.setItem("book-logger-theme", theme);
    } catch {
      // The saved setting still applies on the next load.
    }
  }, [theme]);

  const setTheme = useMutation({
    mutationFn: (next: ThemePref) => api.setTheme({ theme: next }),
    onSuccess: (data) => {
      setThemeOverride(data.theme);
    },
    onError: (error) => {
      setThemeOverride(null);
      setNotice(error.message);
    },
    onSettled: invalidate,
  });

  const chooseTheme = (next: ThemePref) => {
    if (next === theme) return;
    setThemeOverride(next);
    setTheme.mutate(next);
  };

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 4500);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const goTab = (next: Tab) => {
    setTab(next);
    window.scrollTo({ top: 0 });
  };

  const logProgress = useMutation({
    mutationFn: (args: { bookId: number; pageReached: number }) =>
      api.logProgress({ ...args, today }),
    onSuccess: (data) => {
      if (data.justFinished) setNotice(`Finished “${data.book.title}”. That one is on the done shelf.`);
      else if (data.pagesLogged > 0)
        setNotice(`${data.pagesLogged} page${data.pagesLogged === 1 ? "" : "s"} logged in “${data.book.title}”.`);
      else setNotice(`Progress saved for “${data.book.title}”.`);
    },
    onError: (error) => setNotice(error.message),
    onSettled: invalidate,
  });

  const books = useMemo(() => library.data?.books ?? [], [library.data]);
  const reading = books.filter((b) => b.status === "reading");
  const hero = reading[0] ?? null;
  const selected = books.find((b) => b.id === selectedId) ?? null;

  const counts: Record<ShelfFilter, number> = {
    all: books.length,
    reading: reading.length,
    want: books.filter((b) => b.status === "want").length,
    finished: books.filter((b) => b.status === "finished").length,
  };

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    const filtered = books.filter((book) => {
      if (shelf !== "all" && book.status !== shelf) return false;
      if (book.rating < minRating) return false;
      if (!term) return true;
      return (
        book.title.toLowerCase().includes(term) ||
        book.author.toLowerCase().includes(term) ||
        book.genre.toLowerCase().includes(term)
      );
    });
    const sorted = [...filtered];
    switch (sort) {
      case "title":
        sorted.sort((a, b) => a.title.localeCompare(b.title));
        break;
      case "author":
        sorted.sort((a, b) => a.author.localeCompare(b.author) || a.title.localeCompare(b.title));
        break;
      case "rating":
        sorted.sort((a, b) => b.rating - a.rating || a.title.localeCompare(b.title));
        break;
      case "progress":
        sorted.sort((a, b) => (progressPct(b) ?? -1) - (progressPct(a) ?? -1));
        break;
      default:
        break;
    }
    return sorted;
  }, [books, shelf, search, sort, minRating]);

  const openAdd = () => {
    setEditing(null);
    setFormOpen(true);
  };
  const openEdit = (book: Book) => {
    setEditing(book);
    setFormOpen(true);
  };

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <main className="mx-auto w-full max-w-5xl px-3 pt-3 pb-28 sm:px-6 sm:pt-5">
        {library.isPending && <LibrarySkeleton />}
        {library.error && (
          <div className="py-16 text-center">
            <p className="text-[var(--dim)]">Your library could not be loaded.</p>
            <button
              type="button"
              onClick={() => library.refetch()}
              className="mt-4 rounded-full bg-[var(--accent)] px-5 py-2 font-semibold text-[var(--on-accent)] shadow-md"
            >
              Try again
            </button>
          </div>
        )}

        {library.data && (
          <>
            <div className="-mt-1 mb-1 flex items-center justify-end gap-1">
              <ThemeToggle value={theme} saving={setTheme.isPending} onChange={chooseTheme} />
              {library.data.authEnabled && (
                <button
                  type="button"
                  onClick={async () => {
                    await fetch("/api/logout", { method: "POST" }).catch(() => undefined);
                    window.location.href = "/login";
                  }}
                  className="flex h-9 items-center rounded-full px-2 text-[11px] font-medium text-[var(--dim)] opacity-80 transition-opacity hover:opacity-100"
                >
                  Log out
                </button>
              )}
            </div>
            {!library.data.authEnabled && (
              <p className="mb-2 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-center text-xs text-[var(--dim)]">
                No login password is set, so anyone who can open this page can edit your books.
                Set APP_PASSWORD before deploying. See the README.
              </p>
            )}
            {books.length === 0 ? (
              <section className="pt-2 pb-4 text-center sm:pt-6">
                <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-[var(--surface-2)]">
                  <Library size={30} className="text-[var(--shelf)]" aria-hidden />
                </span>
                <h1 className="mt-4 font-serif text-3xl leading-tight font-semibold tracking-tight">
                  Your reading shelf
                  <br />
                  starts here.
                </h1>
                <p className="mx-auto mt-3 max-w-md text-[var(--dim)]">
                  Add the book you are reading, the ones you have finished, and the ones waiting
                  their turn. Covers, pages, ratings and notes, all in one place.
                </p>
                <button
                  type="button"
                  onClick={openAdd}
                  className="mt-5 inline-flex items-center gap-2 rounded-full bg-[var(--accent)] px-6 py-3 font-semibold text-[var(--on-accent)] shadow-[0_12px_28px_rgba(168,78,28,0.35)]"
                >
                  <Plus size={18} aria-hidden /> Add your first book
                </button>
              </section>
            ) : (
              <>
                {tab === "home" && (
                  <>
                {hero ? (
                  <HeroBook
                    key={`${hero.id}-${hero.currentPage}`}
                    book={hero}
                    alsoReading={reading.length - 1}
                    logging={logProgress.isPending}
                    onLog={(page) => logProgress.mutate({ bookId: hero.id, pageReached: page })}
                    onOpen={() => setSelectedId(hero.id)}
                  />
                ) : (
                  <section className="card-soft rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-4">
                    <h1 className="font-serif text-2xl font-semibold tracking-tight">Nothing on the nightstand</h1>
                    <p className="mt-1 text-sm text-[var(--dim)]">
                      {counts.want > 0
                        ? "Pick one from your Want to read shelf and start it, or add a new book."
                        : "Add a book and mark it as currently reading to track your pages."}
                    </p>
                  </section>
                )}

                <YearSummary
                  books={books}
                  data={library.data}
                  currentYear={year}
                  onViewStats={() => goTab("stats")}
                />

                <section aria-label="Your shelves" className="mt-3 grid grid-cols-3 gap-2">
                  {(["reading", "want", "finished"] as Status[]).map((key) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => {
                        setShelf(key);
                        goTab("shelves");
                      }}
                      aria-label={`Open ${STATUS_LABEL[key]} shelf, ${counts[key]} books`}
                      className="card-soft rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 text-left"
                    >
                      <span className="block font-serif text-xl leading-none font-semibold">{counts[key]}</span>
                      <span className="mt-1 block text-xs font-medium text-[var(--dim)]">{STATUS_LABEL[key]}</span>
                    </button>
                  ))}
                </section>
                  </>
                )}

                {tab === "stats" && (
                  <>
                <YearInBooks
                  books={books}
                  data={library.data}
                  currentYear={year}
                  onOpenBook={setSelectedId}
                  onNotice={setNotice}
                />

                <YearVsYear books={books} currentYear={year} />

                <StatsStrip
                  data={library.data}
                  year={year}
                  onNotice={setNotice}
                  invalidate={invalidate}
                />
                  </>
                )}

                {tab === "shelves" && (
                <section aria-label="Your books">
                  <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Shelves">
                    {SHELVES.map((item) => (
                      <button
                        key={item.key}
                        type="button"
                        role="tab"
                        aria-selected={shelf === item.key}
                        onClick={() => setShelf(item.key)}
                        className={`rounded-full px-3 py-1.5 text-[13px] font-semibold ${
                          shelf === item.key
                            ? "bg-[var(--shelf)] text-[#f0ead9] shadow-md"
                            : "border border-[var(--border)] bg-[var(--surface)] text-[var(--dim)]"
                        }`}
                      >
                        {item.label} · {counts[item.key]}
                      </button>
                    ))}
                  </div>

                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <label className="relative col-span-2">
                      <span className="sr-only">Search your books</span>
                      <Search
                        size={17}
                        className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[var(--dim)]"
                        aria-hidden
                      />
                      <input
                        type="search"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Search title, author, genre"
                        className="card-soft w-full rounded-full border border-[var(--border)] bg-[var(--surface)] py-2 pr-4 pl-10 text-sm"
                      />
                    </label>
                    <label className="flex items-center gap-1.5 text-[13px] text-[var(--dim)]">
                      Sort
                      <select
                        aria-label="Sort books"
                        value={sort}
                        onChange={(e) => setSort(e.target.value as SortKey)}
                        className="card-soft min-w-0 flex-1 rounded-full border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 font-medium text-[var(--text)]"
                      >
                        <option value="recent">Recent</option>
                        <option value="title">Title</option>
                        <option value="author">Author</option>
                        <option value="rating">Rating</option>
                        <option value="progress">Progress</option>
                      </select>
                    </label>
                    <label className="flex items-center gap-1.5 text-[13px] text-[var(--dim)]">
                      Rating
                      <select
                        aria-label="Minimum rating"
                        value={minRating}
                        onChange={(e) => setMinRating(Number(e.target.value))}
                        className="card-soft min-w-0 flex-1 rounded-full border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 font-medium text-[var(--text)]"
                      >
                        <option value={0}>Any</option>
                        <option value={3}>3 stars +</option>
                        <option value={4}>4 stars +</option>
                        <option value={5}>5 stars</option>
                      </select>
                    </label>
                  </div>

                  {visible.length === 0 ? (
                    <p className="py-10 text-center text-sm text-[var(--dim)]">
                      No books match. Try another shelf or clear the search.
                    </p>
                  ) : (
                    <ul className="mt-4 grid grid-cols-3 gap-x-3 gap-y-5 sm:grid-cols-4 sm:gap-x-4 lg:grid-cols-5">
                      {visible.map((book) => (
                        <li key={book.id}>
                          <button
                            type="button"
                            onClick={() => setSelectedId(book.id)}
                            aria-label={`Open ${book.title}`}
                            className="tile-cover block w-full text-left"
                          >
                            <Cover title={book.title} author={book.author} coverUrl={book.coverUrl} />
                            <span className="mt-2 line-clamp-2 block font-serif text-[15px] leading-snug font-semibold tracking-tight">
                              {book.title}
                            </span>
                            {book.author && (
                              <span className="block truncate text-xs text-[var(--dim)]">{book.author}</span>
                            )}
                          </button>
                          <div className="mt-1 space-y-1">
                            {shelf === "all" && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--surface-2)] px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap">
                                {book.status === "finished" ? (
                                  <BookCheck size={12} aria-hidden />
                                ) : book.status === "reading" ? (
                                  <BookOpen size={12} aria-hidden />
                                ) : (
                                  <Bookmark size={12} aria-hidden />
                                )}
                                {book.status === "reading" ? "Reading" : STATUS_LABEL[book.status]}
                              </span>
                            )}
                            {book.status === "reading" && <ProgressBar book={book} />}
                            {book.rating > 0 && <Stars value={book.rating} size={13} />}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
                )}
              </>
            )}
          </>
        )}

      </main>

      {notice && (
        <div
          role="status"
          className="fixed right-3 bottom-safe-offset-24 left-3 z-30 mx-auto flex max-w-md items-center gap-3 rounded-2xl bg-[var(--shelf)] px-4 py-3 text-sm font-medium text-[#f0ead9] shadow-xl"
        >
          <span className="min-w-0 flex-1">{notice}</span>
          <button
            type="button"
            onClick={() => setNotice("")}
            aria-label="Dismiss message"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/10"
          >
            <X size={15} aria-hidden />
          </button>
        </div>
      )}

      {library.data && books.length > 0 && (
        <nav
          aria-label="Book Logger sections"
          className="fixed right-3 bottom-safe-offset-3 left-3 z-30 mx-auto max-w-md"
        >
          <div className="card-soft grid grid-cols-4 gap-1 rounded-full border border-[var(--border)] bg-[var(--surface)]/95 p-1.5 backdrop-blur">
            {(
              [
                { key: "home", label: "Home", Icon: BookOpen },
                { key: "shelves", label: "Shelves", Icon: Library },
                { key: "stats", label: "Stats", Icon: BarChart3 },
              ] as { key: Tab; label: string; Icon: typeof BookOpen }[]
            ).map(({ key, label, Icon }) => (
              <button
                key={key}
                type="button"
                onClick={() => goTab(key)}
                aria-current={tab === key ? "page" : undefined}
                className={`flex min-h-11 flex-col items-center justify-center gap-0.5 rounded-full text-[11px] font-semibold ${
                  tab === key
                    ? "bg-[var(--shelf)] text-[#f0ead9]"
                    : "text-[var(--dim)]"
                }`}
              >
                <Icon size={19} aria-hidden />
                {label}
              </button>
            ))}
            <button
              type="button"
              onClick={openAdd}
              className="flex min-h-11 flex-col items-center justify-center gap-0.5 rounded-full bg-[var(--accent)] text-[11px] font-bold text-[var(--on-accent)] shadow-md"
            >
              <Plus size={19} aria-hidden />
              Add book
            </button>
          </div>
        </nav>
      )}

      {selected && (
        <BookDetail
          key={selected.id}
          book={selected}
          today={today}
          onClose={() => setSelectedId(null)}
          onEdit={() => openEdit(selected)}
          onNotice={setNotice}
          invalidate={invalidate}
          onLog={(page) => logProgress.mutate({ bookId: selected.id, pageReached: page })}
          logging={logProgress.isPending}
        />
      )}

      {formOpen && (
        <BookForm
          key={editing?.id ?? "new"}
          book={editing}
          today={today}
          onClose={() => setFormOpen(false)}
          onSaved={(message) => {
            setFormOpen(false);
            setNotice(message);
            invalidate();
          }}
        />
      )}
    </div>
  );
}

function HeroBook({
  book,
  alsoReading,
  logging,
  onLog,
  onOpen,
}: {
  book: Book;
  alsoReading: number;
  logging: boolean;
  onLog: (page: number) => void;
  onOpen: () => void;
}) {
  const [page, setPage] = useState(String(book.currentPage));
  const pct = progressPct(book);
  const parsed = Number(page);
  const valid = page.trim() !== "" && Number.isInteger(parsed) && parsed >= 0;

  return (
    <section aria-label="Currently reading">
      <div className="card-soft rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-6">
      <p className="flex items-center gap-2 text-[11px] font-bold tracking-[0.2em] text-[var(--clay)] uppercase">
        <span className="h-px w-7 bg-[var(--clay)]" aria-hidden />
        Currently reading
        {alsoReading > 0 && (
          <span className="text-[var(--dim)] normal-case"> · plus {alsoReading} more below</span>
        )}
      </p>
      <div className="mt-3 flex gap-4 sm:gap-6">
        <button
          type="button"
          onClick={onOpen}
          aria-label={`Open ${book.title}`}
          className="w-24 shrink-0 self-start sm:w-36"
        >
          <Cover title={book.title} author={book.author} coverUrl={book.coverUrl} priority />
        </button>
        <div className="min-w-0 flex-1">
          <h1 className="font-serif text-2xl leading-tight font-semibold tracking-tight sm:text-4xl">{book.title}</h1>
          {book.author && <p className="mt-0.5 text-sm text-[var(--dim)]">by {book.author}</p>}
          {book.startedOn && (
            <p className="mt-0.5 text-xs text-[var(--dim)]">Started {fmtDate(book.startedOn)}</p>
          )}
          <div className="mt-3 max-w-sm">
            <ProgressBar book={book} />
            {pct != null && book.totalPages != null && (
              <p className="mt-0.5 text-xs text-[var(--dim)]">
                {book.totalPages - book.currentPage} pages to go
              </p>
            )}
          </div>

        </div>
      </div>
          <div className="mt-3 flex items-center gap-2 border-t border-[var(--border)] pt-3">
            <label htmlFor="hero-page" className="shrink-0 text-sm font-medium">
              Page
            </label>
            <div className="flex min-w-0 flex-1 items-center gap-1.5">
              <input
                id="hero-page"
                type="number"
                inputMode="numeric"
                min={0}
                max={book.totalPages ?? undefined}
                value={page}
                onChange={(e) => setPage(e.target.value)}
                className="w-14 shrink-0 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-2 py-1.5 text-center font-semibold"
              />
              <button
                type="button"
                disabled={!valid || logging}
                onClick={() => onLog(parsed)}
                aria-label={`Log pages reached in ${book.title}`}
                className="shrink-0 rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-[var(--on-accent)] shadow-md disabled:opacity-50"
              >
                Log
              </button>
              {[10, 25].map((step) => (
                <button
                  key={step}
                  type="button"
                  disabled={logging}
                  onClick={() => onLog(book.currentPage + step)}
                  aria-label={`Log ${step} more pages in ${book.title}`}
                  className="shrink-0 rounded-full border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm font-semibold disabled:opacity-50"
                >
                  +{step}
                </button>
              ))}
            </div>
          </div>
      </div>
    </section>
  );
}

interface YearStats {
  finished: Book[];
  reading: Book[];
  pagesRead: number;
  avgLength: number | null;
  longest: Book | null;
  avgRating: number | null;
}

function yearStats(books: Book[], year: number): YearStats {
  const finished = books
    .filter((b) => b.status === "finished" && b.finishedOn?.startsWith(`${year}-`))
    .sort((a, b) => (b.finishedOn ?? "").localeCompare(a.finishedOn ?? ""));
  const reading = books.filter(
    (b) =>
      b.status === "reading" &&
      (b.startedOn ? b.startedOn.startsWith(`${year}-`) : year === new Date().getFullYear()),
  );
  const finishedPages = finished.reduce((sum, b) => sum + (b.totalPages ?? b.currentPage), 0);
  const readingPages = reading.reduce((sum, b) => sum + b.currentPage, 0);
  const lengths = finished
    .map((b) => b.totalPages)
    .filter((n): n is number => n != null && n > 0);
  const rated = finished.filter((b) => b.rating > 0);
  return {
    finished,
    reading,
    pagesRead: finishedPages + readingPages,
    avgLength: lengths.length
      ? Math.round(lengths.reduce((sum, n) => sum + n, 0) / lengths.length)
      : null,
    longest:
      finished
        .filter((b) => b.totalPages != null)
        .sort((a, b) => (b.totalPages ?? 0) - (a.totalPages ?? 0))[0] ?? null,
    avgRating: rated.length
      ? Math.round((rated.reduce((sum, b) => sum + b.rating, 0) / rated.length) * 10) / 10
      : null,
  };
}

function availableYears(books: Book[], currentYear: number): number[] {
  const years = new Set<number>([currentYear, currentYear - 1]);
  for (const book of books) {
    for (const date of [book.startedOn, book.finishedOn]) {
      if (date) years.add(Number(date.slice(0, 4)));
    }
  }
  return [...years].filter((y) => Number.isInteger(y) && y > 1900).sort((a, b) => b - a);
}

function useCountUp(target: number): number {
  const [value, setValue] = useState(target);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setValue(target);
      return;
    }
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / 900);
      setValue(Math.round(target * (1 - Math.pow(1 - t, 3))));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target]);
  return value;
}

function loadCoverImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    const timer = window.setTimeout(() => resolve(null), 6000);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = url;
  });
}

function roundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines;
}

async function renderTilePng(
  stats: YearStats,
  year: number,
  goal: number | null,
): Promise<Blob> {
  await document.fonts.ready.catch(() => undefined);
  const W = 1080;
  const H = 1350;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not create the image on this device.");

  const serif = "Newsreader, Georgia, 'Times New Roman', serif";
  const sans = "'Hanken Grotesk', system-ui, -apple-system, 'Segoe UI', sans-serif";
  const cream = "#f0ead9";
  const sage = "#b9c8bb";
  const brass = "#d9a94f";
  const pad = 84;

  const bgGradient = ctx.createLinearGradient(0, 0, W * 0.4, H);
  bgGradient.addColorStop(0, "#27503a");
  bgGradient.addColorStop(0.52, "#1e3d2c");
  bgGradient.addColorStop(1, "#152c20");
  ctx.fillStyle = bgGradient;
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = "rgba(217, 169, 79, 0.5)";
  ctx.lineWidth = 2;
  roundedRect(ctx, 36, 36, W - 72, H - 72, 36);
  ctx.stroke();

  ctx.fillStyle = sage;
  ctx.font = `600 34px ${sans}`;
  ctx.fillText(`M Y   ${year}   I N   B O O K S`, pad, 150);
  ctx.fillStyle = "#c96a35";
  ctx.fillRect(pad, 172, 72, 5);

  ctx.fillStyle = cream;
  ctx.font = `500 185px ${serif}`;
  ctx.fillText(stats.pagesRead.toLocaleString("en-IN"), pad - 6, 372);
  ctx.fillText(String(stats.finished.length), 640, 372);

  ctx.fillStyle = sage;
  ctx.font = `400 40px ${sans}`;
  ctx.fillText("pages read", pad, 434);
  ctx.fillText("books finished", 644, 434);

  ctx.fillStyle = cream;
  ctx.font = `500 112px ${serif}`;
  ctx.fillText(stats.avgLength != null ? String(stats.avgLength) : "–", pad - 4, 596);
  ctx.fillStyle = sage;
  ctx.font = `400 38px ${sans}`;
  ctx.fillText("avg. pages a book", pad, 652);

  if (goal != null) {
    ctx.fillStyle = cream;
    ctx.font = `500 112px ${serif}`;
    ctx.fillText(`${stats.finished.length}/${goal}`, 640, 596);
    ctx.fillStyle = sage;
    ctx.font = `400 38px ${sans}`;
    ctx.fillText(`${year} goal`, 644, 652);
  } else if (stats.avgRating != null) {
    ctx.fillStyle = cream;
    ctx.font = `500 112px ${serif}`;
    ctx.fillText(stats.avgRating.toFixed(1), 640, 596);
    ctx.fillStyle = sage;
    ctx.font = `400 38px ${sans}`;
    ctx.fillText("avg. rating", 644, 652);
  }

  let cursorY = 748;
  ctx.fillStyle = cream;
  ctx.font = `400 44px ${serif}`;
  const longestLine = stats.longest
    ? `Longest: ${stats.longest.title} · ${stats.longest.totalPages} pp`
    : stats.reading[0]
      ? `Now reading: ${stats.reading[0].title}`
      : `The ${year} shelf is ready for its first book.`;
  for (const line of wrapText(ctx, longestLine, W - pad * 2).slice(0, 2)) {
    ctx.fillText(line, pad, cursorY);
    cursorY += 56;
  }

  const strip = stats.finished.length > 0 ? stats.finished : stats.reading;
  const shown = strip.slice(0, 4);
  const coverW = 198;
  const coverH = 297;
  const gap = 24;
  const coverY = 900;
  if (strip.length > 0) {
    ctx.fillStyle = sage;
    ctx.font = `600 28px ${sans}`;
    ctx.fillText(
      stats.finished.length > 0 ? "F I N I S H E D" : "C U R R E N T L Y   R E A D I N G",
      pad,
      coverY - 28,
    );
  }
  for (let i = 0; i < shown.length; i++) {
    const book = shown[i];
    if (!book) continue;
    const x = pad + i * (coverW + gap);
    const img = book.coverUrl ? await loadCoverImage(book.coverUrl) : null;
    ctx.save();
    roundedRect(ctx, x, coverY, coverW, coverH, 10);
    ctx.clip();
    if (img) {
      const scale = Math.max(coverW / img.naturalWidth, coverH / img.naturalHeight);
      const dw = img.naturalWidth * scale;
      const dh = img.naturalHeight * scale;
      ctx.drawImage(img, x + (coverW - dw) / 2, coverY + (coverH - dh) / 2, dw, dh);
    } else {
      ctx.fillStyle = clothFor(book.title);
      ctx.fillRect(x, coverY, coverW, coverH);
      ctx.fillStyle = brass;
      ctx.fillRect(x + 18, coverY + 22, coverW - 36, 3);
      ctx.fillStyle = cream;
      ctx.font = `600 30px ${serif}`;
      let ty = coverY + 72;
      for (const line of wrapText(ctx, book.title, coverW - 36).slice(0, 5)) {
        ctx.fillText(line, x + 18, ty);
        ty += 38;
      }
      if (book.author) {
        ctx.fillStyle = sage;
        ctx.font = `400 24px ${sans}`;
        ctx.fillText(book.author.slice(0, 22), x + 18, coverY + coverH - 24);
      }
    }
    ctx.restore();
  }
  if (strip.length > shown.length) {
    const x = pad + shown.length * (coverW + gap);
    if (x + coverW <= W - pad + 1) {
      ctx.fillStyle = "rgba(240, 234, 217, 0.12)";
      roundedRect(ctx, x, coverY, coverW, coverH, 10);
      ctx.fill();
      ctx.fillStyle = cream;
      ctx.font = `500 64px ${serif}`;
      ctx.textAlign = "center";
      ctx.fillText(`+${strip.length - shown.length}`, x + coverW / 2, coverY + coverH / 2 + 22);
      ctx.textAlign = "left";
    }
  }

  ctx.fillStyle = sage;
  ctx.font = `400 30px ${sans}`;
  ctx.fillText("Book Logger", pad, H - 72);

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Could not create the PNG."))),
      "image/png",
    );
  });
}

function YearSummary({
  books,
  data,
  currentYear,
  onViewStats,
}: {
  books: Book[];
  data: LibraryData;
  currentYear: number;
  onViewStats: () => void;
}) {
  const stats = useMemo(() => yearStats(books, currentYear), [books, currentYear]);
  const goal = data.goalYear === currentYear ? data.goal : null;
  return (
    <section aria-label={`My ${currentYear} in books summary`} className="mt-3">
      <button
        type="button"
        onClick={onViewStats}
        aria-label={`Open your ${currentYear} reading stats, share tile and year comparison`}
        className="year-tile block w-full rounded-3xl p-4 text-left text-[#f0ead9] sm:p-5"
      >
        <span className="flex items-center justify-between gap-3">
          <span className="flex items-center gap-2 text-[11px] font-bold tracking-[0.26em] text-[#c3d0c0]">
            <span className="h-[3px] w-6 rounded-full bg-[#c96a35]" aria-hidden />
            MY {currentYear} IN BOOKS
          </span>
          <span className="inline-flex items-center gap-1 text-xs text-[#b9c8bb]">
            <Flame size={13} className={data.stats.streakDays > 0 ? "text-[#e08a63]" : ""} aria-hidden />
            {data.stats.streakDays} day streak
          </span>
        </span>
        <span className="mt-3 grid grid-cols-3 gap-3">
          <span>
            <span className="block font-serif text-3xl leading-none font-medium tabular-nums">
              {stats.pagesRead.toLocaleString("en-IN")}
            </span>
            <span className="mt-1 block text-xs text-[#c3d0c0]">pages read</span>
          </span>
          <span>
            <span className="block font-serif text-3xl leading-none font-medium tabular-nums">
              {stats.finished.length}
              {goal != null && <span className="text-lg text-[#b9c8bb]"> / {goal}</span>}
            </span>
            <span className="mt-1 block text-xs text-[#c3d0c0]">
              {goal != null ? "books, goal" : "books finished"}
            </span>
          </span>
          <span>
            <span className="block font-serif text-3xl leading-none font-medium tabular-nums">
              {data.stats.pagesThisWeek}
            </span>
            <span className="mt-1 block text-xs text-[#c3d0c0]">pages, last 7 days</span>
          </span>
        </span>
        <span className="mt-3 flex items-center justify-between gap-3 border-t border-white/15 pt-2.5 text-[13px] text-[#c3d0c0]">
          <span className="min-w-0 truncate">
            {stats.longest
              ? `Longest: ${stats.longest.title} · ${stats.longest.totalPages} pp`
              : stats.reading[0]
                ? `Now reading: ${stats.reading[0].title}`
                : "Your first finish starts the story."}
          </span>
          <span className="shrink-0 font-semibold text-[#f0ead9]">Stats and share</span>
        </span>
      </button>
    </section>
  );
}

function YearInBooks({
  books,
  data,
  currentYear,
  onOpenBook,
  onNotice,
}: {
  books: Book[];
  data: LibraryData;
  currentYear: number;
  onOpenBook: (id: number) => void;
  onNotice: (message: string) => void;
}) {
  const years = useMemo(() => availableYears(books, currentYear), [books, currentYear]);
  const [tileYear, setTileYear] = useState(currentYear);
  const [busy, setBusy] = useState<"share" | "download" | null>(null);
  const stats = useMemo(() => yearStats(books, tileYear), [books, tileYear]);
  const goal = tileYear === currentYear && data.goalYear === currentYear ? data.goal : null;
  const pagesShown = useCountUp(stats.pagesRead);
  const booksShown = useCountUp(stats.finished.length);
  const strip = stats.finished.length > 0 ? stats.finished : stats.reading;
  const shownCovers = strip.slice(0, 8);
  const nearestFinish = stats.reading
    .filter((b) => b.totalPages != null)
    .sort((a, b) => (a.totalPages ?? 0) - a.currentPage - ((b.totalPages ?? 0) - b.currentPage))[0];

  const makePng = async () => renderTilePng(stats, tileYear, goal);

  const download = async () => {
    setBusy("download");
    try {
      const blob = await makePng();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `my-${tileYear}-in-books.png`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      onNotice(`Your ${tileYear} in Books tile downloaded as a PNG.`);
    } catch (error) {
      onNotice(error instanceof Error ? error.message : "The PNG could not be created.");
    } finally {
      setBusy(null);
    }
  };

  const share = async () => {
    setBusy("share");
    try {
      const blob = await makePng();
      const file = new File([blob], `my-${tileYear}-in-books.png`, { type: "image/png" });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: `My ${tileYear} in Books`,
          text: `${stats.pagesRead.toLocaleString("en-IN")} pages, ${stats.finished.length} books finished in ${tileYear}.`,
        });
      } else {
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = file.name;
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 4000);
        onNotice("Sharing is not available here, so the tile was downloaded as a PNG instead.");
      }
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) {
        onNotice("The tile could not be shared. Try Download PNG instead.");
      }
    } finally {
      setBusy(null);
    }
  };

  return (
    <section aria-label={`My ${tileYear} in books`}>
      <div className="year-tile rounded-3xl p-5 text-[#f0ead9] sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="flex items-center gap-3 text-xs font-bold tracking-[0.3em] text-[#c3d0c0] sm:text-sm">
            <span className="h-[3px] w-8 rounded-full bg-[#c96a35]" aria-hidden />
            MY {tileYear} IN BOOKS
          </p>
          <label className="flex items-center gap-2 text-sm text-[#b9c8bb]">
            Year
            <select
              aria-label="Year for the stats tile"
              value={tileYear}
              onChange={(e) => setTileYear(Number(e.target.value))}
              className="rounded-full border border-white/25 bg-white/10 px-3 font-semibold text-[#f0ead9] [&>option]:text-[#26302a]"
            >
              {years.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-x-5 gap-y-5">
          <div>
            <p className="font-serif text-5xl leading-none font-medium tracking-tight tabular-nums sm:text-7xl">
              {pagesShown.toLocaleString("en-IN")}
            </p>
            <p className="mt-1.5 text-sm font-medium text-[#c3d0c0]">pages read</p>
          </div>
          <div>
            <p className="font-serif text-5xl leading-none font-medium tracking-tight tabular-nums sm:text-7xl">
              {booksShown}
            </p>
            <p className="mt-1.5 text-sm font-medium text-[#c3d0c0]">books finished</p>
          </div>
          <div>
            <p className="font-serif text-3xl leading-none font-medium tabular-nums sm:text-4xl">
              {stats.avgLength != null ? stats.avgLength : "–"}
            </p>
            <p className="mt-1.5 text-sm font-medium text-[#c3d0c0]">avg. pages a book</p>
          </div>
          <div>
            {goal != null ? (
              <>
                <p className="font-serif text-3xl leading-none font-medium tabular-nums sm:text-4xl">
                  {stats.finished.length}
                  <span className="text-2xl text-[#b9c8bb] sm:text-3xl"> / {goal}</span>
                </p>
                <p className="mt-2 text-[#b9c8bb]">{tileYear} goal</p>
                <div
                  className="mt-3 h-1.5 max-w-44 overflow-hidden rounded-full bg-white/15"
                  role="progressbar"
                  aria-valuenow={Math.min(100, Math.round((stats.finished.length / goal) * 100))}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={`${tileYear} reading goal progress`}
                >
                  <div
                    className="h-full rounded-full bg-[#d9a94f]"
                    style={{ width: `${Math.min(100, (stats.finished.length / goal) * 100)}%` }}
                  />
                </div>
              </>
            ) : stats.avgRating != null ? (
              <>
                <p className="flex items-center gap-2 font-serif text-3xl leading-none font-medium tabular-nums sm:text-4xl">
                  {stats.avgRating.toFixed(1)}
                  <Star size={26} className="fill-[var(--brass)] text-[var(--brass)]" aria-hidden />
                </p>
                <p className="mt-2 text-[#b9c8bb]">avg. rating</p>
              </>
            ) : (
              <>
                <p className="font-serif text-3xl leading-none font-medium tabular-nums sm:text-4xl">
                  {strip.length}
                </p>
                <p className="mt-2 text-[#b9c8bb]">
                  {stats.finished.length > 0 ? "on the finished shelf" : "on the nightstand"}
                </p>
              </>
            )}
          </div>
        </div>

        <p className="mt-5 font-serif text-base sm:text-lg">
          {stats.longest ? (
            <>
              Longest: {stats.longest.title}{" "}
              <span className="text-[#b9c8bb]">· {stats.longest.totalPages} pp</span>
            </>
          ) : nearestFinish && nearestFinish.totalPages != null ? (
            <>
              First finish in reach: {nearestFinish.title}{" "}
              <span className="text-[#b9c8bb]">
                · {nearestFinish.totalPages - nearestFinish.currentPage} pages to go
              </span>
            </>
          ) : stats.reading[0] ? (
            <>Now reading: {stats.reading[0].title}</>
          ) : (
            <>The {tileYear} shelf is ready for its first book.</>
          )}
        </p>

        {shownCovers.length > 0 && (
          <>
            <ul className="mt-4 flex items-end" aria-label={stats.finished.length > 0 ? `Books finished in ${tileYear}` : "Currently reading"}>
              {shownCovers.map((book, index) => (
                <li
                  key={book.id}
                  className={`w-[17%] max-w-20 shrink-0 ${index > 0 ? "-ml-2 sm:-ml-1" : ""}`}
                  style={{ transform: `rotate(${index % 2 === 0 ? -1.6 : 1.6}deg)`, zIndex: index }}
                >
                  <button
                    type="button"
                    onClick={() => onOpenBook(book.id)}
                    aria-label={`Open ${book.title}`}
                    className="tile-cover block w-full"
                  >
                    <Cover title={book.title} author={book.author} coverUrl={book.coverUrl} />
                  </button>
                </li>
              ))}
              {strip.length > shownCovers.length && (
                <li className="-ml-2 w-[17%] max-w-20 shrink-0 sm:-ml-1" style={{ zIndex: shownCovers.length }}>
                  <div className="flex aspect-[2/3] w-full items-center justify-center rounded-r-md rounded-l-[2px] bg-white/10 font-serif text-2xl">
                    +{strip.length - shownCovers.length}
                  </div>
                </li>
              )}
            </ul>
            <p className="mt-2 text-xs text-[#b9c8bb]">
              {stats.finished.length > 0
                ? "Tap a cover to open that book."
                : "Currently reading. Finish it and this strip becomes your trophy shelf."}
            </p>
          </>
        )}

        {tileYear === currentYear && (
          <div className="mt-4 flex flex-wrap gap-x-5 gap-y-1.5 border-t border-white/15 pt-3 text-[13px] text-[#b9c8bb]">
            <span className="inline-flex items-center gap-1.5">
              <Flame size={16} className={data.stats.streakDays > 0 ? "text-[#e08a63]" : ""} aria-hidden />
              {data.stats.streakDays} day streak
            </span>
            <span>{data.stats.pagesThisWeek} pages in the last 7 days</span>
            {stats.avgRating != null && goal != null && <span>{stats.avgRating.toFixed(1)} avg. rating</span>}
          </div>
        )}
      </div>

      <div className="mt-3 flex gap-2">
        <button
          type="button"
          onClick={share}
          disabled={busy != null}
          className="inline-flex flex-1 items-center justify-center gap-2 rounded-full bg-[var(--accent)] px-5 py-3 text-sm font-semibold text-[var(--on-accent)] shadow-[0_12px_28px_rgba(168,78,28,0.35)] disabled:opacity-60 sm:flex-none"
        >
          <Share2 size={18} aria-hidden />
          {busy === "share" ? "Preparing tile…" : "Share tile"}
        </button>
        <button
          type="button"
          onClick={download}
          disabled={busy != null}
          className="card-soft inline-flex flex-1 items-center justify-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface)] px-5 py-3 text-sm font-semibold disabled:opacity-60 sm:flex-none"
        >
          <Download size={18} aria-hidden />
          {busy === "download" ? "Preparing PNG…" : "Download PNG"}
        </button>
      </div>
      <p className="mt-1.5 text-xs text-[var(--dim)]">
        Portrait card with your numbers and covers, sized for sharing.
      </p>
    </section>
  );
}

function YearVsYear({ books, currentYear }: { books: Book[]; currentYear: number }) {
  const years = useMemo(() => availableYears(books, currentYear), [books, currentYear]);
  const [yearA, setYearA] = useState(currentYear);
  const [yearB, setYearB] = useState(currentYear - 1);
  const a = useMemo(() => yearStats(books, yearA), [books, yearA]);
  const b = useMemo(() => yearStats(books, yearB), [books, yearB]);
  const maxPages = Math.max(1, a.pagesRead, b.pagesRead);
  const pageDiff = a.pagesRead - b.pagesRead;
  const bookDiff = a.finished.length - b.finished.length;

  const column = (year: number, stats: YearStats, barColor: string) => (
    <div className="min-w-0 p-4 sm:p-5">
      <p className="text-sm font-bold tracking-[0.18em] text-[var(--dim)]">{year}</p>
      <p className="mt-2 font-serif text-3xl leading-none font-medium tracking-tight tabular-nums sm:text-4xl">
        {stats.pagesRead.toLocaleString("en-IN")}
      </p>
      <p className="mt-1.5 text-sm text-[var(--dim)]">pages read</p>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-[var(--surface-2)]" aria-hidden>
        <div
          className="h-full rounded-full transition-[width] duration-500"
          style={{
            width: `${Math.round((stats.pagesRead / maxPages) * 100)}%`,
            backgroundColor: barColor,
          }}
        />
      </div>
      <dl className="mt-4 space-y-2 text-[13px]">
        <div className="flex items-baseline justify-between gap-3">
          <dt className="text-[var(--dim)]">Books finished</dt>
          <dd className="font-serif text-lg font-semibold tabular-nums">{stats.finished.length}</dd>
        </div>
        <div className="flex items-baseline justify-between gap-3">
          <dt className="text-[var(--dim)]">Avg. length</dt>
          <dd className="font-serif text-lg font-semibold tabular-nums">
            {stats.avgLength != null ? `${stats.avgLength} pp` : "None yet"}
          </dd>
        </div>
        <div>
          <dt className="text-[var(--dim)]">Longest</dt>
          <dd className="mt-0.5 leading-snug font-medium">
            {stats.longest ? (
              <>
                {stats.longest.title}{" "}
                <span className="text-[var(--dim)]">({stats.longest.totalPages} pp)</span>
              </>
            ) : (
              <span className="text-[var(--dim)]">No books finished in {year} yet.</span>
            )}
          </dd>
        </div>
        {stats.avgRating != null && (
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-[var(--dim)]">Avg. rating</dt>
            <dd className="font-serif text-lg font-semibold tabular-nums">{stats.avgRating.toFixed(1)}</dd>
          </div>
        )}
      </dl>
    </div>
  );

  return (
    <section aria-label="Year versus year" className="card-soft mt-3 overflow-hidden rounded-3xl border border-[var(--border)] bg-[var(--surface)]">
      <div className="flex flex-wrap items-center justify-between gap-2 bg-[var(--surface-2)] px-4 py-3 sm:px-5">
        <h2 className="font-serif text-xl font-semibold tracking-tight">Year vs. year</h2>
        <div className="flex items-center gap-2">
          <label className="sr-only" htmlFor="compare-year-a">First year to compare</label>
          <select
            id="compare-year-a"
            value={yearA}
            onChange={(e) => setYearA(Number(e.target.value))}
            className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 font-semibold shadow-sm"
          >
            {years.map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>
          <span className="text-sm text-[var(--dim)]">vs</span>
          <label className="sr-only" htmlFor="compare-year-b">Second year to compare</label>
          <select
            id="compare-year-b"
            value={yearB}
            onChange={(e) => setYearB(Number(e.target.value))}
            className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 font-semibold shadow-sm"
          >
            {years.map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>
        </div>
      </div>
      <div className="grid grid-cols-2 divide-x divide-[var(--border)]">
        {column(yearA, a, "var(--accent)")}
        {column(yearB, b, "#7d927f")}
      </div>
      <p className="border-t border-[var(--border)] px-4 py-3 text-sm sm:px-5 [&_strong]:text-[var(--clay)]" role="status">
        {yearA === yearB ? (
          <>Pick two different years to compare them.</>
        ) : a.pagesRead === 0 && b.pagesRead === 0 ? (
          <>No pages logged in either year yet. Your first finish starts the story.</>
        ) : pageDiff === 0 ? (
          <>
            Dead even: <strong>{a.pagesRead.toLocaleString("en-IN")} pages</strong> in both {yearA} and {yearB}
            {bookDiff !== 0 && (
              <>, with {Math.abs(bookDiff)} {bookDiff > 0 ? "more" : "fewer"} book{Math.abs(bookDiff) === 1 ? "" : "s"} finished in {yearA}</>
            )}
            .
          </>
        ) : (
          <>
            In {yearA} you read{" "}
            <strong>
              {Math.abs(pageDiff).toLocaleString("en-IN")} {pageDiff > 0 ? "more" : "fewer"} pages
            </strong>{" "}
            than in {yearB}
            {bookDiff !== 0 && (
              <>
                {" "}({bookDiff > 0 ? "+" : ""}
                {bookDiff} book{Math.abs(bookDiff) === 1 ? "" : "s"})
              </>
            )}
            .
          </>
        )}
      </p>
    </section>
  );
}

function StatsStrip({
  data,
  year,
  onNotice,
  invalidate,
}: {
  data: LibraryData;
  year: number;
  onNotice: (message: string) => void;
  invalidate: () => void;
}) {
  const { stats } = data;
  const goal = data.goalYear === year ? data.goal : null;
  const [goalOpen, setGoalOpen] = useState(false);
  const [goalInput, setGoalInput] = useState(goal ? String(goal) : "");

  const setGoal = useMutation({
    mutationFn: (value: number | null) => api.setGoal({ goal: value, year }),
    onSuccess: (result) => {
      setGoalOpen(false);
      onNotice(
        result.goal
          ? `Goal set: finish ${result.goal} book${result.goal === 1 ? "" : "s"} in ${year}.`
          : "Yearly goal cleared.",
      );
    },
    onError: (error) => onNotice(error.message),
    onSettled: invalidate,
  });

  const maxActivity = Math.max(1, ...stats.activity.map((d) => d.pages));

  return (
    <section aria-label="Reading stats" className="card-soft mt-3 rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5">
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <div>
          <p className="font-serif text-2xl font-semibold tracking-tight">
            {stats.finishedThisYear}
            {goal != null && <span className="text-lg text-[var(--dim)]"> / {goal}</span>}
          </p>
          <p className="mt-0.5 text-sm text-[var(--dim)]">books finished in {year}</p>
          {goal != null && (
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[var(--surface-2)]">
              <div
                className="h-full rounded-full bg-[var(--accent)]"
                style={{ width: `${Math.min(100, (stats.finishedThisYear / goal) * 100)}%` }}
              />
            </div>
          )}
          <button
            type="button"
            onClick={() => {
              setGoalInput(goal ? String(goal) : "");
              setGoalOpen((open) => !open);
            }}
            className="mt-1.5 inline-flex items-center gap-1 text-sm font-semibold text-[var(--clay)]"
          >
            <Target size={14} aria-hidden />
            {goal != null ? "Change goal" : `Set a ${year} goal`}
          </button>
        </div>
        <div>
          <p className="font-serif text-2xl font-semibold tracking-tight">{stats.totalPagesRead.toLocaleString("en-IN")}</p>
          <p className="mt-0.5 text-sm text-[var(--dim)]">total pages read</p>
        </div>
        <div>
          <p className="font-serif text-2xl font-semibold tracking-tight">{stats.pagesThisWeek}</p>
          <p className="mt-0.5 text-sm text-[var(--dim)]">pages in the last 7 days</p>
        </div>
        <div>
          <p className="flex items-center gap-1.5 font-serif text-2xl font-semibold tracking-tight">
            {stats.streakDays}
            {stats.streakDays > 0 && <Flame size={22} className="text-[var(--clay)]" aria-hidden />}
          </p>
          <p className="mt-0.5 text-sm text-[var(--dim)]">
            day reading streak{stats.streakDays === 0 ? " · log pages to start one" : ""}
          </p>
        </div>
      </div>

      {goalOpen && (
        <form
          className="mt-4 flex flex-wrap items-end gap-2 border-t border-[var(--border)] pt-4"
          onSubmit={(e) => {
            e.preventDefault();
            const value = Number(goalInput);
            if (Number.isInteger(value) && value >= 1) setGoal.mutate(value);
          }}
        >
          <label className="text-sm">
            <span className="mb-1 block font-medium">Books to finish in {year}</span>
            <input
              inputMode="numeric"
              value={goalInput}
              onChange={(e) => setGoalInput(e.target.value)}
              aria-label={`Books to finish in ${year}`}
              className="w-28 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 font-semibold"
            />
          </label>
          <button
            type="submit"
            disabled={setGoal.isPending}
            className="rounded-full bg-[var(--accent)] px-6 py-2.5 font-semibold text-[var(--on-accent)] shadow-md disabled:opacity-50"
          >
            Save goal
          </button>
          {goal != null && (
            <button
              type="button"
              disabled={setGoal.isPending}
              onClick={() => setGoal.mutate(null)}
              className="rounded-full border border-[var(--border)] bg-[var(--bg)] px-4 py-2.5 font-semibold"
            >
              Clear goal
            </button>
          )}
        </form>
      )}

      <div className="mt-4 border-t border-[var(--border)] pt-3">
        <p className="text-sm text-[var(--dim)]">Pages per day, last 14 days</p>
        <div className="mt-2 flex h-12 items-end gap-1.5" aria-hidden>
          {stats.activity.map((day, index) => (
            <div
              key={day.date}
              title={`${fmtDate(day.date)}: ${day.pages} pages`}
              className={`flex-1 rounded-t-md ${
                day.pages > 0
                  ? index === stats.activity.length - 1
                    ? "bg-[var(--shelf)]"
                    : "bg-[var(--accent)]"
                  : "bg-[var(--surface-2)]"
              }`}
              style={{ height: `${Math.max(6, (day.pages / maxActivity) * 100)}%` }}
            />
          ))}
        </div>
        <p className="sr-only">
          {stats.activity.map((d) => `${fmtDate(d.date)}: ${d.pages} pages`).join(", ")}
        </p>
      </div>
    </section>
  );
}

function BookDetail({
  book,
  today,
  onClose,
  onEdit,
  onNotice,
  invalidate,
  onLog,
  logging,
}: {
  book: Book;
  today: string;
  onClose: () => void;
  onEdit: () => void;
  onNotice: (message: string) => void;
  invalidate: () => void;
  onLog: (page: number) => void;
  logging: boolean;
}) {
  const [page, setPage] = useState(String(book.currentPage));
  const [confirmDelete, setConfirmDelete] = useState(false);

  const update = useMutation({
    mutationFn: (patch: Partial<Book>) =>
      api.updateBook({
        id: book.id,
        title: patch.title ?? book.title,
        author: patch.author ?? book.author,
        status: patch.status ?? book.status,
        totalPages: patch.totalPages !== undefined ? patch.totalPages : book.totalPages,
        currentPage: patch.currentPage ?? book.currentPage,
        rating: patch.rating ?? book.rating,
        genre: patch.genre ?? book.genre,
        notes: patch.notes ?? book.notes,
        quote: patch.quote ?? book.quote,
        startedOn: patch.startedOn !== undefined ? patch.startedOn : book.startedOn,
        finishedOn: patch.finishedOn !== undefined ? patch.finishedOn : book.finishedOn,
        coverId: null,
        coverUpload: null,
        removeCover: false,
      }),
    onError: (error) => onNotice(error.message),
    onSettled: invalidate,
  });

  const remove = useMutation({
    mutationFn: () => api.deleteBook({ id: book.id }),
    onSuccess: () => {
      onNotice(`“${book.title}” removed from your library.`);
      onClose();
    },
    onError: (error) => onNotice(error.message),
    onSettled: invalidate,
  });

  const moveShelf = (status: Status) => {
    if (status === book.status) return;
    update.mutate(
      {
        status,
        startedOn: status !== "want" && !book.startedOn ? today : book.startedOn,
        finishedOn: status === "finished" ? (book.finishedOn ?? today) : null,
        currentPage:
          status === "finished" && book.totalPages ? book.totalPages : book.currentPage,
      },
      {
        onSuccess: () =>
          onNotice(
            status === "finished"
              ? `“${book.title}” marked finished.`
              : status === "reading"
                ? `Started “${book.title}”. Happy reading.`
                : `“${book.title}” moved to Want to read.`,
          ),
      },
    );
  };

  const parsed = Number(page);
  const validPage = page.trim() !== "" && Number.isInteger(parsed) && parsed >= 0;

  return (
    <div className="fixed inset-0 z-40 flex items-end bg-[#20180e]/60 backdrop-blur-[2px] sm:items-center sm:justify-center" role="dialog" aria-modal="true" aria-label={book.title}>
      <div className="max-h-[92vh] w-full overflow-y-auto rounded-t-3xl border border-[var(--border)] bg-[var(--surface)] p-4 pb-safe shadow-2xl sm:max-w-lg sm:rounded-3xl sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <span className="rounded-full bg-[var(--surface-2)] px-3 py-1.5 text-xs font-bold tracking-wide uppercase">
            {STATUS_LABEL[book.status]}
          </span>
          <button type="button" onClick={onClose} aria-label="Close book details" className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--surface-2)]">
            <X size={18} aria-hidden />
          </button>
        </div>

        <div className="mt-3 flex gap-4">
          <div className="w-24 shrink-0 sm:w-32">
            <Cover title={book.title} author={book.author} coverUrl={book.coverUrl} />
          </div>
          <div className="min-w-0">
            <h2 className="font-serif text-2xl leading-tight font-semibold tracking-tight">{book.title}</h2>
            {book.author && <p className="mt-1 text-[var(--dim)]">by {book.author}</p>}
            <dl className="mt-3 space-y-1 text-sm text-[var(--dim)]">
              {book.genre && (
                <div className="flex gap-2"><dt className="font-medium text-[var(--text)]">Genre</dt><dd>{book.genre}</dd></div>
              )}
              {book.totalPages && (
                <div className="flex gap-2"><dt className="font-medium text-[var(--text)]">Pages</dt><dd>{book.totalPages}</dd></div>
              )}
              {book.startedOn && (
                <div className="flex gap-2"><dt className="font-medium text-[var(--text)]">Started</dt><dd>{fmtDate(book.startedOn)}</dd></div>
              )}
              {book.finishedOn && (
                <div className="flex gap-2"><dt className="font-medium text-[var(--text)]">Finished</dt><dd>{fmtDate(book.finishedOn)}</dd></div>
              )}
            </dl>
            <div className="mt-3">
              <p className="mb-1 text-sm font-medium">Your rating</p>
              <Stars value={book.rating} size={18} onChange={(rating) => update.mutate({ rating })} />
            </div>
          </div>
        </div>

        {book.status !== "want" && (
          <div className="mt-4 rounded-2xl border border-[var(--border)] bg-[var(--bg)] p-3.5">
            <ProgressBar book={book} />
            {book.status === "reading" && (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <label htmlFor="detail-page" className="text-sm font-medium">Reached page</label>
                <input
                  id="detail-page"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={book.totalPages ?? undefined}
                  value={page}
                  onChange={(e) => setPage(e.target.value)}
                  className="w-24 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-center font-semibold"
                />
                <button
                  type="button"
                  disabled={!validPage || logging}
                  onClick={() => onLog(parsed)}
                  className="rounded-full bg-[var(--accent)] px-5 py-2.5 font-semibold text-[var(--on-accent)] shadow-md disabled:opacity-50"
                >
                  Log pages
                </button>
                {[10, 25].map((step) => (
                  <button
                    key={step}
                    type="button"
                    disabled={logging}
                    onClick={() => onLog(book.currentPage + step)}
                    aria-label={`Log ${step} more pages in ${book.title}`}
                    className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 font-semibold disabled:opacity-50"
                  >
                    +{step}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {book.quote && (
          <figure className="mt-4 rounded-2xl bg-[var(--bg)] p-3.5">
            <Quote size={16} className="text-[var(--clay)]" aria-hidden />
            <blockquote className="mt-1 font-serif text-lg italic">“{book.quote}”</blockquote>
          </figure>
        )}
        {book.notes && (
          <div className="mt-5">
            <h3 className="text-sm font-medium">Your notes</h3>
            <p className="mt-1 whitespace-pre-wrap text-[var(--dim)]">{book.notes}</p>
          </div>
        )}

        <div className="mt-4">
          <p className="mb-2 text-sm font-medium">Move to shelf</p>
          <div className="flex flex-wrap gap-2">
            {(["want", "reading", "finished"] as Status[]).map((status) => (
              <button
                key={status}
                type="button"
                disabled={update.isPending || status === book.status}
                onClick={() => moveShelf(status)}
                aria-pressed={status === book.status}
                className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2.5 text-sm font-semibold ${
                  status === book.status
                    ? "bg-[var(--shelf)] text-[#f0ead9] shadow-md"
                    : "border border-[var(--border)] bg-[var(--bg)]"
                }`}
              >
                {status === book.status && <Check size={14} aria-hidden />}
                {STATUS_LABEL[status]}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-2 border-t border-[var(--border)] pt-3">
          <button
            type="button"
            onClick={onEdit}
            className="inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--bg)] px-4 py-2.5 font-semibold"
          >
            <Pencil size={15} aria-hidden /> Edit book
          </button>
          {confirmDelete ? (
            <>
              <button
                type="button"
                disabled={remove.isPending}
                onClick={() => remove.mutate()}
                className="inline-flex items-center gap-2 rounded-full bg-[#8c2f1b] px-4 py-2.5 font-medium text-white disabled:opacity-50"
              >
                <Trash2 size={15} aria-hidden /> Yes, remove it
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="rounded-full border border-[var(--border)] bg-[var(--bg)] px-4 py-2.5 font-semibold"
              >
                Keep it
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--bg)] px-4 py-2.5 font-semibold text-[var(--clay)]"
            >
              <Trash2 size={15} aria-hidden /> Remove book
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

interface FormState {
  title: string;
  author: string;
  status: Status;
  totalPages: string;
  currentPage: string;
  rating: number;
  genre: string;
  notes: string;
  quote: string;
  startedOn: string;
  finishedOn: string;
}

function BookForm({
  book,
  today,
  onClose,
  onSaved,
}: {
  book: Book | null;
  today: string;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const [form, setForm] = useState<FormState>({
    title: book?.title ?? "",
    author: book?.author ?? "",
    status: book?.status ?? "reading",
    totalPages: book?.totalPages ? String(book.totalPages) : "",
    currentPage: book ? String(book.currentPage) : "0",
    rating: book?.rating ?? 0,
    genre: book?.genre ?? "",
    notes: book?.notes ?? "",
    quote: book?.quote ?? "",
    startedOn: book?.startedOn ?? "",
    finishedOn: book?.finishedOn ?? "",
  });
  const [titleError, setTitleError] = useState("");
  const [formError, setFormError] = useState("");
  const [query, setQuery] = useState("");
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [catalogNote, setCatalogNote] = useState("");
  const [coverId, setCoverId] = useState<number | null>(null);
  const [coverPreview, setCoverPreview] = useState<string | null>(book?.coverUrl ?? null);
  const [coverUpload, setCoverUpload] = useState<{ dataBase64: string; mimeType: string } | null>(null);
  const [removeCover, setRemoveCover] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const search = useMutation({
    mutationFn: (value: string) => api.searchCatalog({ query: value }),
    onSuccess: (data) => {
      setCandidates(data.candidates);
      setCatalogNote(
        data.error ??
          (data.candidates.length === 0
            ? "No matches in the catalog. Add the details manually below."
            : "Tap an edition to fill in its cover, author and pages."),
      );
    },
    onError: (error) => setCatalogNote(error.message),
  });

  const save = useMutation({
    mutationFn: async () => {
      const payload = {
        title: form.title.trim(),
        author: form.author.trim(),
        status: form.status,
        totalPages: form.totalPages.trim() === "" ? null : Number(form.totalPages),
        currentPage: form.currentPage.trim() === "" ? 0 : Number(form.currentPage),
        rating: form.rating,
        genre: form.genre.trim(),
        notes: form.notes,
        quote: form.quote.trim(),
        startedOn: form.startedOn || null,
        finishedOn: form.status === "finished" ? form.finishedOn || today : null,
        coverId,
        coverUpload,
      };
      return book
        ? await api.updateBook({ id: book.id, ...payload, removeCover })
        : await api.addBook(payload);
    },
    onSuccess: (data) =>
      onSaved(
        data.coverError ??
          (book ? `“${data.book.title}” updated.` : `“${data.book.title}” added to your shelf.`),
      ),
    onError: (error) => setFormError(error.message),
  });

  const pickCandidate = (candidate: Candidate) => {
    setForm((prev) => ({
      ...prev,
      title: candidate.title,
      author: candidate.author || prev.author,
      totalPages: candidate.totalPages ? String(candidate.totalPages) : prev.totalPages,
    }));
    setCoverId(candidate.coverId);
    setCoverPreview(candidate.coverUrl);
    setCoverUpload(null);
    setRemoveCover(false);
    setTitleError("");
  };

  const onFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const encoded = await fileToBase64(file);
      setCoverUpload({ dataBase64: encoded.dataBase64, mimeType: encoded.mimeType });
      setCoverPreview(URL.createObjectURL(file));
      setCoverId(null);
      setRemoveCover(false);
    } catch {
      setFormError("That image could not be read. Try another cover photo.");
    }
  };

  const submit = () => {
    if (!form.title.trim()) {
      setTitleError("Give the book a title first, or search the catalog above.");
      return;
    }
    setTitleError("");
    setFormError("");
    save.mutate();
  };

  const inputClass =
    "w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2";
  const labelClass = "mb-1.5 block text-sm font-semibold";

  return (
    <div className="fixed inset-0 z-40 flex items-end bg-[#20180e]/60 backdrop-blur-[2px] sm:items-center sm:justify-center" role="dialog" aria-modal="true" aria-label={book ? `Edit ${book.title}` : "Add a book"}>
      <div className="max-h-[94vh] w-full overflow-y-auto rounded-t-3xl border border-[var(--border)] bg-[var(--surface)] p-4 pb-safe shadow-2xl sm:max-w-xl sm:rounded-3xl sm:p-6">
        <div className="flex items-center justify-between">
          <h2 className="font-serif text-2xl font-semibold tracking-tight">{book ? "Edit book" : "Add a book"}</h2>
          <button type="button" onClick={onClose} aria-label="Close add book form" className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--surface-2)]">
            <X size={18} aria-hidden />
          </button>
        </div>

        <form
          className="mt-4"
          onSubmit={(e) => {
            e.preventDefault();
            const value = query.trim() || form.title.trim();
            if (value.length >= 2) search.mutate(value);
            else setCatalogNote("Type at least two letters of the title to search.");
          }}
        >
          <label htmlFor="catalog-search" className={labelClass}>
            Find it in the catalog <span className="font-normal text-[var(--dim)]">(cover, author, pages)</span>
          </label>
          <div className="flex gap-2">
            <input
              id="catalog-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="e.g. Atomic Habits"
              className={inputClass}
            />
            <button
              type="submit"
              disabled={search.isPending}
              className="shrink-0 rounded-full bg-[var(--shelf)] px-5 font-semibold text-[#f0ead9] shadow-md disabled:opacity-50"
            >
              {search.isPending ? "Searching…" : "Search"}
            </button>
          </div>
        </form>
        {catalogNote && <p className="mt-2 text-sm text-[var(--dim)]" role="status">{catalogNote}</p>}
        {candidates.length > 0 && (
          <ul className="mt-3 grid grid-cols-4 gap-2">
            {candidates.map((candidate, index) => (
              <li key={`${candidate.title}-${candidate.coverId ?? index}`}>
                <button
                  type="button"
                  onClick={() => pickCandidate(candidate)}
                  aria-label={`Use edition ${candidate.title}${candidate.author ? ` by ${candidate.author}` : ""}`}
                  className={`block w-full text-left ${coverId != null && coverId === candidate.coverId ? "rounded-md outline-2 outline-[var(--accent)]" : ""}`}
                >
                  <Cover title={candidate.title} author={candidate.author} coverUrl={candidate.coverUrl} />
                  <span className="mt-1.5 block text-xs leading-snug font-medium">{candidate.title}</span>
                  <span className="block truncate text-xs text-[var(--dim)]">
                    {candidate.author}
                    {candidate.firstPublishYear ? ` · ${candidate.firstPublishYear}` : ""}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}

        <div className="mt-4 flex gap-3">
          <div className="w-20 shrink-0">
            <Cover title={form.title || "Your book"} author={form.author} coverUrl={removeCover ? null : coverPreview} />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium">Cover</p>
            <p className="mt-0.5 text-sm text-[var(--dim)]">
              Pick an edition above, or use your own photo of the book.
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--bg)] px-4 py-2.5 text-sm font-semibold"
              >
                <Upload size={15} aria-hidden /> Upload cover
              </button>
              {(coverPreview || book?.hasCover) && !removeCover && (
                <button
                  type="button"
                  onClick={() => {
                    setRemoveCover(true);
                    setCoverId(null);
                    setCoverUpload(null);
                    setCoverPreview(null);
                  }}
                  className="rounded-full border border-[var(--border)] bg-[var(--bg)] px-4 py-2.5 text-sm font-semibold text-[var(--clay)]"
                >
                  No cover
                </button>
              )}
            </div>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              aria-label="Upload a cover image"
              onChange={onFile}
              className="sr-only"
            />
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3">
          <div className="col-span-2">
            <label htmlFor="book-title" className={labelClass}>Title</label>
            <input
              id="book-title"
              value={form.title}
              onChange={(e) => set("title", e.target.value)}
              placeholder="Book title"
              className={inputClass}
            />
            {titleError && <p className="mt-1 text-sm text-[var(--clay)]" role="alert">{titleError}</p>}
          </div>
          <div className="col-span-2 sm:col-span-1">
            <label htmlFor="book-author" className={labelClass}>Author</label>
            <input
              id="book-author"
              value={form.author}
              onChange={(e) => set("author", e.target.value)}
              placeholder="Author name"
              className={inputClass}
            />
          </div>
          <div className="col-span-2 sm:col-span-1">
            <label htmlFor="book-genre" className={labelClass}>Genre</label>
            <input
              id="book-genre"
              value={form.genre}
              onChange={(e) => set("genre", e.target.value)}
              placeholder="e.g. Fiction, Self-help"
              className={inputClass}
            />
          </div>
          <div className="col-span-2">
            <span className={labelClass}>Shelf</span>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Shelf">
              {(["want", "reading", "finished"] as Status[]).map((status) => (
                <button
                  key={status}
                  type="button"
                  role="radio"
                  aria-checked={form.status === status}
                  onClick={() =>
                    setForm((prev) => ({
                      ...prev,
                      status,
                      startedOn:
                        status !== "want" && !prev.startedOn ? today : prev.startedOn,
                      finishedOn:
                        status === "finished" && !prev.finishedOn ? today : prev.finishedOn,
                    }))
                  }
                  className={`rounded-full px-4 py-2.5 text-sm font-semibold ${
                    form.status === status
                      ? "bg-[var(--shelf)] text-[#f0ead9] shadow-md"
                      : "border border-[var(--border)] bg-[var(--bg)]"
                  }`}
                >
                  {STATUS_LABEL[status]}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label htmlFor="book-total-pages" className={labelClass}>Total pages</label>
            <input
              id="book-total-pages"
              inputMode="numeric"
              value={form.totalPages}
              onChange={(e) => set("totalPages", e.target.value)}
              placeholder="e.g. 320"
              className={inputClass}
            />
          </div>
          <div>
            <label htmlFor="book-current-page" className={labelClass}>Page reached</label>
            <input
              id="book-current-page"
              inputMode="numeric"
              value={form.currentPage}
              onChange={(e) => set("currentPage", e.target.value)}
              className={inputClass}
            />
          </div>
          <div>
            <label htmlFor="book-started" className={labelClass}>Started on</label>
            <input
              id="book-started"
              type="date"
              value={form.startedOn}
              onChange={(e) => set("startedOn", e.target.value)}
              className={inputClass}
            />
          </div>
          <div>
            <label htmlFor="book-finished" className={labelClass}>Finished on</label>
            <input
              id="book-finished"
              type="date"
              value={form.finishedOn}
              disabled={form.status !== "finished"}
              onChange={(e) => set("finishedOn", e.target.value)}
              className={`${inputClass} disabled:opacity-40`}
            />
          </div>
          <div className="col-span-2">
            <span className={labelClass}>Your rating</span>
            <Stars value={form.rating} size={20} onChange={(rating) => set("rating", rating)} />
          </div>
          <div className="col-span-2">
            <label htmlFor="book-quote" className={labelClass}>Favourite quote</label>
            <input
              id="book-quote"
              value={form.quote}
              onChange={(e) => set("quote", e.target.value)}
              placeholder="A line that stayed with you"
              className={inputClass}
            />
          </div>
          <div className="col-span-2">
            <label htmlFor="book-notes" className={labelClass}>Notes</label>
            <textarea
              id="book-notes"
              value={form.notes}
              onChange={(e) => set("notes", e.target.value)}
              placeholder="What you thought, what to remember…"
              rows={3}
              className={inputClass}
            />
          </div>
        </div>

        {formError && <p className="mt-4 text-sm text-[var(--clay)]" role="alert">{formError}</p>}
        <div className="mt-6 flex gap-2">
          <button
            type="button"
            disabled={save.isPending}
            onClick={submit}
            className="flex-1 rounded-full bg-[var(--accent)] px-5 py-3 font-semibold text-[var(--on-accent)] shadow-md disabled:opacity-50"
          >
            {save.isPending ? "Saving…" : book ? "Save changes" : "Add to my shelf"}
          </button>
          <button type="button" onClick={onClose} className="rounded-full border border-[var(--border)] bg-[var(--bg)] px-5 py-3 font-semibold">
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
