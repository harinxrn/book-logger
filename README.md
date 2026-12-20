# Book Logger

A phone-first personal book logger: shelves for books you are reading, want to read and have finished, cover search, page progress, reading streaks, a yearly goal and stats.

This is a standalone [Next.js](https://nextjs.org) app. It runs on your own computer or on any host, with no other service required. It started life as a Muse space; this version is the same app rebuilt to run anywhere.

## Features

- Three shelves: Currently reading, Want to read, Finished, plus search, sorting and rating filters
- Add books by searching the Open Library catalog (cover, author and page count filled in for you) or manually, with your own cover image upload
- Log the page you reached; progress bars, pages this week and your day streak update automatically, and reaching the last page moves the book to Finished
- Ratings, genre, notes and a favourite quote per book
- Stats tab with a year summary tile you can share or download as an image, year vs year comparison and a yearly reading goal
- Light, dark and system theme, remembered in the database
- Simple password login for when you deploy it online

## Quick start (local, SQLite)

You need [Node.js](https://nodejs.org) 20 or newer. Then:

```bash
git clone https://github.com/harinxrn/book-logger.git
cd book-logger
npm install
npm run dev
```

Open http://localhost:3000 in your browser. That is all: with no configuration the app creates a local SQLite database file at `data/book-logger.db` and starts empty. Tables are created automatically on first run.

Your books live in that one file. Back it up by copying it, and delete it if you ever want a completely fresh start.

## Password login

Copy `.env.example` to `.env.local` and set a password:

```bash
cp .env.example .env.local
```

```ini
APP_PASSWORD=choose-a-strong-password
SESSION_SECRET=paste-a-long-random-string-here
```

Generate a session secret with `openssl rand -hex 32`, or any long random text. Restart the app (`Ctrl+C`, then `npm run dev`) and it will ask for the password. The login lasts 30 days per device, and there is a Log out button next to the theme toggle.

If `APP_PASSWORD` is empty, the app opens without a login and shows a warning banner. That is fine on your own computer only. Always set a password before putting the app online.

`.env.local` is ignored by git. Never commit it.

## Using Postgres instead (Neon or Supabase)

For a cloud deployment, use a hosted Postgres database so your data survives redeploys. Both of these have a free tier:

1. Create a free database at [Neon](https://neon.tech) or [Supabase](https://supabase.com).
2. Copy its connection string. It looks like `postgresql://user:password@host/database?sslmode=require`. On Supabase, use the "Session pooler" or direct connection string from Project Settings, Database.
3. Set it as `DATABASE_URL` in `.env.local` (locally) or in your host's environment variables (when deployed):

```ini
DATABASE_URL=postgresql://user:password@host/database?sslmode=require
```

That is the only change. If `DATABASE_URL` is set, the app uses Postgres; if it is empty, it uses the local SQLite file. Tables are created automatically on first run either way. Note that SQLite and Postgres are separate databases: books you added locally do not move to Postgres by themselves.

## Deploying on Vercel (free)

1. Push this repo to your GitHub account (or fork it).
2. Create a free Postgres database on Neon or Supabase as above, and copy the connection string.
3. Go to [vercel.com](https://vercel.com), sign in with GitHub, and click Add New, Project. Import the `book-logger` repository. Vercel detects Next.js automatically; leave the build settings as they are.
4. Before deploying, open Environment Variables and add:
   - `DATABASE_URL`: your Postgres connection string
   - `APP_PASSWORD`: your login password
   - `SESSION_SECRET`: a long random string
5. Click Deploy. After a minute you get a public URL. Open it, log in with your password, and add your first book. On your phone you can use "Add to Home screen" in the browser menu to make it feel like an app.

Every later push to the `main` branch redeploys automatically.

Do not deploy without `DATABASE_URL`: Vercel's filesystem is temporary, so a SQLite file there would be wiped. And do not deploy without `APP_PASSWORD`, or anyone with the link can edit your books.

## Environment variables

| Variable | Required | What it does |
| --- | --- | --- |
| `DATABASE_URL` | Only for Postgres | Postgres connection string. Empty means local SQLite. |
| `APP_PASSWORD` | Before deploying | Login password. Empty means no login (local use only). |
| `SESSION_SECRET` | Recommended | Signs the login cookie. Falls back to `APP_PASSWORD` if empty. |
| `SQLITE_PATH` | No | Custom location for the SQLite file. Default `data/book-logger.db`. |

See `.env.example` for a template.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Run locally for development at http://localhost:3000 |
| `npm run build` | Production build |
| `npm run start` | Serve the production build |
| `npm run typecheck` | TypeScript check |
| `npm run db:push:sqlite` | Optional: sync the SQLite schema with drizzle-kit |
| `npm run db:push:pg` | Optional: sync the Postgres schema with drizzle-kit |

The `db:push` scripts are optional. The app creates its tables automatically; they exist for people who prefer managing schema changes with [drizzle-kit](https://orm.drizzle.team/docs/kit-overview).

## How it is put together

- `src/components/BookLoggerApp.tsx`: the whole phone-first interface (bottom tab bar: Home, Shelves, Stats)
- `src/lib/server/actions.ts`: every operation (list, add, update, delete, log progress, goal, theme, catalog search), validated with zod
- `src/app/api/actions/route.ts`: the single API endpoint the interface calls
- `src/lib/db/`: Drizzle schemas for SQLite (`schema-sqlite.ts`) and Postgres (`schema-pg.ts`) with identical tables, plus the switch between them (`index.ts`)
- `src/lib/auth.ts` and `src/middleware.ts`: password login with a signed httpOnly cookie; every page and API route is protected
- Cover search uses the public [Open Library](https://openlibrary.org) search and covers API. Catalog covers keep their Open Library URL; covers you upload are stored in the database as data URLs, so no file storage service is needed.

No personal reading data is included in this repository. A fresh install starts with empty shelves.
