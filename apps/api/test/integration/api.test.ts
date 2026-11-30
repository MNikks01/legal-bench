import { loadBenchmark } from "../../src/modules/benchmark/index.js";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp, type AppDeps } from "../../src/app.js";
import { migrate } from "../../src/lib/migrate.js";
import { ApiKeyRepository } from "../../src/modules/auth/repository.js";
import { inject } from "../inject.js";

const adminUrl = process.env.DATABASE_URL;
const dbName = `lb_test_${process.pid}_${Date.now()}`;
const config: AppDeps["config"] = {
  LOG_LEVEL: "silent",
  RATE_LIMIT_PER_MINUTE: 1000,
  SUBMIT_LIMIT_PER_MINUTE: 4,
  TRUST_PROXY: false,
  CORS_ORIGINS: ["https://leaderboard.example"],
};

describe.skipIf(!adminUrl)("API (Postgres)", () => {
  let admin: pg.Pool;
  let pool: pg.Pool;
  let app: ReturnType<typeof buildApp>;
  let keyA: string;
  let keyB: string;
  let keyC: string;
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
    expect(await migrate(pool)).toEqual(["001_init.sql", "002_idempotency.sql"]);
    expect(await migrate(pool)).toEqual([]);
    const keys = new ApiKeyRepository(pool);
    keyA = await keys.create("team-a");
    keyB = await keys.create("team-b");
    keyC = await keys.create("team-c");
    app = buildApp({ config, pool });
  });

  afterAll(async () => {
    await pool?.end();
    await admin?.query(`DROP DATABASE IF EXISTS ${dbName}`);
    await admin?.end();
  });

  it("fails readiness once shutdown starts so traffic drains", async () => {
    let stopping = false;
    const draining = buildApp({ config, pool, isShuttingDown: () => stopping });
    expect((await inject(draining, "/readyz")).statusCode).toBe(200);
    stopping = true;
    expect((await inject(draining, "/readyz")).json()).toEqual({ status: "shutting_down" });
  });

  it("reports health, readiness and metrics", async () => {
    expect((await inject(app, "/healthz")).json()).toEqual({ status: "ok" });
    expect((await inject(app, "/readyz")).statusCode).toBe(200);
    const metrics = await inject(app, "/metrics");
    expect(metrics.body).toContain("http_request_duration_seconds");
    expect(metrics.body).toMatch(/dependency_up\{dependency="postgres"\} 1/);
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

  describe("with a higher submit limit", () => {
    let roomy: ReturnType<typeof buildApp>;
    beforeAll(() => {
      roomy = buildApp({ config: { ...config, SUBMIT_LIMIT_PER_MINUTE: 1000 }, pool });
    });
    const post = (headers: Record<string, string>, payload: object) =>
      inject(roomy, { method: "POST", url: "/v1/submissions", headers, payload });

    it("replays an Idempotency-Key retry instead of creating a duplicate", async () => {
      const body = { systemName: "idem-system", answers: [] };
      const headers = { ...auth(keyC), "idempotency-key": "retry-0001" };
      const first = await post(headers, body);
      const retry = await post(headers, body);
      expect(first.statusCode).toBe(201);
      expect(retry.statusCode).toBe(201);
      expect(retry.json().id).toBe(first.json().id);
      expect(retry.headers["idempotent-replayed"]).toBe("true");
      expect((await post(headers, { ...body, answers: [{ questionId: "q001", answer: "x", citations: [] }] })).statusCode).toBe(422);
      expect((await post({ ...auth(keyC), "idempotency-key": "bad key!" }, body)).statusCode).toBe(400);
      const { rows } = await pool.query<{ n: string }>("SELECT count(*) AS n FROM submissions WHERE system_name = 'idem-system'");
      expect(rows[0]!.n).toBe("1");
    });

    it("scopes idempotency keys to the API key", async () => {
      const res = await post({ ...auth(keyB), "idempotency-key": "retry-0001" }, { systemName: "team-b-system", answers: [] });
      expect(res.statusCode).toBe(201);
      expect(res.headers["idempotent-replayed"]).toBeUndefined();
    });

    it("paginates the leaderboard", async () => {
      const all = (await inject(roomy, "/v1/leaderboard?limit=100")).json().entries;
      const second = (await inject(roomy, "/v1/leaderboard?limit=1&offset=1")).json();
      expect(second).toMatchObject({ limit: 1, offset: 1 });
      expect(second.entries).toEqual([all[1]]);
      expect((await inject(roomy, "/v1/leaderboard?limit=1000")).statusCode).toBe(400);
    });
  });

  it("allows CORS only for configured origins", async () => {
    const allowed = await inject(app, { url: "/v1/leaderboard", headers: { origin: "https://leaderboard.example" } });
    expect(allowed.headers["access-control-allow-origin"]).toBe("https://leaderboard.example");
    const denied = await inject(app, { url: "/v1/leaderboard", headers: { origin: "https://evil.example" } });
    expect(denied.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("returns safe errors for bad JSON and unknown routes", async () => {
    const bad = await inject(app, {
      method: "POST",
      url: "/v1/submissions",
      headers: { ...auth(keyC), "content-type": "application/json" },
      payload: "{nope",
    });
    expect(bad.statusCode).toBe(400);
    expect(bad.json()).toEqual({ error: "Invalid JSON body" });
    expect((await inject(app, "/v1/nope")).json()).toEqual({ error: "Not found" });
  });

  it("reports not ready when the database is unreachable", async () => {
    const deadPool = new pg.Pool({ connectionString: "postgres://x:y@127.0.0.1:1/none", connectionTimeoutMillis: 500 });
    const down = buildApp({ config, pool: deadPool });
    expect((await inject(down, "/readyz")).statusCode).toBe(503);
    expect((await inject(down, "/metrics")).body).toMatch(/dependency_up\{dependency="postgres"\} 0/);
    await deadPool.end();
  });
});
