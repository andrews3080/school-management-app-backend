import express from "express"
import pool from "../db.js"

const router = express.Router()

const isAdmin = (req, res) => {
  if (req.user.role !== "admin") {
    res.status(403).json({ error: "Access denied. Admins only." })
    return false
  }
  return true
}

// GET all users
router.get("/", async (req, res) => {
  try {
    const result = await pool.query(
      "SELECT id, name, email, role FROM users ORDER BY id"
    )
    res.json(result.rows)
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
})

// PUT update user role
router.put("/:id/role", async (req, res) => {
  if (!isAdmin(req, res)) return
  try {
    const { id }   = req.params
    const { role } = req.body

    if (!["admin", "teacher"].includes(role)) {
      return res.status(400).json({ error: "Invalid role" })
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
  if (!isAdmin(req, res)) return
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