import { Router } from "express";
import { publicBenchmark } from "./data.js";
import type { Benchmark } from "./schema.js";

/** Questions without gold answers or citations. */
export function benchmarkRoutes(benchmark: Benchmark): Router {
  const view = publicBenchmark(benchmark);
  return Router().get("/v1/benchmark", (_req, res) => void res.json(view));
}
