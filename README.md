# legal-bench: Indian legal QA benchmark

An open benchmark for legal research systems on Indian law, a harness to run any system against it, and a public leaderboard.

## Features

- **Dataset** (`packages/legal-bench/data/benchmark.json`): 35 short-answer questions on the Constitution, BNS/BNSS/BSA, contract, arbitration, family, corporate and data-protection statutes, and leading Supreme Court judgments. Each has a gold answer and canonical citations (`COI:art:21`, `BNS:s:103`, `CASE:kesavananda-bharati-v-state-of-kerala-1973`).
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
node packages/legal-bench/dist/cli.js run --target baseline --out sub.json   # or --target http://my-system/answer
node packages/legal-bench/dist/cli.js score --file sub.json
LEGAL_BENCH_API_KEY=lb_... node packages/legal-bench/dist/cli.js submit --file sub.json --api http://localhost:3000
```

Requires Node 24, pnpm 12, Docker.

```bash
pnpm install && pnpm build && pnpm typecheck
DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres pnpm test   # integration tests skip without it; each run uses its own database
```
Load test: `k6 run -e API_KEY=lb_... apps/legal-bench-api/load/k6.js`.

## Tech

pnpm + Turborepo monorepo: `packages/legal-bench` (`@legal-bench/core`: dataset, scoring, baseline, harness CLI) and `apps/legal-bench-api` (HTTP service). TypeScript (ESM, strict), Fastify 5, Postgres 17 via `pg`, zod for config and input validation, Vitest, k6.
The core package does no I/O beyond reading its data files; the API depends on it and on a `Repository` interface with one Postgres adapter.

Security: SHA-256-hashed API keys (shown once), a system name is owned by the first key that uses it, per-IP rate limit (120/min) plus per-key submit limit (10/min), 1 MB body limit, helmet headers, HTML escaping, authorization header redacted from logs, 5xx details hidden, env validated at boot, non-root read-only container. CI runs `pnpm audit`, build, typecheck, tests and a Docker build.

Measured on an M-series laptop, Docker stack: 50 users reading with 0.5 s think time plus 20 submissions/s for 45 s gave 0 errors, p95 27 ms reads and 19 ms submissions. Without think time it served about 8,500 req/s, at which point the rate limiter rejected most reads, as designed.

## Tradeoffs

- **Gold answers are public.** It is an open benchmark, so systems can overfit. A hidden test split scored only server-side is the next step.
- **Lexical metrics.** Token F1 under-rewards correct paraphrases; citation F1 is exact-match on canonical IDs. An LLM judge would be fairer and is why scoring sits behind one function.
- **Small corpus baseline.** BM25 over 38 bundled passages reaches 68/100 because the candidate set is tiny; real systems search all of Indian law.
- **Deliberately left out** from the planned stack: Next.js (one server-rendered page is enough), Redis/BullMQ (scoring is sub-millisecond, so it runs inline), pgvector (nothing is embedded yet). Each comes back when an LLM judge or hosted retrieval needs it.
- **In-memory rate limits** are per instance; multiple replicas need a Redis store.
- **Questions were written from the statutes' text by hand** and have not had independent legal review.
