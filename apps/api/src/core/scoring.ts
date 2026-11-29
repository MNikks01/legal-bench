import type { Benchmark, Submission } from "./schema.js";

const STOPWORDS = new Set([
  "a",
  "an",
  "the",
  "of",
  "and",
  "or",
  "to",
  "in",
  "is",
  "be",
  "for",
  "by",
  "under",
  "which",
  "with",
  "on",
  "as",
  "it",
  "its",
]);

export const normalizeCitation = (c: string) => c.toLowerCase().replace(/\s+/g, "");

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((t) => t && !STOPWORDS.has(t));
}

/** SQuAD-style bag-of-tokens F1. */
export function tokenF1(predicted: string, gold: string): number {
  const p = tokenize(predicted);
  const g = tokenize(gold);
  if (p.length === 0 || g.length === 0) return 0;
  const counts = new Map<string, number>();
  for (const t of g) counts.set(t, (counts.get(t) ?? 0) + 1);
  let overlap = 0;
  for (const t of p) {
    const n = counts.get(t) ?? 0;
    if (n > 0) {
      overlap++;
      counts.set(t, n - 1);
    }
  }
  if (overlap === 0) return 0;
  const precision = overlap / p.length;
  const recall = overlap / g.length;
  return (2 * precision * recall) / (precision + recall);
}

export function citationPRF(predicted: string[], gold: string[]) {
  const p = new Set(predicted.map(normalizeCitation));
  const g = new Set(gold.map(normalizeCitation));
  const hits = [...p].filter((c) => g.has(c)).length;
  const precision = p.size ? hits / p.size : 0;
  const recall = g.size ? hits / g.size : 0;
  const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;
  return { precision, recall, f1 };
}

export interface QuestionResult {
  questionId: string;
  answered: boolean;
  citationPrecision: number;
  citationRecall: number;
  citationF1: number;
  answerF1: number;
  score: number;
}

export interface ScoreReport {
  benchmarkVersion: string;
  overall: number;
  citationF1: number;
  answerF1: number;
  answered: number;
  total: number;
  byCategory: Record<string, number>;
  results: QuestionResult[];
}

const round = (x: number) => Math.round(x * 10000) / 100; // 0..1 -> 0..100, 2 dp
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

/** Scores a submission against every benchmark question; unanswered questions score 0, unknown ids are ignored. */
export function scoreSubmission(benchmark: Benchmark, submission: Pick<Submission, "answers">): ScoreReport {
  const byId = new Map<string, Submission["answers"][number]>();
  for (const a of submission.answers) if (!byId.has(a.questionId)) byId.set(a.questionId, a);

  const results: QuestionResult[] = benchmark.questions.map((q) => {
    const a = byId.get(q.id);
    const c = a ? citationPRF(a.citations, q.citations) : { precision: 0, recall: 0, f1: 0 };
    const answerF1 = a ? tokenF1(a.answer, q.answer) : 0;
    return {
      questionId: q.id,
      answered: Boolean(a),
      citationPrecision: c.precision,
      citationRecall: c.recall,
      citationF1: c.f1,
      answerF1,
      score: 0.5 * c.f1 + 0.5 * answerF1,
    };
  });

  const categories = new Map<string, number[]>();
  benchmark.questions.forEach((q, i) => {
    const list = categories.get(q.category) ?? [];
    list.push(results[i]!.score);
    categories.set(q.category, list);
  });

  return {
    benchmarkVersion: benchmark.version,
    overall: round(mean(results.map((r) => r.score))),
    citationF1: round(mean(results.map((r) => r.citationF1))),
    answerF1: round(mean(results.map((r) => r.answerF1))),
    answered: results.filter((r) => r.answered).length,
    total: results.length,
    byCategory: Object.fromEntries([...categories].map(([k, v]) => [k, round(mean(v))])),
    results,
  };
}
