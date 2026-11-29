# legal-bench: Indian legal QA benchmark

An open benchmark for legal research systems on Indian law, a harness to run any system against it, and a public leaderboard.

## Features

- **Dataset** (`apps/api/data/benchmark.json`): 35 short-answer questions on the Constitution, BNS/BNSS/BSA, contract, arbitration, family, corporate and data-protection statutes, and leading Supreme Court judgments. Each question has a gold answer and canonical citations, such as `COI:art:21`, `BNS:s:103` or `CASE:kesavananda-bharati-v-state-of-kerala-1973`.
- **Scoring:** each question scores 0.5 × citation F1 + 0.5 × answer token F1. The scores are averaged to 0–100, with a per-category breakdown. Unanswered questions score 0.
- **Harness CLI:** runs the BM25 baseline or any HTTP system (`POST {questionId, question}` returns `{answer, citations}`), scores locally, and submits.
- **API:** API-key auth for submissions, the best score per system, and per-question reports.
- **Web app** (Next.js): a leaderboard, a per-submission drill-down by category and question, and a questions page with citation codes.

| Endpoint                              | Auth       | Purpose                                            |
| ------------------------------------- | ---------- | -------------------------------------------------- |
| `GET /v1/benchmark`                   | no         | Questions without gold answers                     |
| `GET /v1/leaderboard?limit=50`        | no         | Best submission per system                         |
| `POST /v1/submissions`                | Bearer key | Score and store a submission                       |
| `GET /v1/submissions/:id`             | no         | Full per-question report                           |
| `GET /healthz`, `/readyz`, `/metrics` | no         | Liveness, readiness (DB, and draining), Prometheus |

## Run

```bash
cp .env.example .env                          # set POSTGRES_PASSWORD
docker compose up -d --build                  # api on :3000 (migrations run on start), web on :3001
docker compose exec api node dist/keys.js my-team   # prints an API key once

pnpm install && pnpm --filter @legal-bench/api build
cd apps/api
node dist/cli.js run --target baseline --out sub.json   # or --target https://my-system/answer
node dist/cli.js score --file sub.json
LEGAL_BENCH_API_KEY=lb_... node dist/cli.js submit --file sub.json --api http://localhost:3000
```

Development needs Node 24, pnpm 12 and Docker:

```bash
pnpm install
pnpm lint && pnpm typecheck && pnpm build
DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres pnpm test   # integration tests skip without it; each run uses its own database
pnpm --filter @legal-bench/web dev            # web on :3001, API_URL defaults to http://localhost:3000
k6 run -e API_KEY=lb_... apps/api/load/k6.js
```

## Tech

The repo is a pnpm workspace with two deployables.

```
apps/api/   Express 5 API + harness CLI: TypeScript (ESM, strict), Postgres 17 via pg, zod, pino, prom-client
  data/       benchmark questions and the baseline's passage corpus
  src/core/   dataset loading, scoring, BM25 baseline, harness (no I/O beyond reading data/)
  src/api/    Express setup (http.ts) and routes
  src/db/     pool, migration runner, and the Postgres repository behind a Repository interface
apps/web/   Next.js 16 (App Router, React 19, Tailwind 4): server-rendered pages that call the API
```

**Type safety:** TypeScript strict with `noUncheckedIndexedAccess`. ESLint runs with typescript-eslint's type-checked rules, including no floating promises. zod validates env at boot, every request body, and every API response the web app reads, so drift between the two apps fails loudly.

**Operations:**

- **Database pool:** bounded with connect, idle and per-statement timeouts, and idle-client errors are logged instead of crashing the process.
- **Graceful shutdown:** SIGTERM first fails readiness, then waits briefly so the load balancer stops sending traffic. It then lets in-flight requests finish, closes keep-alive sockets and the pool, all under a hard deadline. Unhandled rejections and exceptions shut down the same way and exit 1.
- **HTTP timeouts** for requests, headers and keep-alive.
- **Request IDs** flow through structured logs. Prometheus metrics cover the process and per-route latency.

**Security:**

- **Keys and names:** API keys are stored as SHA-256 hashes and shown once. A system name is owned by the first key that uses it.
- **Request limits:** per-IP rate limit (120/min) plus a per-key submit limit (10/min), and a 1 MB body limit.
- **Headers:** helmet on the API, and on the web app CSP `frame-ancestors`/`form-action`, X-Frame-Options and Referrer-Policy.
- **Logs and errors:** the authorization header is redacted from logs, and 5xx details are hidden.
- **Runtime:** containers run non-root on a read-only filesystem with all capabilities dropped.
- **CI and updates:** CI runs `pnpm audit`, lint, typecheck, build, tests and Docker builds for both apps. Dependabot updates npm packages, Actions and base images.

**Measured** on an M-series laptop with the API on the host and Postgres in Docker, with rate limits raised for the single load-test IP. The load was 50 users reading with 0.5 s think time plus 20 submissions/s for 45 s. That gave 0 errors in 11,962 requests, with a 95th-percentile latency of 15 ms for reads and 19 ms for submissions.

## Tradeoffs

- **Gold answers are public.** It is an open benchmark, so systems can overfit. A hidden test split scored only server-side is the next step.
- **Lexical metrics.** Token F1 under-rewards correct paraphrases, and citation F1 is exact-match on canonical IDs. An LLM judge would be fairer, which is why scoring sits behind one function.
- **Small corpus baseline.** BM25 over 38 bundled passages reaches 68/100 because the candidate set is tiny. Real systems search all of Indian law.
- **The web app renders on every request** (`force-dynamic`) rather than caching, so the leaderboard is always current. Add ISR (incremental static regeneration) if traffic grows.
- **The web app has its own zod contract instead of importing API types,** which keeps the apps independently deployable.
- **No Redis/BullMQ or pgvector.** Scoring takes under a millisecond and nothing is embedded yet.
- **In-memory rate limits** apply per instance. Multiple replicas need a Redis store.
- **The questions were written by hand** from the statutes' text and have not had independent legal review.
