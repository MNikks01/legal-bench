import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { apiGet, BenchmarkSchema, SubmissionSchema } from "@/lib/api";
import { date, isUuid, pct, score, tone } from "@/lib/format";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const sub = isUuid(id) ? await apiGet(`/v1/submissions/${id}`, SubmissionSchema) : null;
  return { title: sub ? sub.systemName : "Submission not found" };
}

export default async function SubmissionPage({ params }: Props) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const [sub, bench] = await Promise.all([apiGet(`/v1/submissions/${id}`, SubmissionSchema), apiGet("/v1/benchmark", BenchmarkSchema)]);
  if (!sub) notFound();
  const questions = new Map((bench?.questions ?? []).map((q) => [q.id, q]));
  const categories = Object.entries(sub.report.byCategory).sort(([, a], [, b]) => b - a);

  return (
    <div className="space-y-10">
      <div className="space-y-1">
        <Link href="/" className="text-sm text-zinc-500 hover:underline">
          ← Leaderboard
        </Link>
        <h1 className="text-3xl font-semibold tracking-tight">{sub.systemName}</h1>
        <p className="text-sm text-zinc-500">
          Submitted {date(sub.createdAt)} · benchmark {sub.report.benchmarkVersion}
        </p>
      </div>

      <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        {[
          ["Score", score(sub.overall), tone(sub.overall)],
          ["Citation F1", score(sub.citationF1), ""],
          ["Answer F1", score(sub.answerF1), ""],
          ["Answered", `${sub.answered}/${sub.total}`, ""],
        ].map(([label, value, cls]) => (
          <div key={label} className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
            <dt className="text-xs text-zinc-500">{label}</dt>
            <dd className={`mt-1 text-2xl font-semibold tabular-nums ${cls}`}>{value}</dd>
          </div>
        ))}
      </dl>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">By category</h2>
        <ul className="space-y-2">
          {categories.map(([cat, value]) => (
            <li key={cat} className="grid grid-cols-[8rem_1fr_3rem] items-center gap-3 text-sm">
              <span className="text-zinc-600 dark:text-zinc-400">{cat}</span>
              <span className="h-2 rounded bg-zinc-100 dark:bg-zinc-800">
                <span
                  className="block h-2 rounded bg-zinc-800 dark:bg-zinc-200"
                  style={{ width: `${Math.max(0, Math.min(100, value))}%` }}
                />
              </span>
              <span className="text-right tabular-nums">{score(value)}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Per question</h2>
        <div className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
          <table className="w-full text-left text-sm">
            <thead className="bg-zinc-50 text-zinc-600 dark:bg-zinc-900 dark:text-zinc-400">
              <tr>
                <th className="px-4 py-3 font-medium">Question</th>
                <th className="px-4 py-3 text-right font-medium">Citation P / R</th>
                <th className="px-4 py-3 text-right font-medium">Answer F1</th>
                <th className="px-4 py-3 text-right font-medium">Score</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 tabular-nums dark:divide-zinc-800">
              {sub.report.results.map((r) => {
                const q = questions.get(r.questionId);
                const s = r.score * 100;
                return (
                  <tr key={r.questionId}>
                    <td className="px-4 py-3">
                      <span className="mr-2 text-xs text-zinc-500">{r.questionId}</span>
                      {q?.question ?? "Unknown question"}
                      {!r.answered && <span className="ml-2 rounded bg-zinc-100 px-1.5 py-0.5 text-xs dark:bg-zinc-800">not answered</span>}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      {pct(r.citationPrecision)} / {pct(r.citationRecall)}
                    </td>
                    <td className="px-4 py-3 text-right">{pct(r.answerF1)}</td>
                    <td className={`px-4 py-3 text-right font-semibold ${tone(s)}`}>{score(s)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
