import express from "express"
import pool from "../db.js"

const router = express.Router()

// Helper — converts database snake_case to React camelCase
const formatStudent = (s) => ({
  id:       s.id,
  fname:    s.fname,
  lname:    s.lname,
  cls:      s.cls,
  gender:   s.gender,
  contact:  s.contact,
  feesDue:  s.fees_due,
  feesPaid: s.fees_paid,
})
 

// Helper — check if user is admin
const isAdmin = (req, res) => {
  if (req.user.role !== "admin") {
    res.status(403).json({ error: "Access denied. Admins only." })
    return false
  }
  return true
}

// GET all students
router.get("/", async (req, res) => {
  try {
    const result = await pool.query("SELECT * FROM students ORDER BY id")
    res.json(result.rows.map(formatStudent))
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
})

// GET single student
router.get("/:id", async (req, res) => {
  try {
    const { id } = req.params
    const result = await pool.query("SELECT * FROM students WHERE id = $1", [id])
    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Student not found" })
    }
    res.json(formatStudent(result.rows[0]))
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
})

// POST add new student
router.post("/", async (req, res) => {
  if (!isAdmin(req, res)) return
  try {
    const { fname, lname, cls, gender, contact } = req.body

    // Add student
    const result = await pool.query(
      "INSERT INTO students (fname, lname, cls, gender, contact, fees_due, fees_paid) VALUES ($1, $2, $3, $4, $5, 0, 0) RETURNING *",
      [fname, lname, cls, gender, contact]
    )
    const student = result.rows[0]

    // Find current term
    const termResult = await pool.query(
      "SELECT * FROM terms WHERE is_current = true LIMIT 1"
    )

    if (termResult.rows.length > 0) {
      const term = termResult.rows[0]

      // Find class fee for this term — get amount from another student in same class
      const feeResult = await pool.query(
        `SELECT amount_due FROM term_fees tf
         JOIN students s ON tf.student_id = s.id
         WHERE tf.term_id = $1 AND s.cls = $2 LIMIT 1`,
        [term.id, cls]
      )

      const amountDue = feeResult.rows.length > 0 ? feeResult.rows[0].amount_due : 600

      // Create term fee record for new student
      await pool.query(
        `INSERT INTO term_fees (student_id, term_id, amount_due, amount_paid)
         VALUES ($1, $2, $3, 0)
         ON CONFLICT (student_id, term_id) DO NOTHING`,
        [student.id, term.id, amountDue]
      )
    }

    res.status(201).json(formatStudent(result.rows[0]))
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
})

// PUT update student
router.put("/:id", async (req, res) => {
  if (!isAdmin(req, res)) return
  try {
    const { id } = req.params
    const { fname, lname, cls, gender, contact } = req.body
    const result = await pool.query(
      // ✅ No fees_due in this query anymore
      "UPDATE students SET fname=$1, lname=$2, cls=$3, gender=$4, contact=$5 WHERE id=$6 RETURNING *",
      [fname, lname, cls, gender, contact, id]
    )
    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Student not found" })
    }
    res.json(formatStudent(result.rows[0]))
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
})

// PATCH record fee payment
router.patch("/:id/fees", async (req, res) => {
  try {
    const { id } = req.params
    const { amount } = req.body
    const student = await pool.query("SELECT * FROM students WHERE id = $1", [id])
    if (student.rows.length === 0) {
      return res.status(404).json({ error: "Student not found" })
    }
    const s = student.rows[0]
    const newPaid = Math.min(s.fees_due, s.fees_paid + parseFloat(amount))
    const result = await pool.query(
      "UPDATE students SET fees_paid = $1 WHERE id = $2 RETURNING *",
      [newPaid, id]
    )
    res.json(formatStudent(result.rows[0]))
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
})

// DELETE student
router.delete("/:id", async (req, res) => {
  try {
    const { id } = req.params
    const result = await pool.query("DELETE FROM students WHERE id = $1 RETURNING *", [id])
    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Student not found" })
    }
    res.json({ message: "Student deleted successfully" })
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
})

export default router