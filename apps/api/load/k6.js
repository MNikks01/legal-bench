// k6 run -e BASE_URL=http://localhost:3000 -e API_KEY=lb_... load/k6.js
import http from "k6/http";
import { check, sleep } from "k6";

const BASE = __ENV.BASE_URL || "http://localhost:3000";

export const options = {
  scenarios: {
    reads: {
      executor: "ramping-vus",
      exec: "reads",
      stages: [
        { duration: "10s", target: 50 },
        { duration: "30s", target: 50 },
        { duration: "5s", target: 0 },
      ],
    },
    submissions: { executor: "constant-arrival-rate", exec: "submit", rate: 20, timeUnit: "1s", duration: "40s", preAllocatedVUs: 20 },
  },
  thresholds: {
    http_req_failed: ["rate<0.01"],
    "http_req_duration{scenario:reads}": ["p(95)<200"],
    "http_req_duration{scenario:submissions}": ["p(95)<500"],
  },
};

export function setup() {
  const { questions } = http.get(`${BASE}/v1/benchmark`).json();
  return { answers: questions.map((q) => ({ questionId: q.id, answer: q.question, citations: ["COI:art:21"] })) };
}

export function reads() {
  const res = http.batch([`${BASE}/v1/leaderboard`, `${BASE}/v1/benchmark`, `${BASE}/v1/leaderboard?limit=10`]);
  check(res[0], { "leaderboard 200": (r) => r.status === 200 });
  sleep(0.5); // think time: one user refreshing the page
}

export function submit({ answers }) {
  const res = http.post(`${BASE}/v1/submissions`, JSON.stringify({ systemName: "k6-load", answers }), {
    headers: { "content-type": "application/json", authorization: `Bearer ${__ENV.API_KEY}` },
  });
  check(res, { "submission 201": (r) => r.status === 201 });
}
