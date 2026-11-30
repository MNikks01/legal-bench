#!/usr/bin/env node
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { loadBenchmark } from "./modules/benchmark/data.js";
import { baselineTarget, httpTarget, runHarness } from "./modules/benchmark/harness.js";
import { SubmissionSchema } from "./modules/benchmark/schema.js";
import { scoreSubmission } from "./modules/benchmark/scoring.js";

const usage = `legal-bench <command>
  run    --target baseline|<url> --name <system> [--out file]   run the benchmark against a system
  score  --file <submission.json>                              score locally against gold answers
  submit --file <submission.json> --api <url>                  post to the leaderboard (key from LEGAL_BENCH_API_KEY)`;

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  const { values } = parseArgs({
    args: rest,
    options: {
      target: { type: "string" },
      name: { type: "string" },
      out: { type: "string" },
      file: { type: "string" },
      api: { type: "string" },
    },
  });

  if (command === "run") {
    if (!values.target) throw new Error("--target is required");
    const target = values.target === "baseline" ? baselineTarget() : httpTarget(values.target);
    const submission = await runHarness(target, values.name ?? (values.target === "baseline" ? "bm25-baseline" : values.target));
    const json = JSON.stringify(submission, null, 2);
    if (values.out) writeFileSync(values.out, json);
    else console.log(json);
    return;
  }

  if (!values.file) throw new Error("--file is required");
  const submission = SubmissionSchema.parse(JSON.parse(readFileSync(values.file, "utf8")));

  if (command === "score") {
    const { results: _results, ...summary } = scoreSubmission(loadBenchmark(), submission);
    console.log(JSON.stringify(summary, null, 2));
    return;
  }

  if (command === "submit") {
    const key = process.env.LEGAL_BENCH_API_KEY;
    if (!values.api || !key) throw new Error("--api and LEGAL_BENCH_API_KEY are required");
    const res = await fetch(new URL("/v1/submissions", values.api), {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify(submission),
    });
    console.log(res.status, await res.text());
    if (!res.ok) process.exitCode = 1;
    return;
  }

  console.log(usage);
  process.exitCode = command ? 1 : 0;
}

main().catch((err: Error) => {
  console.error(err.message);
  process.exitCode = 1;
});
