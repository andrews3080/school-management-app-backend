import express from "express"
import bcrypt from "bcrypt"
import pool from "../db.js"
import { getAssignments } from "../helpers/access.js"

const router = express.Router()

// GET current user profile (+ what they teach, so the app can show the
// right classes and subjects — always fresh, even if the admin changed them)
router.get("/", async (req, res) => {
  try {
    const result = await pool.query(
      "SELECT id, name, email, role FROM users WHERE id = $1",
      [req.user.id]
    )
    if (result.rows.length === 0) {
      return res.status(404).json({ error: "User not found" })
    }
    const assignments = await getAssignments(req.user.id)
    res.json({ ...result.rows[0], assignments })
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
})

// PUT update name and email
router.put("/", async (req, res) => {
  try {
    const { name, email } = req.body
    if (!name || !email) {
      return res.status(400).json({ error: "Name and email are required" })
    }

    // Check if email is taken by another user
    const existing = await pool.query(
      "SELECT id FROM users WHERE email = $1 AND id != $2",
      [email, req.user.id]
    )
    if (existing.rows.length > 0) {
      return res.status(400).json({ error: "Email already in use" })
    }

    const result = await pool.query(
      "UPDATE users SET name = $1, email = $2 WHERE id = $3 RETURNING id, name, email, role",
      [name, email, req.user.id]
    )
    res.json(result.rows[0])
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
})

// PUT update password
router.put("/password", async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body

    if (!currentPassword || !newPassword) {
      return res.status(400).json({ error: "Both passwords are required" })
    }
    if (newPassword.length < 6) {
      return res.status(400).json({ error: "New password must be at least 6 characters" })
    }

    // Get current password hash
    const result = await pool.query(
      "SELECT password_hash FROM users WHERE id = $1",
      [req.user.id]
    )
    const user = result.rows[0]

    // Check current password
    const valid = await bcrypt.compare(currentPassword, user.password_hash)
    if (!valid) {
      return res.status(400).json({ error: "Current password is incorrect" })
    }

    // Hash and save new password
    const newHash = await bcrypt.hash(newPassword, 10)
    await pool.query(
      "UPDATE users SET password_hash = $1 WHERE id = $2",
      [newHash, req.user.id]
    )

    res.json({ message: "Password updated successfully" })
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
})

export default router