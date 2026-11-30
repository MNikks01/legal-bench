import { Bm25Baseline } from "./baseline.js";
import { publicBenchmark } from "./data.js";
import { AnswerSchema, type Answer, type Submission } from "./schema.js";

export type PublicQuestion = ReturnType<typeof publicBenchmark>["questions"][number];
export type Target = (q: PublicQuestion) => Promise<Answer>;

const HttpResponseSchema = AnswerSchema.omit({ questionId: true });

/**
 * Target that POSTs {questionId, question} to a system's endpoint and expects {answer, citations}.
 * A failed or malformed reply becomes an empty answer, so one bad question does not sink the run.
 */
export function httpTarget(url: string, timeoutMs = 30_000): Target {
  return async (q) => {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ questionId: q.id, question: q.question }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return { questionId: q.id, ...HttpResponseSchema.parse(await res.json()) };
    } catch (err) {
      process.emitWarning(`question ${q.id} failed: ${(err as Error).message}`);
      return { questionId: q.id, answer: "", citations: [] };
    }
  };
}

export function baselineTarget(): Target {
  const bm25 = new Bm25Baseline();
  return (q) => Promise.resolve(bm25.answer(q.id, q.question));
}

/** Runs every benchmark question through the target with bounded concurrency. */
export async function runHarness(target: Target, systemName: string, concurrency = 4): Promise<Submission> {
  const { questions } = publicBenchmark();
  const answers = new Array<Answer>(questions.length);
  let next = 0;
  const worker = async () => {
    while (next < questions.length) {
      const i = next++;
      answers[i] = await target(questions[i]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, questions.length) }, worker));
  return { systemName, answers };
}
