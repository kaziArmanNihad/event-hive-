import { Pool } from "pg";
import { env } from "./env.js";

const dbUrl = new URL(env.DATABASE_URL);
const usesSsl =
  dbUrl.searchParams.get("sslmode") === "require" ||
  dbUrl.hostname.endsWith("neon.tech");

// Remove params that can conflict with node-postgres SSL/auth handling
// while keeping your original .env URL compatible with psql
dbUrl.searchParams.delete("sslmode");
dbUrl.searchParams.delete("channel_binding");

export const pool = new Pool({
  connectionString: dbUrl.toString(),
  ssl: usesSsl ? { rejectUnauthorized: false } : false,
  max: 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 15_000,
});

pool.on("error", (err: Error) => {
  console.error("Unexpected PostgreSQL pool error:", err.message);
});
