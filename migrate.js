// ─────────────────────────────────────────────
// Database migrations — run with:  npm run migrate
//
// Runs the .sql files in the "migrations" folder, in name order
// (001_..., 002_..., ...), and remembers which ones have run in a
// "schema_migrations" table, so each file runs ONLY ONCE per database.
// Running this again later only runs the new files.
//
// (001 and 002 were written to be safe to re-run, so on a database that
//  ran them before this tracking existed, they simply run once more and
//  are then recorded.)
// ─────────────────────────────────────────────
import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"
import pool from "./db.js"

const folder = path.join(path.dirname(fileURLToPath(import.meta.url)), "migrations")
const files  = fs.readdirSync(folder).filter(f => f.endsWith(".sql")).sort()

try {
  // The list of migrations that have already run on this database
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      filename VARCHAR(255) PRIMARY KEY,
      run_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW()
    )`)
  const done = new Set(
    (await pool.query("SELECT filename FROM schema_migrations")).rows.map(r => r.filename)
  )

  let ran = 0
  for (const file of files) {
    if (done.has(file)) {
      console.log(`– ${file} (already done)`)
      continue
    }
    const sql = fs.readFileSync(path.join(folder, file), "utf8")
    await pool.query(sql)
    await pool.query("INSERT INTO schema_migrations (filename) VALUES ($1)", [file])
    console.log(`✓ ${file}`)
    ran++
  }
  console.log(ran ? `Done: ${ran} migration(s) run.` : "Nothing new to run.")
} catch (error) {
  // Some connection errors have an empty message (e.g. nothing listening on
  // localhost), so also show the error code / the inner errors.
  const detail = error.message || error.code ||
    (error.errors || []).map(e => e.message || e.code).join("; ") || String(error)
  console.error("Migration failed:", detail)
  process.exitCode = 1
} finally {
  await pool.end()
}
