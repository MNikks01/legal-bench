import { describe, expect, it } from "vitest";
import {
  citationPRF,
  loadBenchmark,
  normalizeCitation,
  publicBenchmark,
  scoreSubmission,
  tokenF1,
} from "../../src/modules/benchmark/index.js";

describe("tokenF1", () => {
  it("is 1 for identical text, ignoring case, punctuation and stopwords", () => {
    expect(tokenF1("The Article 21!", "article 21")).toBe(1);
  });
  it("is 0 for disjoint or empty text", () => {
    expect(tokenF1("cheque", "murder")).toBe(0);
    expect(tokenF1("", "murder")).toBe(0);
  });
  it("gives partial credit", () => {
    expect(tokenF1("article 21 liberty", "article 21")).toBeCloseTo(0.8);
  });
});

describe("citationPRF", () => {
  it("normalises case and whitespace", () => {
    expect(normalizeCitation(" COI: Art:21A ")).toBe("coi:art:21a");
    expect(citationPRF(["coi:art:21"], ["COI:art:21"]).f1).toBe(1);
  });
  it("penalises extra and missing citations", () => {
    const r = citationPRF(["COI:art:21", "COI:art:14"], ["COI:art:21", "CASE:x"]);
    expect(r).toEqual({ precision: 0.5, recall: 0.5, f1: 0.5 });
  });
  it("dedupes predictions so repeats cannot inflate precision", () => {
    expect(citationPRF(["COI:art:21", "coi:art:21"], ["COI:art:21"]).precision).toBe(1);
  });
});

describe("scoreSubmission", () => {
  const bench = loadBenchmark();

  it("scores the gold answers 100", () => {
    const gold = bench.questions.map((q) => ({ questionId: q.id, answer: q.answer, citations: q.citations }));
    const r = scoreSubmission(bench, { answers: gold });
    expect(r.overall).toBe(100);
    expect(r.answered).toBe(r.total);
  });

  it("scores an empty submission 0 and ignores unknown or duplicate ids", () => {
    const q = bench.questions[0]!;
    const r = scoreSubmission(bench, {
      answers: [
        { questionId: "nope", answer: q.answer, citations: q.citations },
        { questionId: q.id, answer: "", citations: [] },
        { questionId: q.id, answer: q.answer, citations: q.citations },
      ],
    });
    expect(r.overall).toBe(0);
    expect(r.answered).toBe(1);
  });
});

describe("dataset", () => {
  it("has unique ids and canonical citations", () => {
    const ids = bench().questions.map((q) => q.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const q of bench().questions) for (const c of q.citations) expect(c).toMatch(/^[A-Z0-9]+:[a-z0-9-]+(:[0-9A-Z]+)?$/);
  });
  it("public view hides gold answers", () => {
    const q = publicBenchmark().questions[0]!;
    expect(q).not.toHaveProperty("answer");
    expect(q).not.toHaveProperty("citations");
  });
});

function bench() {
  return loadBenchmark();
}
