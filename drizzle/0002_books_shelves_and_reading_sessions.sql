DROP TABLE entry_details;
--> statement-breakpoint
DROP TABLE entries;
--> statement-breakpoint
CREATE TABLE books (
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
  cover_blob_key TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE reading_sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  book_id INTEGER NOT NULL,
  pages INTEGER NOT NULL,
  page_reached INTEGER NOT NULL,
  logged_on TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE settings (
  id INTEGER PRIMARY KEY,
  yearly_goal INTEGER,
  goal_year INTEGER
);
