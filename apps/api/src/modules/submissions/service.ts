import { scoreSubmission, type Benchmark, type Submission } from "../benchmark/index.js";
import type { SubmissionStore } from "./repository.js";

export type SubmitResult =
  { ok: true; id: string; summary: Omit<ReturnType<typeof scoreSubmission>, "results"> } | { ok: false; reason: "name_taken" };

/** Scores submissions against the benchmark and serves the leaderboard. No HTTP or SQL here. */
export class SubmissionService {
  constructor(
    private readonly store: SubmissionStore,
    readonly benchmark: Benchmark,
  ) {}

  async submit(keyId: number, submission: Submission): Promise<SubmitResult> {
    const report = scoreSubmission(this.benchmark, submission);
    const saved = await this.store.save(keyId, submission.systemName, report);
    if (!saved.ok) return saved;
    const { results: _results, ...summary } = report;
    return { ok: true, id: saved.id, summary };
  }

  leaderboard(page: { limit: number; offset: number }) {
    return this.store.leaderboard(this.benchmark.version, page);
  }

  get(id: string) {
    return this.store.get(id);
  }
}
