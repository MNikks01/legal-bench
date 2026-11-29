import express from "express";
import { collectDefaultMetrics, Histogram, Registry } from "prom-client";
import { z } from "zod";
import type { Config } from "../config.js";
import { loadBenchmark, publicBenchmark, scoreSubmission, SubmissionSchema, type Benchmark } from "../core/index.js";
import { hashKey, type Repository } from "../db/repository.js";
import { bearerAuth, createBaseApp, finish, perMinute } from "./http.js";

export interface AppDeps {
  config: Pick<Config, "LOG_LEVEL" | "RATE_LIMIT_PER_MINUTE" | "SUBMIT_LIMIT_PER_MINUTE" | "TRUST_PROXY">;
  repo: Repository;
  benchmark?: Benchmark;
  /** True once shutdown has begun, so readiness fails while in-flight requests drain. */
  isShuttingDown?: () => boolean;
}

const LimitQuery = z.object({ limit: z.coerce.number().int().min(1).max(100).default(50) });
const IdParams = z.object({ id: z.uuid() });

export function buildApp({ config, repo, benchmark = loadBenchmark(), isShuttingDown = () => false }: AppDeps) {
  const registry = new Registry();
  collectDefaultMetrics({ register: registry });
  const httpDuration = new Histogram({
    name: "http_request_duration_seconds",
    help: "HTTP request duration",
    labelNames: ["method", "route", "status_code"],
    registers: [registry],
  });

  const app = createBaseApp({ logLevel: config.LOG_LEVEL, trustProxy: config.TRUST_PROXY, httpDuration });
  const authenticate = bearerAuth((k) => repo.findActiveKeyId(k));

  // Operational endpoints sit before the rate limiter.
  app.get("/healthz", (_req, res) => void res.json({ status: "ok" }));
  app.get("/readyz", async (_req, res) => {
    if (isShuttingDown()) return void res.status(503).json({ status: "shutting_down" });
    try {
      await repo.ping();
      res.json({ status: "ready" });
    } catch {
      res.status(503).json({ status: "unavailable" });
    }
  });
  app.get("/metrics", async (_req, res) => void res.type(registry.contentType).send(await registry.metrics()));

  app.use(perMinute(config.RATE_LIMIT_PER_MINUTE));
  app.use(express.json({ limit: "1mb" }));

  const publicView = publicBenchmark(benchmark);
  app.get("/v1/benchmark", (_req, res) => void res.json(publicView));

  app.get("/v1/leaderboard", async (req, res) => {
    const { limit } = LimitQuery.parse(req.query);
    res.json({ benchmark: { id: benchmark.id, version: benchmark.version }, entries: await repo.leaderboard(benchmark.version, limit) });
  });

  app.get("/v1/submissions/:id", async (req, res) => {
    const params = IdParams.safeParse(req.params);
    const sub = params.success ? await repo.getSubmission(params.data.id) : undefined;
    if (!sub) return void res.status(404).json({ error: "Not found" });
    res.json(sub);
  });

  const submitLimit = perMinute(config.SUBMIT_LIMIT_PER_MINUTE, (req) => hashKey(req.headers.authorization ?? `ip:${req.ip}`));
  app.post("/v1/submissions", submitLimit, authenticate, async (req, res) => {
    const parsed = SubmissionSchema.safeParse(req.body);
    if (!parsed.success) return void res.status(400).json({ error: "Invalid submission", issues: z.treeifyError(parsed.error) });
    const report = scoreSubmission(benchmark, parsed.data);
    const saved = await repo.saveSubmission(res.locals.apiKeyId!, parsed.data.systemName, report);
    if (!saved.ok) return void res.status(409).json({ error: "System name is registered to another API key" });
    const { results: _results, ...summary } = report;
    res.status(201).json({ id: saved.id, systemName: parsed.data.systemName, ...summary });
  });

  return finish(app);
}
