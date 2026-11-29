import type { LeaderboardRow } from "../db/repository.js";

const escape = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export function leaderboardPage(benchmark: { id: string; version: string; description: string }, rows: LeaderboardRow[]): string {
  const body = rows.length
    ? rows
        .map(
          (r, i) =>
            `<tr><td>${i + 1}</td><td>${escape(r.systemName)}</td><td>${r.overall.toFixed(2)}</td><td>${r.citationF1.toFixed(2)}</td><td>${r.answerF1.toFixed(2)}</td><td>${r.answered}/${r.total}</td><td>${r.createdAt.slice(0, 10)}</td></tr>`,
        )
        .join("")
    : `<tr><td colspan="7">No submissions yet.</td></tr>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Indian Legal QA Leaderboard</title>
<style>body{font:15px/1.5 system-ui,sans-serif;max-width:900px;margin:2rem auto;padding:0 16px;color:#1a1a1a;background:#fff}
table{border-collapse:collapse;width:100%}th,td{text-align:left;padding:6px 8px;border-bottom:1px solid #ddd}th{font-weight:600}
td:nth-child(n+3){font-variant-numeric:tabular-nums}code{background:#f3f3f3;padding:1px 4px}
@media (prefers-color-scheme:dark){body{background:#111;color:#eee}th,td{border-color:#333}code{background:#222}}</style></head>
<body><h1>Indian Legal QA Leaderboard</h1><p>${escape(benchmark.description)} Benchmark <code>${escape(benchmark.id)}@${escape(benchmark.version)}</code>.
Score = mean of 0.5 × citation F1 + 0.5 × answer token F1 (0 to 100).</p>
<table><thead><tr><th>#</th><th>System</th><th>Score</th><th>Citation F1</th><th>Answer F1</th><th>Answered</th><th>Date</th></tr></thead>
<tbody>${body}</tbody></table><p>Questions: <a href="/v1/benchmark">/v1/benchmark</a> · API: <code>POST /v1/submissions</code></p></body></html>`;
}
