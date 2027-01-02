# Mezzanine: an operations workspace demo

One workspace that reads a company's CRM, field jobs, invoicing and support desk together, lists the work that falls between them, and shows performance figures you can trace back to their source records.

React, TypeScript, Node.js (Express) and PostgreSQL. Built with Claude Code. Corrie Lifts, its customers and its numbers are made up, and the four tools are stand-ins with their own field names, paging and failures.

## What it does

- **Worklist:** finished jobs with no invoice, late payments from customers who are waiting on support, renewals after repeated breakdowns, and promised visits nobody booked. Each item can have an owner, a note and a history.
- **Review:** an AI reads the engineer's note on each finished job and suggests invoice lines. Code checks every line, a person approves, and one draft goes to invoicing.
- **Performance:** every figure opens the records behind it, with the tool's own ID and when it was last read.
- **Connections:** send the same data twice, deliver an old update late, or take a tool offline, and see what happens.

## Decisions worth reading

| Question | Answer | Where |
| --- | --- | --- |
| The same data arrives twice, or late | A row is only replaced by a newer version of itself, in one SQL statement per batch | `src/store/postgres.ts`, `upsert` |
| A tool stops answering | Three tries, then the last good data stays, shown with its age | `src/core/sync.ts`, `src/web/stale.tsx` |
| One record is broken | It's set aside with the reason, and the rest of the batch is saved | `src/core/mappers.ts` |
| The AI makes something up | Every line needs a word-for-word quote, and its number has to match. Otherwise it's refused or asked | `src/core/review.ts` |
| Who sets the price | The price list. The AI is never asked for one, and any price it sends is dropped | `src/core/review.ts` |
| The reply is lost after approval | The lines lock and the same request ID is sent again, so there is one draft | `src/core/review-api.ts` |
| Two people edit one review | Each save names the version it started from, and the second one is told to look again | `saveReview` in both stores |
| Keeping customers apart | PostgreSQL row-level security, and the app's database role can't bypass it | `migrations/001_init.sql` |
| Who sees amounts | Removed on the server, so they never reach the browser | `src/core/api.ts` |

## Run it

Needs Node.js 22 and PostgreSQL 16.

```bash
npm install
npm run build
export ADMIN_DATABASE_URL=postgres://postgres@localhost:5432/ops APP_DB_PASSWORD=choose-one
npm run migrate
export DATABASE_URL=postgres://ops_app:choose-one@localhost:5432/ops SESSION_SECRET=choose-another
npm start
```

`npm run build` also writes `dist/page/index.html`: the same screens and the same API code in one file, with an in-memory store in place of PostgreSQL and no server.

## Tests

```bash
TEST_DATABASE_URL=postgres://postgres@localhost:5432/ops_test npm test
```

The same tests run against both stores, and one checks that they give identical answers. Without `TEST_DATABASE_URL`, only the in-memory ones run.

`npm run bench` times the worklist query on 200,000 jobs. On a 4-core cloud machine it took 109 ms, and 1,370 ms without the index on breakdowns. Run it on a throwaway database.

`tests/review.test.ts` names the requirement each test proves (FR-1 to FR-16).

## What a live product would add

- A live AI model. The six answers here were written ahead of time with Claude, and `NoteReader` in `src/core/review.ts` is the one method a model has to implement. The checks don't change
- Real connectors with OAuth and webhooks in place of the sample tools
- Its own sign-in, since the demo lets you pick a person
- A job queue, so reads run on a schedule and outside the web process
- Reading only what changed since the last run
