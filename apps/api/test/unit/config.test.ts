import { describe, expect, it } from "vitest";
import { loadConfig } from "../../src/config.js";

describe("loadConfig", () => {
  it("applies defaults", () => {
    const c = loadConfig({ DATABASE_URL: "postgres://u:p@localhost:5432/db" });
    expect(c).toMatchObject({ PORT: 3000, RATE_LIMIT_PER_MINUTE: 120, TRUST_PROXY: false });
  });
  it("fails fast on missing or bad values", () => {
    expect(() => loadConfig({})).toThrow(/DATABASE_URL/);
    expect(() => loadConfig({ DATABASE_URL: "postgres://x/db", PORT: "-1" })).toThrow(/PORT/);
  });
});
