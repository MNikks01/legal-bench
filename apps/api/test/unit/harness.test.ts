import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { baselineTarget, httpTarget, loadBenchmark, runHarness, scoreSubmission } from "../../src/modules/benchmark/index.js";

describe("baseline", () => {
  it("answers every question and beats zero but not gold", async () => {
    const sub = await runHarness(baselineTarget(), "bm25");
    const r = scoreSubmission(loadBenchmark(), sub);
    expect(sub.answers).toHaveLength(r.total);
    expect(r.overall).toBeGreaterThan(20);
    expect(r.overall).toBeLessThan(100);
  });
});

describe("httpTarget", () => {
  let url: string;
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const { questionId } = JSON.parse(body);
      if (questionId === "q002") {
        res.writeHead(500).end();
        return;
      }
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ answer: "Article 21", citations: ["COI:art:21"] }));
    });
  });
  beforeAll(async () => {
    await new Promise<void>((r) => server.listen(0, r));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  it("collects answers and turns failures into empty answers", async () => {
    const sub = await runHarness(httpTarget(url), "stub");
    expect(sub.answers.find((a) => a.questionId === "q001")).toEqual({
      questionId: "q001",
      answer: "Article 21",
      citations: ["COI:art:21"],
    });
    expect(sub.answers.find((a) => a.questionId === "q002")).toEqual({ questionId: "q002", answer: "", citations: [] });
  });
});
