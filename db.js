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
// Online hosts (Render sets RENDER=true) have no laptop database, so a missing
// DATABASE_URL is always a setup mistake: stop with a clear message.
if (process.env.RENDER && !process.env.DATABASE_URL) {
  console.error(
    "DATABASE_URL is not set. On Render: your service → Environment → add DATABASE_URL " +
    "(the Neon link, starting with postgresql://), then Save and redeploy."
  )
  process.exit(1)
}
if (process.env.DATABASE_URL && !/^postgres(ql)?:\/\//.test(process.env.DATABASE_URL.trim())) {
  console.error("DATABASE_URL must start with postgresql:// — check for extra text (like '# DATABASE_URL=') in front of it.")
  process.exit(1)
}

// The "sslmode=..." part of the link is removed: the ssl setting below decides
// security instead (always encrypted + certificate checked), so a future
// version of the pg library can't quietly make it weaker.
const onlineUrl = () => {
  const url = new URL(process.env.DATABASE_URL)
  url.searchParams.delete("sslmode")
  return url.toString()
}

const pool = process.env.DATABASE_URL
  ? new Pool({
      connectionString: onlineUrl(),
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
