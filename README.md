# legal-bench: Indian legal QA benchmark

An open benchmark for legal research systems on Indian law, a harness to run any system against it, and a public leaderboard.

![legal-bench demo](docs/demo.gif)

## Features

- **Dataset** (`apps/api/data/benchmark.json`): 35 short-answer questions on the Constitution, BNS/BNSS/BSA, contract, arbitration, family, corporate and data-protection statutes, and leading Supreme Court judgments. Each question has a gold answer and canonical citations, such as `COI:art:21`, `BNS:s:103` or `CASE:kesavananda-bharati-v-state-of-kerala-1973`.
- **Scoring:** each question scores 0.5 × citation F1 + 0.5 × answer token F1. The scores are averaged to 0–100, with a per-category breakdown. Unanswered questions score 0.
- **Harness CLI:** runs the BM25 baseline or any HTTP system (`POST {questionId, question}` returns `{answer, citations}`), scores locally, and submits.
- **API:** API-key auth for submissions, the best score per system, and per-question reports.
- **Web app** (Next.js): a leaderboard, a per-submission drill-down by category and question, and a questions page with citation codes.

| Endpoint                                | Auth       | Purpose                                                    |
| --------------------------------------- | ---------- | ---------------------------------------------------------- |
| `GET /v1/benchmark`                     | no         | Questions without gold answers                             |
| `GET /v1/leaderboard?limit=50&offset=0` | no         | Best submission per system, paginated                      |
| `POST /v1/submissions`                  | Bearer key | Score and store a submission (`Idempotency-Key` supported) |
| `GET /v1/submissions/:id`               | no         | Full per-question report                                   |
| `GET /healthz`, `/readyz`, `/metrics`   | no         | Liveness, readiness (DB, and draining), Prometheus         |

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
cd apps/web && E2E_API_KEY=lb_... pnpm e2e   # Playwright against the running stack; uses your installed Chrome
```

## Tech

The repo is a pnpm workspace with two deployables.

```
apps/api/   Express 5 API + harness CLI: TypeScript (ESM, strict), Postgres 17 via pg, zod, pino, prom-client, Sentry
  data/                     benchmark questions and the baseline's passage corpus
  src/modules/benchmark/    dataset, scoring, BM25 baseline, harness (pure) + GET /v1/benchmark
  src/modules/submissions/  routes (HTTP only) → service (logic) → repository (SQL)
  src/modules/auth/         hashed API keys
  src/modules/health/       /healthz, /readyz, /metrics
  src/lib/                  Express setup, pool, migrations, lifecycle, metrics, error tracking, idempotency
  src/app.ts                composition root; config.ts is the only reader of process.env
apps/web/   Next.js 16 (App Router, React 19, Tailwind 4): server-rendered pages that call the API
ops/prometheus/  scrape config, p95/p99 recording rules, alerts
scripts/         smoke.sh, backup.sh, restore.sh, backup-restore-test.sh
```

**Type safety:** TypeScript strict with `noUncheckedIndexedAccess`. ESLint runs with typescript-eslint's type-checked rules, including no floating promises. zod validates env at boot, every request body, and every API response the web app reads, so drift between the two apps fails loudly.

**Operations:**

- **Database pool:** bounded with connect, idle and per-statement timeouts, and idle-client errors are logged instead of crashing the process.
- **Graceful shutdown:** SIGTERM first fails readiness, then waits briefly so the load balancer stops sending traffic. It then lets in-flight requests finish, closes keep-alive sockets and the pool, all under a hard deadline. Unhandled rejections and exceptions shut down the same way and exit 1. The web container fails its health check on SIGTERM and exits 0 after a 5 s grace period.
- **HTTP timeouts** for requests, headers and keep-alive.
- **Request IDs** flow through structured logs. Prometheus metrics cover the process and per-route latency.

**Reliability:**

- **Idempotent creates:** `POST /v1/submissions` accepts an `Idempotency-Key`. A retry replays the stored response, a different body with the same key returns 422, and a concurrent duplicate returns 409. Keys are scoped per API key and kept for 24 h.
- **Transactions:** the system-name claim and the submission insert run in one transaction.
- **Pagination:** the leaderboard pages with `limit` (max 100) and `offset` (max 10,000).
- **Database pool:** the API keeps up to `DB_POOL_MAX` connections (default 10), so N replicas need N × 10 below Postgres `max_connections` (default 100).

**Monitoring and error tracking:**

- **Metrics:** per-route latency histograms, and per-dependency `dependency_up` and latency metrics.
- **Prometheus:** `ops/prometheus` records p95 and p99 per route and alerts on API down, 5xx rate above 2%, p99 above 1 s and a dependency down. Start it with `docker compose --profile monitoring up` (port 9090), or point your own Prometheus at the rules. Rules are validated with `promtool` in CI.
- **Error tracking:** set `SENTRY_DSN` to report 5xx errors and crashes to Sentry, tagged with `APP_ENV` and the release `GIT_SHA`.
- **What to watch in production:** the alerts above, the p99 latency of `POST /v1/submissions`, and `dependency_up{dependency="postgres"}`.

**Backups, staging and rollback:**

- **Backups:** `scripts/backup.sh` writes a `pg_dump` and `scripts/restore.sh` restores one. `scripts/backup-restore-test.sh` restores into a scratch database and compares row counts per table. CI runs it on every push.
- **Staging smoke test:** `scripts/smoke.sh <base-url> [api-key]` checks health, readiness and reads. With a key, it also checks a submission and its idempotent retry. CI runs it against the Compose stack, and you can point it at staging after a deploy.
- **Image and code scanning:** CI scans every image with Trivy and fails on fixable HIGH or CRITICAL CVEs. CodeQL runs on pushes, pull requests and weekly. Runtime images drop npm and corepack, and the Node base image is pinned by digest.
- **Rollback:** CI tags images with the git SHA, so you can roll back by redeploying the previous SHA. Migrations are additive only (expand, then contract), so the previous image runs against the new schema. Never drop or rename a column in the same release that stops using it.

**Security:**

- **Keys and names:** API keys are stored as SHA-256 hashes and shown once. A system name is owned by the first key that uses it.
- **Request limits:** per-IP rate limit (120/min) plus a per-key submit limit (10/min), and a 1 MB body limit.
- **Headers and CORS:** helmet on the API, with CORS limited to `CORS_ORIGINS` (none by default, since the web app calls the API server-side). The web app sets CSP `frame-ancestors`/`form-action`, X-Frame-Options and Referrer-Policy.
- **Logs and errors:** authorization, cookie and idempotency headers are redacted from logs. One error handler returns safe 4xx messages and hides 5xx details.
- **Runtime:** containers run non-root on a read-only filesystem with all capabilities dropped.
- **CI and updates:** CI runs `pnpm audit`, a circular-dependency check, lint, typecheck, build, tests, rule validation, an end-to-end stack check and Docker builds for both apps. The end-to-end check covers the smoke test, backup and restore, and a graceful stop that must exit 0. Dependabot updates npm packages, Actions and base images.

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
