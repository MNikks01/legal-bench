import { z } from "zod";

const ApiUrl = z.string().url().default("http://localhost:3000");

const Entry = z.object({
  id: z.uuid(),
  systemName: z.string(),
  overall: z.number(),
  citationF1: z.number(),
  answerF1: z.number(),
  answered: z.number().int(),
  total: z.number().int(),
  createdAt: z.string(),
});

export const LeaderboardSchema = z.object({ benchmark: z.object({ id: z.string(), version: z.string() }), entries: z.array(Entry) });

export const BenchmarkSchema = z.object({
  id: z.string(),
  version: z.string(),
  license: z.string(),
  description: z.string(),
  citationFormat: z.string(),
  acts: z.record(z.string(), z.string()),
  questions: z.array(z.object({ id: z.string(), category: z.string(), question: z.string() })),
});

const Result = z.object({
  questionId: z.string(),
  answered: z.boolean(),
  citationPrecision: z.number(),
  citationRecall: z.number(),
  citationF1: z.number(),
  answerF1: z.number(),
  score: z.number(),
});

export const SubmissionSchema = Entry.extend({
  report: z.object({ benchmarkVersion: z.string(), byCategory: z.record(z.string(), z.number()), results: z.array(Result) }),
});

export type Leaderboard = z.infer<typeof LeaderboardSchema>;
export type Benchmark = z.infer<typeof BenchmarkSchema>;
export type Submission = z.infer<typeof SubmissionSchema>;

/**
 * Server-side GET against the API, validated against the contract above so a drifted API fails loudly here,
 * not as a broken page. Returns null on 404.
 */
export async function apiGet<T>(path: string, schema: z.ZodType<T>, fetchImpl: typeof fetch = fetch): Promise<T | null> {
  const base = ApiUrl.parse(process.env.API_URL);
  const res = await fetchImpl(new URL(path, base), { cache: "no-store", signal: AbortSignal.timeout(5_000) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`API ${res.status} for ${path}`);
  return schema.parse(await res.json());
}
