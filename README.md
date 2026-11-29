# legal-bench: Indian legal QA benchmark

An open benchmark for legal research systems on Indian law, a harness to run any system against it, and a public leaderboard.

## Features

- **Dataset** (`data/benchmark.json`): 35 short-answer questions on the Constitution, BNS/BNSS/BSA, contract, arbitration, family, corporate and data-protection statutes, and leading Supreme Court judgments. Each has a gold answer and canonical citations (`COI:art:21`, `BNS:s:103`, `CASE:kesavananda-bharati-v-state-of-kerala-1973`).
- **Scoring**: per question, 0.5 × citation F1 + 0.5 × answer token F1, averaged to 0–100, with a per-category breakdown. Unanswered questions score 0.
- **Harness CLI** (`legal-bench`): runs the BM25 baseline or any HTTP system (`POST {questionId, question}` → `{answer, citations}`), scores locally, and submits.
- **API + leaderboard**: API-key auth for submissions, best score per system, per-question reports, server-rendered leaderboard at `/`.

| Endpoint | Auth | Purpose |
| --- | --- | --- |
| `GET /` | no | Leaderboard page |
| `GET /v1/benchmark` | no | Questions without gold answers |
| `GET /v1/leaderboard?limit=50` | no | Best submission per system |
| `POST /v1/submissions` | Bearer key | Score and store a submission |
| `GET /v1/submissions/:id` | no | Full per-question report |
| `GET /healthz`, `/readyz`, `/metrics` | no | Liveness, DB readiness, Prometheus |

## Run

```bash
cp .env.example .env                      # set POSTGRES_PASSWORD
docker compose up -d --build              # API on :3000, migrations run on start
docker compose exec legal-bench-api node dist/keys.js my-team   # prints an API key once

pnpm build
node dist/cli.js run --target baseline --out sub.json   # or --target http://my-system/answer
node dist/cli.js score --file sub.json
LEGAL_BENCH_API_KEY=lb_... node dist/cli.js submit --file sub.json --api http://localhost:3000
```

Requires Node 24, pnpm 12, Docker.

```bash
pnpm install && pnpm build && pnpm typecheck
DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres pnpm test   # integration tests skip without it; each run uses its own database
```
Load test: `k6 run -e API_KEY=lb_... load/k6.js`.

## Tech

TypeScript (ESM, strict), Express 5 with helmet, express-rate-limit and pino-http, Postgres 17 via `pg`, zod for config and input validation, Vitest + supertest, k6.

```
data/          benchmark questions and the baseline's passage corpus
src/core/      dataset loading, scoring, BM25 baseline, harness (no I/O beyond reading data/)
src/cli.ts     harness CLI
src/api/       Express setup (http.ts), routes and the leaderboard page
src/db/        migration runner and the Postgres repository behind a Repository interface
```

Security: SHA-256-hashed API keys (shown once), a system name is owned by the first key that uses it, per-IP rate limit (120/min) plus per-key submit limit (10/min), 1 MB body limit, helmet headers, HTML escaping, authorization header redacted from logs, 5xx details hidden, env validated at boot, non-root read-only container. CI runs `pnpm audit`, build, typecheck, tests and a Docker build.

**Measured** on an M-series laptop with the API on the host and Postgres in Docker, rate limits raised for the single load-test IP: 50 users reading with 0.5 s think time plus 20 submissions/s for 45 s. That gave 0 errors in 11,677 requests, with a 95th-percentile latency of 23 ms for reads and 63 ms for submissions.

## Tradeoffs

- **Gold answers are public.** It is an open benchmark, so systems can overfit. A hidden test split scored only server-side is the next step.
- **Lexical metrics.** Token F1 under-rewards correct paraphrases; citation F1 is exact-match on canonical IDs. An LLM judge would be fairer and is why scoring sits behind one function.
- **Small corpus baseline.** BM25 over 38 bundled passages reaches 68/100 because the candidate set is tiny; real systems search all of Indian law.
- **Deliberately left out** from the planned stack: Next.js (one server-rendered page is enough), Redis/BullMQ (scoring is sub-millisecond, so it runs inline), pgvector (nothing is embedded yet). Each comes back when an LLM judge or hosted retrieval needs it.
- **In-memory rate limits** are per instance; multiple replicas need a Redis store.
- **Questions were written from the statutes' text by hand** and have not had independent legal review.
