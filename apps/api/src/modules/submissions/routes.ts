import { Router, type RequestHandler } from "express";
import { z } from "zod";
import { SubmissionSchema } from "../benchmark/index.js";
import { IdParams, PageQuery } from "./schemas.js";
import type { SubmissionService } from "./service.js";

export function submissionRoutes(deps: {
  service: SubmissionService;
  authenticate: RequestHandler;
  submitLimit: RequestHandler;
  idempotency: RequestHandler;
}): Router {
  const { service } = deps;
  const router = Router();

  router.get("/v1/leaderboard", async (req, res) => {
    const page = PageQuery.parse(req.query);
    res.json({
      benchmark: { id: service.benchmark.id, version: service.benchmark.version },
      ...page,
      entries: await service.leaderboard(page),
    });
  });

  router.get("/v1/submissions/:id", async (req, res) => {
    const params = IdParams.safeParse(req.params);
    const sub = params.success ? await service.get(params.data.id) : undefined;
    if (!sub) return void res.status(404).json({ error: "Not found" });
    res.json(sub);
  });

  router.post("/v1/submissions", deps.submitLimit, deps.authenticate, deps.idempotency, async (req, res) => {
    const parsed = SubmissionSchema.safeParse(req.body);
    if (!parsed.success) return void res.status(400).json({ error: "Invalid submission", issues: z.treeifyError(parsed.error) });
    const result = await service.submit(res.locals.apiKeyId!, parsed.data);
    if (!result.ok) return void res.status(409).json({ error: "System name is registered to another API key" });
    res.status(201).json({ id: result.id, systemName: parsed.data.systemName, ...result.summary });
  });

  return router;
}
