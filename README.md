# Brief

Live: https://brief.c-rogs.workers.dev

One button reads four allowlisted boards on [cameron.monday.com](https://cameron.monday.com) and drafts an implementation QBR for a fake customer, Acme Implement. Every claim line has to carry an item URL. Invented NPS, ARR, currency, or numbers that never appeared in tool results fail `npm test`.

This is one Generate click, a bounded tool loop, and a rubric that fails the build. Follow-ups like "make it punchier" are out of scope.

## What it writes

1. Plan health, using UI status labels rather than the status index integer
2. Risks, including connect-board links when the board has them
3. Integration catalog
4. Recent decisions from item updates

Item URL shape: `https://cameron.monday.com/boards/{boardId}/pulses/{itemId}`

## Seed

`npm run seed` uses `mcli-demo` (keychain `monday-api-token-demo`). Idempotent. Refuses any account slug other than `cameron`.

Workspace Acme Implement (`7489837`):

| Board | Id |
| --- | --- |
| Implementation Plan | 5103213063 |
| Risks | 5103213064 |
| Integrations | 5103213065 |
| Decisions | 5103213066 |

Ids are also in [`seed/acme-ids.json`](seed/acme-ids.json). That file is the allowlist.

## Run

```bash
cp .dev.vars.example .dev.vars
# MONDAY_API_TOKEN from keychain monday-api-token-demo
# OPENROUTER_API_KEY for x-ai/grok-4.6 (optional if Workers AI is bound)
npm install
npx wrangler types
npx wrangler d1 migrations apply brief-traces --local
npm test
npm run dev
```

Deploy: `wrangler secret put MONDAY_API_TOKEN`, then `OPENROUTER_API_KEY` if you have one, then `npm run deploy`.

## Evals

`npm test` is Vitest against fixtures in [`evals/golden/`](evals/golden/). No live Grok, no live monday. Failures include missing citations, invented ARR, NPS, a wrong status count, and a risk that claims a link with only one URL.

Paid live smoke (OpenRouter + monday): `npx tsx scripts/smoke-generate.ts`. CI does not run it.

If OpenRouter is over quota, Generate still runs the monday tools, then Workers AI writes from that JSON. If that draft fails the rubric, a deterministic cited assembler is used.

## Architecture

Free-tier Workers are 10ms CPU per HTTP request. Parsing monday JSON plus a tool loop belongs in a SQLite Durable Object (`BriefAgent`, name `acme`). `keepAliveWhile` stops hibernation (~70–140s idle) from killing a model round-trip. A second Generate while one is running is `409 already running`.

Monday is GraphQL behind `MondayReadPort`, query-only, `API-Version: 2026-01`. The model never sees `execute_graphql`. Caps in code: 8 tool steps, 12 monday HTTP calls, `items_page` limit 25 / max 2 pages, complexity 50k, ~8KB tool results, 5 updates per item.

D1 stores `runs` and `traces` (tool, latency, board ids, result bytes). No column values, no item names.

## Out of scope

Email, writing back to monday, wrapping ChatGPT, scraping monday.monday.com, Oracle. Steward is a different repo; it would implement `MondayReadPort`, not this Worker.
