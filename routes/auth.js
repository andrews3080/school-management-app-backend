import express from "express"
import bcrypt from "bcrypt"
import jwt from "jsonwebtoken"
import pool from "../db.js"
import dotenv from "dotenv"

dotenv.config()

const router = express.Router()

// REGISTER
router.post("/register", async (req, res) => {
  try {
    const { name, email, password, role } = req.body

    // Check if email already exists
    const existing = await pool.query(
      "SELECT * FROM users WHERE email = $1", [email]
    )
    if (existing.rows.length > 0) {
      return res.status(400).json({ error: "Email already registered" })
    }

    // Hash the password
    const passwordHash = await bcrypt.hash(password, 10)

    // Save user to database
    const result = await pool.query(
      "INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, $4) RETURNING id, name, email, role",
      [name, email, passwordHash, role || "teacher"]
    )

    res.status(201).json({ message: "Account created successfully" })
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
})

// LOGIN
router.post("/login", async (req, res) => {
  try {
    const { email, password } = req.body

    // Find user by email
    const result = await pool.query(
      "SELECT * FROM users WHERE email = $1", [email]
    )
    if (result.rows.length === 0) {
      return res.status(401).json({ error: "Invalid email or password" })
    }

    const user = result.rows[0]

    // Check password
    const validPassword = await bcrypt.compare(password, user.password_hash)
    if (!validPassword) {
      return res.status(401).json({ error: "Invalid email or password" })
    }

    // Create JWT token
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