import { createHash, randomBytes } from "node:crypto";
import type pg from "pg";
import type { ScoreReport } from "../core/index.js";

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

/** Storage port the HTTP layer depends on; Postgres is the only adapter. */
export interface Repository {
  findActiveKeyId(rawKey: string): Promise<number | undefined>;
  saveSubmission(keyId: number, systemName: string, report: ScoreReport): Promise<SaveResult>;
  leaderboard(benchmarkVersion: string, limit: number): Promise<LeaderboardRow[]>;
  getSubmission(id: string): Promise<(LeaderboardRow & { report: ScoreReport }) | undefined>;
  ping(): Promise<void>;
}

export const hashKey = (raw: string) => createHash("sha256").update(raw).digest("hex");
export const generateKey = () => `lb_${randomBytes(32).toString("base64url")}`;

const toRow = (r: Record<string, unknown>): LeaderboardRow => ({
  id: r.id as string,
  systemName: r.system_name as string,
  overall: Number(r.overall),
  citationF1: Number(r.citation_f1),
  answerF1: Number(r.answer_f1),
  answered: r.answered as number,
  total: r.total as number,
  createdAt: (r.created_at as Date).toISOString(),
});

export class PgRepository implements Repository {
  constructor(private readonly pool: pg.Pool) {}

  async createKey(name: string): Promise<string> {
    const raw = generateKey();
    await this.pool.query("INSERT INTO api_keys (name, key_hash) VALUES ($1, $2)", [name, hashKey(raw)]);
    return raw;
  }

  async findActiveKeyId(rawKey: string) {
    const { rows } = await this.pool.query<{ id: string }>("SELECT id FROM api_keys WHERE key_hash = $1 AND revoked_at IS NULL", [
      hashKey(rawKey),
    ]);
    return rows[0] ? Number(rows[0].id) : undefined;
  }

  async saveSubmission(keyId: number, systemName: string, report: ScoreReport): Promise<SaveResult> {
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

  async leaderboard(benchmarkVersion: string, limit: number) {
    const { rows } = await this.pool.query(
      `SELECT * FROM (
         SELECT DISTINCT ON (system_name) id, system_name, overall, citation_f1, answer_f1, answered, total, created_at
         FROM submissions WHERE benchmark_version = $1
         ORDER BY system_name, overall DESC, created_at
       ) best ORDER BY overall DESC, created_at LIMIT $2`,
      [benchmarkVersion, limit],
    );
    return rows.map(toRow);
  }

  async getSubmission(id: string) {
    const { rows } = await this.pool.query<Record<string, unknown>>("SELECT * FROM submissions WHERE id = $1", [id]);
    const row = rows[0];
    return row ? { ...toRow(row), report: row.report as ScoreReport } : undefined;
  }

  async ping() {
    await this.pool.query("SELECT 1");
  }
}
