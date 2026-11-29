import type { Metadata } from "next";
import { apiGet, BenchmarkSchema } from "@/lib/api";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Questions" };

export default async function QuestionsPage() {
  const bench = await apiGet("/v1/benchmark", BenchmarkSchema);
  if (!bench) throw new Error("Benchmark unavailable");
  const byCategory = Map.groupBy(bench.questions, (q) => q.category);

  return (
    <div className="space-y-10">
      <section className="space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight">Questions</h1>
        <p className="max-w-3xl text-zinc-600 dark:text-zinc-400">
          {bench.questions.length} questions, licensed {bench.license}. Gold answers and citations are in the open dataset; systems should
          cite in the format <code>{bench.citationFormat}</code>.
        </p>
      </section>

      {[...byCategory].map(([category, questions]) => (
        <section key={category} className="space-y-3">
          <h2 className="text-lg font-semibold capitalize">{category}</h2>
          <ol className="space-y-2">
            {questions.map((q) => (
              <li key={q.id} className="flex gap-3 text-sm">
                <span className="w-10 shrink-0 text-zinc-500 tabular-nums">{q.id}</span>
                <span>{q.question}</span>
              </li>
            ))}
          </ol>
        </section>
      ))}

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Citation codes</h2>
        <dl className="grid grid-cols-[6rem_1fr] gap-x-4 gap-y-1 text-sm">
          {Object.entries(bench.acts).map(([code, name]) => (
            <div key={code} className="contents">
              <dt className="font-mono text-zinc-500">{code}</dt>
              <dd>{name}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}
