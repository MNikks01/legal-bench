import { expect, test } from "@playwright/test";
import { z } from "zod";

const API = process.env.API_URL ?? "http://localhost:3000";
const KEY = process.env.E2E_API_KEY;
const systemName = `e2e-${Date.now()}`;

test.beforeAll(async ({ request }) => {
  test.skip(!KEY, "E2E_API_KEY not set");
  const bench = z
    .object({ questions: z.array(z.object({ id: z.string() })) })
    .parse(await (await request.get(`${API}/v1/benchmark`)).json());
  const answers = bench.questions.slice(0, 5).map((q) => ({ questionId: q.id, answer: "Article 21", citations: ["COI:art:21"] }));
  const res = await request.post(`${API}/v1/submissions`, { headers: { authorization: `Bearer ${KEY}` }, data: { systemName, answers } });
  expect(res.status()).toBe(201);
});

test("leaderboard lists a new submission and drills down into it", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Indian Legal QA Leaderboard" })).toBeVisible();
  await page.getByRole("link", { name: systemName }).click();
  await expect(page.getByRole("heading", { name: systemName })).toBeVisible();
  await expect(page.getByRole("heading", { name: "By category" })).toBeVisible();
  await expect(page.locator("tbody tr")).toHaveCount(35);
  await expect(page.getByText("not answered").first()).toBeVisible();
});

test("questions page lists every question and citation code", async ({ page }) => {
  await page.goto("/questions");
  await expect(page.getByText("q035")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Citation codes" })).toBeVisible();
});

test("unknown or malformed submission ids show not found", async ({ page }) => {
  for (const id of ["00000000-0000-4000-8000-000000000000", "..%2Fetc"]) {
    await page.goto(`/submissions/${id}`);
    await expect(page.getByRole("heading", { name: "Not found" })).toBeVisible();
  }
});

test("pages send security headers and the health route answers", async ({ request }) => {
  const res = await request.get("/");
  expect(res.headers()["x-frame-options"]).toBe("DENY");
  expect(res.headers()["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect((await request.get("/api/healthz")).status()).toBe(200);
});
