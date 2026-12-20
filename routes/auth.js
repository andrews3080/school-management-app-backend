import express from "express"
import bcrypt from "bcrypt"
import jwt from "jsonwebtoken"
import pool from "../db.js"
import dotenv from "dotenv"
import verifyToken from "../middleware/auth.js"
import { checkLocked, recordFailure, clearFailures } from "../helpers/loginLimiter.js"

dotenv.config()

const router = express.Router()

// ─────────────────────────────────────────────
// REGISTER (admin only)
// verifyToken runs first: it reads the "Bearer <token>" header,
// checks the token, and puts the logged-in user on req.user.
// If there is no valid token, verifyToken stops the request itself.
// ─────────────────────────────────────────────
router.post("/register", verifyToken, async (req, res) => {
  // Only admins may create accounts
  if (req.user.role !== "admin") {
    return res.status(403).json({ error: "Access denied. Admins only." })
  }

  try {
    const { name, email, password, role } = req.body

    // Basic check so we never save an empty user
    if (!name || !email || !password) {
      return res.status(400).json({ error: "Name, email and password are required" })
    }

    // Only allow the two roles the app knows about
    const safeRole = role === "admin" ? "admin" : "teacher"

    // Check if email already exists
    const existing = await pool.query(
      "SELECT id FROM users WHERE email = $1", [email]
    )
    if (existing.rows.length > 0) {
      return res.status(400).json({ error: "Email already registered" })
    }

    // Hash the password (never store plain passwords)
    const passwordHash = await bcrypt.hash(password, 10)

    // Save user to database
    await pool.query(
      "INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, $4)",
      [name, email, passwordHash, safeRole]
    )

    res.status(201).json({ message: "Account created successfully" })
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
})

// ─────────────────────────────────────────────
// LOGIN (public — anyone can try to log in)
// ─────────────────────────────────────────────
router.post("/login", async (req, res) => {
  try {
    const { email, password } = req.body

    // Without this, a missing password makes bcrypt throw → 500 error
    if (!email || !password) {
      return res.status(400).json({ error: "Email and password are required" })
    }

    // Too many wrong tries recently? (see helpers/loginLimiter.js)
    const locked = checkLocked(req, email)
    if (locked) {
      return res.status(429).json({ error: locked })
    }

    // Find user by email
    const result = await pool.query(
      "SELECT * FROM users WHERE email = $1", [email]
    )
    const user = result.rows[0]

    // Check password (same message whether the email or the password is
    // wrong, so nobody can find out which emails have accounts)
    const validPassword = user && await bcrypt.compare(password, user.password_hash)
    if (!validPassword) {
      const left = recordFailure(req, email)
      return res.status(401).json({
        error: left > 0 && left <= 2
          ? `Invalid email or password. ${left} attempt${left === 1 ? "" : "s"} left before a 15-minute lock.`
          : left <= 0
            ? "Too many failed attempts. Please try again in 15 minutes."
            : "Invalid email or password",
      })
    }
    clearFailures(req, email)

    // Create JWT token (valid for 1 day)
    const token = jwt.sign(
      { id: user.id, name: user.name, email: user.email, role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: "1d" }
    )

    res.json({
      token,
      user: { id: user.id, name: user.name, email: user.email, role: user.role }
    })
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
})

export default router
