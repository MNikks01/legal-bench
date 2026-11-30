import { describe, expect, it } from "vitest";
import { loadConfig } from "../../src/config.js";

const base = { DATABASE_URL: "postgres://u:p@localhost:5432/db" };

describe("loadConfig", () => {
  it("applies safe defaults", () => {
    expect(loadConfig(base)).toMatchObject({
      PORT: 3000,
      RATE_LIMIT_PER_MINUTE: 120,
      TRUST_PROXY: false,
      CORS_ORIGINS: [],
      APP_ENV: "development",
    });
  });
  it("parses the CORS allowlist and treats empty values as unset", () => {
    const c = loadConfig({ ...base, CORS_ORIGINS: "https://a.example, https://b.example", SENTRY_DSN: "" });
    expect(c.CORS_ORIGINS).toEqual(["https://a.example", "https://b.example"]);
    expect(c.SENTRY_DSN).toBeUndefined();
  });
  it("fails fast on bad values", () => {
    expect(() => loadConfig({})).toThrow(/DATABASE_URL/);
    expect(() => loadConfig({ ...base, PORT: "-1" })).toThrow(/PORT/);
    expect(() => loadConfig({ ...base, CORS_ORIGINS: "not a url" })).toThrow(/CORS_ORIGINS/);
  });
});
