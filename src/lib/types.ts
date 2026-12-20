export type Status = "want" | "reading" | "finished";
export type ThemePref = "system" | "light" | "dark";

export interface Book {
  id: number;
  title: string;
  author: string;
  status: Status;
  totalPages: number | null;
  currentPage: number;
  rating: number;
  genre: string;
  notes: string;
  quote: string;
  startedOn: string | null;
  finishedOn: string | null;
  coverUrl: string | null;
  hasCover: boolean;
  updatedAt: string;
}

export interface LibraryData {
  books: Book[];
  stats: {
    finishedThisYear: number;
    totalPagesRead: number;
    pagesThisWeek: number;
    streakDays: number;
    activity: { date: string; pages: number }[];
  };
  goal: number | null;
  goalYear: number | null;
  theme: ThemePref;
  authEnabled: boolean;
}

export interface Candidate {
  title: string;
  author: string;
  totalPages: number | null;
  coverId: number | null;
  coverUrl: string | null;
  firstPublishYear: number | null;
}

export interface BookInput {
  title: string;
  author: string;
  status: Status;
  totalPages: number | null;
  currentPage: number;
  rating: number;
  genre: string;
  notes: string;
  quote: string;
  startedOn: string | null;
  finishedOn: string | null;
  coverId: number | null;
  coverUpload: { dataBase64: string; mimeType: string } | null;
}
