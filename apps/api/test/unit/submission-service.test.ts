import { describe, expect, it } from "vitest";
import { loadBenchmark } from "../../src/modules/benchmark/index.js";
import type { SubmissionStore } from "../../src/modules/submissions/repository.js";
import { SubmissionService } from "../../src/modules/submissions/service.js";

const bench = loadBenchmark();
const store = (save: SubmissionStore["save"]): SubmissionStore => ({
  save,
  leaderboard: () => Promise.resolve([]),
  get: () => Promise.resolve(undefined),
});

describe("SubmissionService", () => {
  it("scores before saving and returns the summary without per-question results", async () => {
    let saved: unknown;
    const service = new SubmissionService(
      store((_k, _n, report) => {
        saved = report;
        return Promise.resolve({ ok: true, id: "id-1" });
      }),
      bench,
    );
    const result = await service.submit(7, { systemName: "s", answers: [] });
    expect(result).toMatchObject({ ok: true, id: "id-1", summary: { overall: 0, total: bench.questions.length } });
    expect(result.ok && "results" in result.summary).toBe(false);
    expect(saved).toHaveProperty("results");
  });

  it("passes a name conflict through", async () => {
    const service = new SubmissionService(
      store(() => Promise.resolve({ ok: false, reason: "name_taken" })),
      bench,
    );
    expect(await service.submit(7, { systemName: "s", answers: [] })).toEqual({ ok: false, reason: "name_taken" });
  });
});
