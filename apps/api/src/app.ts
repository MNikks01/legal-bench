import express from "express";
import type pg from "pg";
import type { Config } from "./config.js";
import { bearerAuth, createBaseApp, finish, ipKey, perMinute } from "./lib/http.js";
import { idempotency } from "./lib/idempotency.js";
import { createMetrics, type Metrics } from "./lib/metrics.js";
import { ApiKeyRepository, hashKey } from "./modules/auth/repository.js";
import { loadBenchmark, type Benchmark } from "./modules/benchmark/index.js";
import { benchmarkRoutes } from "./modules/benchmark/routes.js";
import { healthRoutes } from "./modules/health/routes.js";
import { PgSubmissionStore } from "./modules/submissions/repository.js";
import { submissionRoutes } from "./modules/submissions/routes.js";
import { SubmissionService } from "./modules/submissions/service.js";

export interface AppDeps {
  config: Pick<Config, "LOG_LEVEL" | "RATE_LIMIT_PER_MINUTE" | "SUBMIT_LIMIT_PER_MINUTE" | "TRUST_PROXY" | "CORS_ORIGINS">;
  pool: pg.Pool;
  benchmark?: Benchmark;
  metrics?: Metrics;
  /** True once shutdown has begun, so readiness fails while in-flight requests drain. */
  isShuttingDown?: () => boolean;
}

/** Composition root: wires modules together. HTTP lives in routes, logic in services, SQL in repositories. */
export function buildApp({ config, pool, benchmark = loadBenchmark(), metrics = createMetrics(), isShuttingDown = () => false }: AppDeps) {
  const app = createBaseApp({
    logLevel: config.LOG_LEVEL,
    trustProxy: config.TRUST_PROXY,
    corsOrigins: config.CORS_ORIGINS,
    httpDuration: metrics.httpDuration,
  });
  const keys = new ApiKeyRepository(pool);

  app.use(healthRoutes({ metrics, isShuttingDown, ping: () => pool.query("SELECT 1") }));
  app.use(perMinute(config.RATE_LIMIT_PER_MINUTE));
  app.use(express.json({ limit: "1mb" }));
  app.use(benchmarkRoutes(benchmark));
  app.use(
    submissionRoutes({
      service: new SubmissionService(new PgSubmissionStore(pool), benchmark),
      authenticate: bearerAuth((k) => keys.findActiveId(k)),
      submitLimit: perMinute(config.SUBMIT_LIMIT_PER_MINUTE, (req) =>
        req.headers.authorization ? hashKey(req.headers.authorization) : ipKey(req),
      ),
      idempotency: idempotency(pool),
    }),
  );
  return finish(app);
}
