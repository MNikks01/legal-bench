import type pg from "pg";
import type { ScoreReport } from "../benchmark/index.js";

export interface LeaderboardRow {
  id: string;
  systemName: string;
  overall: number;
  citationF1: number;
  answerF1: number;
  answered: number;
  total: number;
  createdAt: string;
}

export type SaveResult = { ok: true; id: string } | { ok: false; reason: "name_taken" };

/** Storage port for submissions; Postgres is the only adapter. */
export interface SubmissionStore {
  save(keyId: number, systemName: string, report: ScoreReport): Promise<SaveResult>;
  leaderboard(benchmarkVersion: string, page: { limit: number; offset: number }): Promise<LeaderboardRow[]>;
  get(id: string): Promise<(LeaderboardRow & { report: ScoreReport }) | undefined>;
}

/** Row shape as node-postgres returns it: numeric as string, timestamptz as Date. */
interface SubmissionRow {
  id: string;
  system_name: string;
  overall: string;
  citation_f1: string;
  answer_f1: string;
  answered: number;
  total: number;
  created_at: Date;
  report?: ScoreReport;
}

const toRow = (r: SubmissionRow): LeaderboardRow => ({
  id: r.id,
  systemName: r.system_name,
  overall: Number(r.overall),
  citationF1: Number(r.citation_f1),
  answerF1: Number(r.answer_f1),
  answered: r.answered,
  total: r.total,
  createdAt: r.created_at.toISOString(),
});

export class PgSubmissionStore implements SubmissionStore {
  constructor(private readonly pool: pg.Pool) {}

  /** A system name belongs to the first key that used it; claim and insert happen in one transaction. */
  async save(keyId: number, systemName: string, report: ScoreReport): Promise<SaveResult> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("INSERT INTO systems (name, api_key_id) VALUES ($1, $2) ON CONFLICT (name) DO NOTHING", [systemName, keyId]);
      const owner = await client.query<{ api_key_id: string }>("SELECT api_key_id FROM systems WHERE name = $1", [systemName]);
      if (Number(owner.rows[0]?.api_key_id) !== keyId) {
        await client.query("ROLLBACK");
        return { ok: false, reason: "name_taken" };
      }
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO submissions (system_name, benchmark_version, overall, citation_f1, answer_f1, answered, total, report)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
        [systemName, report.benchmarkVersion, report.overall, report.citationF1, report.answerF1, report.answered, report.total, report],
      );
      await client.query("COMMIT");
      return { ok: true, id: rows[0]!.id };
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }

  async leaderboard(benchmarkVersion: string, page: { limit: number; offset: number }) {
    const { rows } = await this.pool.query<SubmissionRow>(
      `SELECT * FROM (
         SELECT DISTINCT ON (system_name) id, system_name, overall, citation_f1, answer_f1, answered, total, created_at
         FROM submissions WHERE benchmark_version = $1
         ORDER BY system_name, overall DESC, created_at
       ) best ORDER BY overall DESC, created_at, id LIMIT $2 OFFSET $3`,
      [benchmarkVersion, page.limit, page.offset],
    );
    return rows.map(toRow);
  }

  async get(id: string) {
    const { rows } = await this.pool.query<SubmissionRow>("SELECT * FROM submissions WHERE id = $1", [id]);
    const row = rows[0];
    return row?.report ? { ...toRow(row), report: row.report } : undefined;
  }
}
