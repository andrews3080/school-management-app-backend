// ─────────────────────────────────────────────
// Database migrations — run with:  npm run migrate
//
// Runs every .sql file in the "migrations" folder, in name order
// (001_..., 002_..., ...). Each file must be safe to run more than once
// (use "IF NOT EXISTS"), so running this again never breaks anything.
// ─────────────────────────────────────────────
import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"
import pool from "./db.js"

const folder = path.join(path.dirname(fileURLToPath(import.meta.url)), "migrations")
const files  = fs.readdirSync(folder).filter(f => f.endsWith(".sql")).sort()

try {
  for (const file of files) {
    const sql = fs.readFileSync(path.join(folder, file), "utf8")
    await pool.query(sql)
    console.log(`✓ ${file}`)
  }
  console.log("All migrations done.")
} catch (error) {
  console.error("Migration failed:", error.message)
  process.exitCode = 1
} finally {
  await pool.end()
}
