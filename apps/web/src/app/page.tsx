import Link from "next/link";
import { apiGet, LeaderboardSchema } from "@/lib/api";
import { date, score, tone } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function LeaderboardPage() {
  const board = await apiGet("/v1/leaderboard?limit=100", LeaderboardSchema);
  const entries = board?.entries ?? [];
  return (
    <div className="space-y-10">
      <section className="space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight">Indian Legal QA Leaderboard</h1>
        <p className="max-w-3xl text-zinc-600 dark:text-zinc-400">
          Short-answer questions on Indian statutes and leading Supreme Court judgments. Each system answers and cites provisions; the score
          is the mean of 0.5 × citation F1 and 0.5 × answer token F1, from 0 to 100.
        </p>
        {board && (
          <p className="text-xs text-zinc-500">
            Benchmark{" "}
            <code>
              {board.benchmark.id}@{board.benchmark.version}
            </code>
          </p>
        )}
      </section>

      <div className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
        <table className="w-full text-left text-sm">
          <thead className="bg-zinc-50 text-zinc-600 dark:bg-zinc-900 dark:text-zinc-400">
            <tr>
              <th className="px-4 py-3 font-medium">#</th>
              <th className="px-4 py-3 font-medium">System</th>
              <th className="px-4 py-3 text-right font-medium">Score</th>
              <th className="px-4 py-3 text-right font-medium">Citation F1</th>
              <th className="px-4 py-3 text-right font-medium">Answer F1</th>
              <th className="px-4 py-3 text-right font-medium">Answered</th>
              <th className="px-4 py-3 font-medium">Date</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-200 tabular-nums dark:divide-zinc-800">
            {entries.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-zinc-500">
                  No submissions yet.
                </td>
              </tr>
            )}
            {entries.map((e, i) => (
              <tr key={e.id} className="hover:bg-zinc-50 dark:hover:bg-zinc-900">
                <td className="px-4 py-3 text-zinc-500">{i + 1}</td>
                <td className="px-4 py-3">
                  <Link href={`/submissions/${e.id}`} className="font-medium underline-offset-4 hover:underline">
                    {e.systemName}
                  </Link>
                </td>
                <td className={`px-4 py-3 text-right font-semibold ${tone(e.overall)}`}>{score(e.overall)}</td>
                <td className="px-4 py-3 text-right">{score(e.citationF1)}</td>
                <td className="px-4 py-3 text-right">{score(e.answerF1)}</td>
                <td className="px-4 py-3 text-right">
                  {e.answered}/{e.total}
                </td>
                <td className="px-4 py-3 text-zinc-500">{date(e.createdAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Submit a system</h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Expose <code>POST {"{questionId, question}"}</code> returning <code>{"{answer, citations}"}</code>, then run the harness with an
          API key:
        </p>
        <pre className="overflow-x-auto rounded-lg bg-zinc-100 p-4 text-xs dark:bg-zinc-900">
          {`pnpm --filter @legal-bench/api bench run --target https://your-system/answer --name my-system --out sub.json
LEGAL_BENCH_API_KEY=lb_... pnpm --filter @legal-bench/api bench submit --file sub.json --api https://api.example.com`}
        </pre>
      </section>
    </div>
  );
}
