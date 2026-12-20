import pg from "pg"
import dotenv from "dotenv"

dotenv.config()

const { Pool } = pg

// ─────────────────────────────────────────────
// Database connection
//
// ONLINE (Neon, Render, ...): set DATABASE_URL to the connection link the
//   provider gives you, e.g.
//   postgresql://user:password@ep-xxx.neon.tech/neondb?sslmode=require
//   (online databases need a secure SSL connection, switched on below)
//
// ON YOUR LAPTOP: leave DATABASE_URL out and use DB_USER, DB_HOST, DB_NAME,
//   DB_PASSWORD and DB_PORT in .env, exactly as before.
// ─────────────────────────────────────────────
const pool = process.env.DATABASE_URL
  ? new Pool({
      connectionString: process.env.DATABASE_URL,
      // Secure connection, checking the server's certificate (Neon's is trusted).
      // Only if a provider says certificates fail, set DB_SSL_NO_VERIFY=true.
      ssl: { rejectUnauthorized: process.env.DB_SSL_NO_VERIFY !== "true" },
      max: 5,                               // free plans allow few connections
    })
  : new Pool({
      user:     process.env.DB_USER,
      host:     process.env.DB_HOST,
      database: process.env.DB_NAME,
      password: process.env.DB_PASSWORD,
      port:     process.env.DB_PORT,
    })

export default pool
