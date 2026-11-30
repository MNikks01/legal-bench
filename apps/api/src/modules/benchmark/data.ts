import { readFileSync } from "node:fs";
import { BenchmarkSchema, type Benchmark } from "./schema.js";

const dataUrl = (file: string) => new URL(`../../../data/${file}`, import.meta.url);

let cached: Benchmark | undefined;

export function loadBenchmark(): Benchmark {
  cached ??= BenchmarkSchema.parse(JSON.parse(readFileSync(dataUrl("benchmark.json"), "utf8")));
  return cached;
}

export interface Passage {
  citation: string;
  text: string;
}

export function loadCorpus(): Passage[] {
  return JSON.parse(readFileSync(dataUrl("corpus.json"), "utf8")) as Passage[];
}

/** Benchmark without gold answers or citations, for systems under test. */
export function publicBenchmark(b: Benchmark = loadBenchmark()) {
  const { questions, ...meta } = b;
  return { ...meta, questions: questions.map(({ id, category, question }) => ({ id, category, question })) };
}
