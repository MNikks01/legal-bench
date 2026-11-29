# products

pnpm + Turborepo monorepo. One product per day; each is an app in `apps/` with shared code in `packages/`.

| Product | Code | README |
| --- | --- | --- |
| Indian legal QA benchmark + leaderboard | `packages/legal-bench`, `apps/legal-bench-api` | [apps/legal-bench-api/README.md](apps/legal-bench-api/README.md) |

```bash
pnpm install
pnpm build && pnpm typecheck
DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres pnpm test   # integration tests skip without it
```

Requires Node 24, pnpm 12, Docker.
