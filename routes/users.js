import express from "express"
import bcrypt from "bcrypt"
import pool from "../db.js"
import { requireAdmin } from "../helpers/access.js"

const router = express.Router()

// Every route in this file is admin only.
// (Before, GET /api/users had no check, so any teacher could list all staff emails.)
router.use((req, res, next) => {
  if (!requireAdmin(req, res)) return
  next()
})

// PUT reset a staff member's password (admin only)
// For when a teacher forgets theirs. Admins change their OWN password on
// the My Profile page (which asks for the current password).
// Body: { newPassword: "..." }
router.put("/:id/password", async (req, res) => {
  try {
    const { id } = req.params
    const newPassword = String(req.body.newPassword || "")
    if (parseInt(id) === req.user.id) {
      return res.status(400).json({ error: "Change your own password on the My Profile page" })
    }
    if (newPassword.length < 6) {
      return res.status(400).json({ error: "Password must be at least 6 characters" })
    }
    const hash = await bcrypt.hash(newPassword, 10)
    const result = await pool.query(
      "UPDATE users SET password_hash = $1 WHERE id = $2 RETURNING id, name", [hash, id]
    )
    if (result.rows.length === 0) {
      return res.status(404).json({ error: "User not found" })
    }
    res.json({ message: `Password reset for ${result.rows[0].name}` })
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
})

// GET all users, each with their teaching assignments:
//   assignments: [{ cls: "Class 3", subject_id: 2, subject_name: "Mathematics" }, ...]
router.get("/", async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT u.id, u.name, u.email, u.role,
              COALESCE(
                json_agg(
                  json_build_object('cls', ta.cls, 'subject_id', ta.subject_id, 'subject_name', s.name)
                  ORDER BY c.sort_order, s.name
                ) FILTER (WHERE ta.user_id IS NOT NULL),
                '[]'
              ) AS assignments
       FROM users u
       LEFT JOIN teacher_assignments ta ON ta.user_id = u.id
       LEFT JOIN subjects s ON s.id = ta.subject_id
       LEFT JOIN classes c  ON c.name = ta.cls
       GROUP BY u.id
       ORDER BY u.id`
    )
    res.json(result.rows)
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
})

// PUT replace a teacher's assignments
// Body: { assignments: [{ cls: "Class 3", subject_id: 2 }, ...] }
// Whatever is sent becomes the full list (old ones not in the list are removed).
router.put("/:id/assignments", async (req, res) => {
  const { id } = req.params
  const { assignments } = req.body

  if (!Array.isArray(assignments) ||
      assignments.some(a => typeof a?.cls !== "string" || !a.cls || !Number.isInteger(a?.subject_id))) {
    return res.status(400).json({ error: "assignments must be a list of { cls, subject_id }" })
  }

  // Run as one transaction: remove old list, insert new list — all or nothing
  const client = await pool.connect()
  try {
    await client.query("BEGIN")

    const user = await client.query("SELECT id FROM users WHERE id = $1", [id])
    if (user.rows.length === 0) {
      await client.query("ROLLBACK")
      return res.status(404).json({ error: "User not found" })
    }

    await client.query("DELETE FROM teacher_assignments WHERE user_id = $1", [id])
    for (const a of assignments) {
      await client.query(
        `INSERT INTO teacher_assignments (user_id, cls, subject_id)
         VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
        [id, a.cls, a.subject_id]
      )
    }

    await client.query("COMMIT")
    res.json({ message: "Assignments saved", count: assignments.length })
  } catch (error) {
    await client.query("ROLLBACK")
    if (error.code === "23503") {   // class or subject was deleted meanwhile
      return res.status(400).json({ error: "One of those classes or subjects no longer exists. Refresh and try again." })
    }
    res.status(500).json({ error: error.message })
  } finally {
    client.release()
  }
})

// PUT update user role
router.put("/:id/role", async (req, res) => {
  try {
    const { id }   = req.params
    const { role } = req.body

    if (!["admin", "teacher"].includes(role)) {
      return res.status(400).json({ error: "Invalid role" })
    }

    // Stop admins from removing their own admin access by mistake
    if (parseInt(id) === req.user.id && role !== "admin") {
      return res.status(400).json({ error: "You cannot change your own role" })
    }

    const result = await pool.query(
      "UPDATE users SET role = $1 WHERE id = $2 RETURNING id, name, email, role",
      [role, id]
    )
    if (result.rows.length === 0) {
      return res.status(404).json({ error: "User not found" })
    }
    res.json(result.rows[0])
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
})

// DELETE user
router.delete("/:id", async (req, res) => {
  try {
    const { id } = req.params

    // Prevent admin from deleting themselves
    if (parseInt(id) === req.user.id) {
      return res.status(400).json({ error: "You cannot delete your own account" })
    }

    const result = await pool.query(
      "DELETE FROM users WHERE id = $1 RETURNING id",
      [id]
    )
    if (result.rows.length === 0) {
      return res.status(404).json({ error: "User not found" })
    }
    res.json({ message: "User deleted successfully" })
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
})

export default router
