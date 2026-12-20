import type { Book, BookInput, Candidate, LibraryData, ThemePref } from "./types";

async function call<T>(action: string, args: unknown): Promise<T> {
  const res = await fetch("/api/actions", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action, args }),
  });
  const data = (await res.json().catch(() => ({}))) as { result?: T; error?: string };
  if (!res.ok || data.error) {
    if (res.status === 401) window.location.href = "/login";
    throw new Error(data.error ?? "Something went wrong. Please try again.");
  }
  return data.result as T;
}

export const api = {
  listLibrary: (args: { today: string }) => call<LibraryData>("listLibrary", args),
  searchCatalog: (args: { query: string }) =>
    call<{ candidates: Candidate[]; error: string | null }>("searchCatalog", args),
  addBook: (args: BookInput) =>
    call<{ book: Book; coverError: string | null }>("addBook", args),
  updateBook: (args: BookInput & { id: number; removeCover: boolean }) =>
    call<{ book: Book; coverError: string | null }>("updateBook", args),
  deleteBook: (args: { id: number }) => call<{ ok: boolean }>("deleteBook", args),
  logProgress: (args: { bookId: number; pageReached: number; today: string }) =>
    call<{ book: Book; pagesLogged: number; justFinished: boolean }>("logProgress", args),
  setGoal: (args: { goal: number | null; year: number }) =>
    call<{ goal: number | null; goalYear: number | null }>("setGoal", args),
  setTheme: (args: { theme: ThemePref }) => call<{ theme: ThemePref }>("setTheme", args),
};
