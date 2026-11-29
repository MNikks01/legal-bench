import pg from "pg";
import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";
import { migrate } from "./migrate.js";
import { PgRepository } from "./repository.js";

const config = loadConfig();
const pool = new pg.Pool({ connectionString: config.DATABASE_URL, max: 10 });
await migrate(pool);
const app = await buildApp({ config, repo: new PgRepository(pool) });

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, async () => {
    app.log.info({ signal }, "shutting down");
    await app.close();
    await pool.end();
    process.exit(0);
  });
}

await app.listen({ host: config.HOST, port: config.PORT });
