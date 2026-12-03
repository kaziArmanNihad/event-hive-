import app from "./app.js";
import { env } from "./config/env.js";
import { pool } from "./config/db.js";

const startServer = async (): Promise<void> => {
  try {
    await pool.query("SELECT 1");
    console.log("Connected to PostgreSQL");

    app.listen(env.PORT, () => {
      console.log(`EventHive API running on port ${env.PORT}`);
    });
  } catch (err) {
    console.error("Failed to start server:", err);
    process.exit(1);
  }
};

startServer();
