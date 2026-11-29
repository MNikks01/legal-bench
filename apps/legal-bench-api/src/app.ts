import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import { loadBenchmark, publicBenchmark, scoreSubmission, SubmissionSchema, type Benchmark } from "@products/legal-bench";
import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";
import { collectDefaultMetrics, Histogram, Registry } from "prom-client";
import { z } from "zod";
import type { Config } from "./config.js";
import { leaderboardPage } from "./html.js";
import { hashKey, type Repository } from "./repository.js";

export interface AppDeps {
  config: Pick<Config, "LOG_LEVEL" | "RATE_LIMIT_PER_MINUTE" | "SUBMIT_LIMIT_PER_MINUTE" | "TRUST_PROXY">;
  repo: Repository;
  benchmark?: Benchmark;
}

declare module "fastify" {
  interface FastifyRequest {
    apiKeyId?: number;
  }
}

const LimitQuery = z.object({ limit: z.coerce.number().int().min(1).max(100).default(50) });
const IdParams = z.object({ id: z.uuid() });

export async function buildApp({ config, repo, benchmark = loadBenchmark() }: AppDeps) {
  const app = Fastify({
    logger: { level: config.LOG_LEVEL, redact: ["req.headers.authorization"] },
    bodyLimit: 1024 * 1024,
    trustProxy: config.TRUST_PROXY,
    requestIdHeader: "x-request-id",
  });

  const registry = new Registry();
  collectDefaultMetrics({ register: registry });
  const httpDuration = new Histogram({
    name: "http_request_duration_seconds",
    help: "HTTP request duration",
    labelNames: ["method", "route", "status_code"],
    registers: [registry],
  });
  app.addHook("onResponse", async (req, reply) => {
    httpDuration.observe({ method: req.method, route: req.routeOptions.url ?? "unmatched", status_code: reply.statusCode }, reply.elapsedTime / 1000);
  });

  await app.register(helmet);
  await app.register(rateLimit, { max: config.RATE_LIMIT_PER_MINUTE, timeWindow: "1 minute" });

  app.setErrorHandler((err: { statusCode?: number; message: string }, req, reply) => {
    const status = err.statusCode ?? 500;
    if (status >= 500) req.log.error({ err }, "request failed");
    reply.status(status).send({ error: status >= 500 ? "Internal Server Error" : err.message });
  });

  const authenticate = async (req: FastifyRequest, reply: FastifyReply) => {
    const match = /^Bearer (\S+)$/.exec(req.headers.authorization ?? "");
    const keyId = match ? await repo.findActiveKeyId(match[1]!) : undefined;
    if (keyId === undefined) return reply.status(401).send({ error: "Missing or invalid API key" });
    req.apiKeyId = keyId;
  };

  app.get("/healthz", { config: { rateLimit: false } }, async () => ({ status: "ok" }));
  app.get("/readyz", { config: { rateLimit: false } }, async (_req, reply) => {
    try {
      await repo.ping();
      return { status: "ready" };
    } catch {
      return reply.status(503).send({ status: "unavailable" });
    }
  });
  app.get("/metrics", { config: { rateLimit: false } }, async (_req, reply) => reply.type(registry.contentType).send(await registry.metrics()));

  const publicView = publicBenchmark(benchmark);
  app.get("/v1/benchmark", async () => publicView);

  app.get("/v1/leaderboard", async (req) => {
    const { limit } = LimitQuery.parse(req.query);
    return { benchmark: { id: benchmark.id, version: benchmark.version }, entries: await repo.leaderboard(benchmark.version, limit) };
  });

  app.get("/v1/submissions/:id", async (req, reply) => {
    const params = IdParams.safeParse(req.params);
    const sub = params.success ? await repo.getSubmission(params.data.id) : undefined;
    return sub ?? reply.status(404).send({ error: "Not found" });
  });

  app.post(
    "/v1/submissions",
    {
      preHandler: authenticate,
      config: {
        rateLimit: {
          max: config.SUBMIT_LIMIT_PER_MINUTE,
          timeWindow: "1 minute",
          keyGenerator: (req: FastifyRequest) => hashKey(req.headers.authorization ?? req.ip),
        },
      },
    },
    async (req, reply) => {
      const parsed = SubmissionSchema.safeParse(req.body);
      if (!parsed.success) return reply.status(400).send({ error: "Invalid submission", issues: z.treeifyError(parsed.error) });
      const report = scoreSubmission(benchmark, parsed.data);
      const saved = await repo.saveSubmission(req.apiKeyId!, parsed.data.systemName, report);
      if (!saved.ok) return reply.status(409).send({ error: "System name is registered to another API key" });
      const { results: _results, ...summary } = report;
      return reply.status(201).send({ id: saved.id, systemName: parsed.data.systemName, ...summary });
    },
  );

  app.get("/", async (_req, reply) => reply.type("text/html; charset=utf-8").send(leaderboardPage(benchmark, await repo.leaderboard(benchmark.version, 100))));

  return app;
}
