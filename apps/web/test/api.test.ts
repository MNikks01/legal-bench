import { afterEach, describe, expect, it } from "vitest";
import { apiGet, LeaderboardSchema } from "@/lib/api";
import { isUuid, pct, score, tone } from "@/lib/format";

const reply = (status: number, body: unknown) =>
  (() => Promise.resolve(new Response(JSON.stringify(body), { status }))) as unknown as typeof fetch;

describe("apiGet", () => {
  afterEach(() => {
    delete process.env.API_URL;
  });

  it("validates the response against the contract", async () => {
    const body = { benchmark: { id: "b", version: "1" }, entries: [] };
    expect(await apiGet("/v1/leaderboard", LeaderboardSchema, reply(200, body))).toEqual(body);
    await expect(apiGet("/v1/leaderboard", LeaderboardSchema, reply(200, { entries: "nope" }))).rejects.toThrow();
  });

  it("maps 404 to null and other failures to errors", async () => {
    expect(await apiGet("/x", LeaderboardSchema, reply(404, {}))).toBeNull();
    await expect(apiGet("/x", LeaderboardSchema, reply(500, {}))).rejects.toThrow(/API 500/);
  });

  it("rejects a malformed API_URL", async () => {
    process.env.API_URL = "not a url";
    await expect(apiGet("/x", LeaderboardSchema, reply(200, {}))).rejects.toThrow();
  });
});

describe("format", () => {
  it("formats scores and ratios", () => {
    expect(score(67.756)).toBe("67.8");
    expect(pct(0.505)).toBe("51%");
    expect(tone(80)).toContain("emerald");
    expect(tone(10)).toContain("rose");
    expect(isUuid("086a9924-2907-4dfd-ae3a-fb30282c97a9")).toBe(true);
    expect(isUuid("../etc")).toBe(false);
  });
});
