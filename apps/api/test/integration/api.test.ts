import { loadBenchmark } from "../../src/core/index.js";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../src/api/app.js";
import { inject } from "../inject.js";
import { migrate } from "../../src/db/migrate.js";
import { PgRepository } from "../../src/db/repository.js";

const adminUrl = process.env.DATABASE_URL;
const dbName = `lb_test_${process.pid}_${Date.now()}`;

describe.skipIf(!adminUrl)("API (Postgres)", () => {
  let admin: pg.Pool;
  let pool: pg.Pool;
  let app: ReturnType<typeof buildApp>;
  let keyA: string;
  let keyB: string;
  const bench = loadBenchmark();
  const gold = {
    systemName: "gold-oracle",
    answers: bench.questions.map((q) => ({ questionId: q.id, answer: q.answer, citations: q.citations })),
  };
  const auth = (k: string) => ({ authorization: `Bearer ${k}` });

  beforeAll(async () => {
    admin = new pg.Pool({ connectionString: adminUrl });
    await admin.query(`CREATE DATABASE ${dbName}`);
    const url = new URL(adminUrl!);
    url.pathname = `/${dbName}`;
    pool = new pg.Pool({ connectionString: url.toString() });
    expect(await migrate(pool)).toEqual(["001_init.sql"]);
    expect(await migrate(pool)).toEqual([]);
    const repo = new PgRepository(pool);
    keyA = await repo.createKey("team-a");
    keyB = await repo.createKey("team-b");
    app = buildApp({ config: { LOG_LEVEL: "silent", RATE_LIMIT_PER_MINUTE: 1000, SUBMIT_LIMIT_PER_MINUTE: 4, TRUST_PROXY: false }, repo });
  });

  afterAll(async () => {
    await pool?.end();
    await admin?.query(`DROP DATABASE IF EXISTS ${dbName}`);
    await admin?.end();
  });

  it("fails readiness once shutdown starts so traffic drains", async () => {
    let stopping = false;
    const draining = buildApp({
      config: { LOG_LEVEL: "silent", RATE_LIMIT_PER_MINUTE: 1000, SUBMIT_LIMIT_PER_MINUTE: 4, TRUST_PROXY: false },
      repo: new PgRepository(pool),
      isShuttingDown: () => stopping,
    });
    expect((await inject(draining, "/readyz")).statusCode).toBe(200);
    stopping = true;
    expect((await inject(draining, "/readyz")).json()).toEqual({ status: "shutting_down" });
  });

  it("reports health, readiness and metrics", async () => {
    expect((await inject(app, "/healthz")).json()).toEqual({ status: "ok" });
    expect((await inject(app, "/readyz")).statusCode).toBe(200);
    const metrics = await inject(app, "/metrics");
    expect(metrics.body).toContain("http_request_duration_seconds");
  });

  it("serves questions without gold answers", async () => {
    const res = await inject(app, "/v1/benchmark");
    expect(res.json().questions).toHaveLength(bench.questions.length);
    expect(res.body).not.toContain(bench.questions[0]!.answer);
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
  });

  it("rejects submissions without a valid key", async () => {
    expect((await inject(app, { method: "POST", url: "/v1/submissions", payload: gold })).statusCode).toBe(401);
    expect((await inject(app, { method: "POST", url: "/v1/submissions", headers: auth("lb_wrong"), payload: gold })).statusCode).toBe(401);
  });

  it("rejects malformed submissions", async () => {
    const res = await inject(app, {
      method: "POST",
      url: "/v1/submissions",
      headers: auth(keyA),
      payload: { systemName: "<script>", answers: "x" },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe("Invalid submission");
  });

  it("rejects oversized bodies", async () => {
    const res = await inject(app, {
      method: "POST",
      url: "/v1/submissions",
      headers: { ...auth(keyA), "content-type": "application/json" },
      payload: `{"x":"${"a".repeat(1_100_000)}"}`,
    });
    expect(res.statusCode).toBe(413);
  });

  it("scores, stores and ranks a submission", async () => {
    const res = await inject(app, { method: "POST", url: "/v1/submissions", headers: auth(keyA), payload: gold });
    expect(res.statusCode).toBe(201);
    const body = res.json();
    expect(body.overall).toBe(100);
    expect(body).not.toHaveProperty("results");

    const weak = { systemName: "empty-system", answers: [] };
    expect((await inject(app, { method: "POST", url: "/v1/submissions", headers: auth(keyA), payload: weak })).statusCode).toBe(201);

    const board = (await inject(app, "/v1/leaderboard")).json();
    expect(board.entries.map((e: { systemName: string }) => e.systemName)).toEqual(["gold-oracle", "empty-system"]);

    const detail = await inject(app, `/v1/submissions/${body.id}`);
    expect(detail.json().report.results).toHaveLength(bench.questions.length);
    expect((await inject(app, "/v1/submissions/not-a-uuid")).statusCode).toBe(404);
  });

  it("stops one key from posting under another key's system name", async () => {
    const res = await inject(app, { method: "POST", url: "/v1/submissions", headers: auth(keyB), payload: gold });
    expect(res.statusCode).toBe(409);
  });

  it("rate-limits submissions per key", async () => {
    // keyA has used 3 of 4 (one 400 and two 201s); keyB used 1.
    const statuses: number[] = [];
    for (let i = 0; i < 3; i++)
      statuses.push((await inject(app, { method: "POST", url: "/v1/submissions", headers: auth(keyA), payload: gold })).statusCode);
    expect(statuses).toContain(429);
  });
});
