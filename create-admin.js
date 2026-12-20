// ─────────────────────────────────────────────
// Create the first admin account — run with:  npm run create-admin
//
// A brand-new (online) database has no users, so nobody could log in.
// This asks for a name, email and password and creates an ADMIN.
// After that, the admin adds everyone else from the app (Add User).
//
// To create it in the ONLINE database, put the online DATABASE_URL in .env
// first (see DEPLOY.md), run this, then remove it again.
// ─────────────────────────────────────────────
import readline from "readline/promises"
import bcrypt from "bcrypt"
import pool from "./db.js"

const rl = readline.createInterface({ input: process.stdin, output: process.stdout })

try {
  const where = process.env.DATABASE_URL ? "the ONLINE database (DATABASE_URL)" : `the laptop database (${process.env.DB_NAME})`
  console.log(`\nCreating an admin account in ${where}\n`)

  const name     = (await rl.question("Full name: ")).trim()
  const email    = (await rl.question("Email: ")).trim().toLowerCase()
  const password = await rl.question("Password (at least 8 characters): ")

  if (!name || !/^\S+@\S+\.\S+$/.test(email)) throw new Error("Please enter a name and a valid email.")
  if (password.length < 8) throw new Error("Password must be at least 8 characters.")

  const hash = await bcrypt.hash(password, 10)
  const result = await pool.query(
    `INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, 'admin')
     ON CONFLICT (email) DO NOTHING RETURNING id`,
    [name, email, hash]
  )
  if (result.rows.length === 0) throw new Error(`An account with ${email} already exists.`)

  console.log(`\n✓ Admin "${name}" created. You can now log in with ${email}.`)
} catch (error) {
  console.error(`\n✗ ${error.message}`)
  process.exitCode = 1
} finally {
  rl.close()
  await pool.end()
}
