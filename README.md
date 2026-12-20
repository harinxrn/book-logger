# Book Logger

A phone-first personal book logger: shelves for books read, currently reading and want to read, cover search, page progress, reading streaks and stats.

Built as a Muse space (React client in `client/`, server actions in `server/src/actions.ts`, Drizzle schema and migrations in `server/src/schema.ts` and `drizzle/`). It runs on the Muse spaces runtime, so `@hatch/space-sdk` in `package.json` is provided by that runtime and is not on the public npm registry.

No personal reading data is included in this repository.
