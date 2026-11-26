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



// ─── STATIC NAMED ROUTES FIRST ───────────────────────────────────────────────

// GET all academic years
router.get("/years", async (req, res) => {
  try {
    const result = await pool.query("SELECT * FROM academic_years ORDER BY id")
    res.json(result.rows)
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
})

// GET all terms for a year
router.get("/years/:yearId/terms", async (req, res) => {
  try {
    const { yearId } = req.params
    const result = await pool.query(
      "SELECT * FROM terms WHERE academic_year_id = $1 ORDER BY term_number",
      [yearId]
    )
    res.json(result.rows)
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
})

// GET current term
router.get("/current", async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT t.*, ay.year FROM terms t
       JOIN academic_years ay ON t.academic_year_id = ay.id
       WHERE t.is_current = true LIMIT 1`
    )
    if (result.rows.length === 0) {
      return res.status(404).json({ error: "No current term set" })
    }
    res.json(result.rows[0])
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
})

// GET all subjects
router.get("/subjects", async (req, res) => {
  try {
    const result = await pool.query("SELECT * FROM subjects ORDER BY name")
    res.json(result.rows)
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
})

// GET dashboard stats for current term
router.get("/stats", async (req, res) => {
  try {
    const termResult = await pool.query(
      "SELECT * FROM terms WHERE is_current = true LIMIT 1"
    )
    if (termResult.rows.length === 0) {
      return res.json({ totalCollected: 0, totalDue: 0, outstanding: 0, paymentRate: 0 })
    }
    const term = termResult.rows[0]
    const result = await pool.query(
      `SELECT SUM(amount_due) as total_due, SUM(amount_paid) as total_collected
       FROM term_fees WHERE term_id = $1`,
      [term.id]
    )
    const totalDue       = parseInt(result.rows[0].total_due)       || 0
    const totalCollected = parseInt(result.rows[0].total_collected) || 0
    const outstanding    = totalDue - totalCollected
    const paymentRate    = totalDue > 0 ? Math.round((totalCollected / totalDue) * 100) : 0
    res.json({ totalCollected, totalDue, outstanding, paymentRate, termName: term.name })
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
})

// GET chart data for dashboard
router.get("/chart-data", async (req, res) => {
  try {
    const termResult = await pool.query(
      "SELECT * FROM terms WHERE is_current = true LIMIT 1"
    )
    if (termResult.rows.length === 0) return res.json([])
    const term = termResult.rows[0]
    const result = await pool.query(
      `SELECT 
        s.cls,
        COUNT(DISTINCT s.id) as student_count,
        SUM(tf.amount_due)   as total_due,
        SUM(tf.amount_paid)  as total_collected
       FROM students s
       LEFT JOIN term_fees tf ON tf.student_id = s.id AND tf.term_id = $1
       GROUP BY s.cls
       ORDER BY s.cls`,
      [term.id]
    )
    res.json(result.rows)
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
})

// GET class summary for current term
router.get("/class-summary", async (req, res) => {
  try {
    const termResult = await pool.query(
      "SELECT * FROM terms WHERE is_current = true LIMIT 1"
    )
    if (termResult.rows.length === 0) return res.json([])
    const term = termResult.rows[0]
    const result = await pool.query(
      `SELECT 
        s.cls,
        COUNT(DISTINCT s.id) as student_count,
        SUM(tf.amount_due)   as total_due,
        SUM(tf.amount_paid)  as total_collected
       FROM students s
       LEFT JOIN term_fees tf ON tf.student_id = s.id AND tf.term_id = $1
       GROUP BY s.cls
       ORDER BY s.cls`,
      [term.id]
    )
    res.json(result.rows)
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
})

// ─── DYNAMIC :termId ROUTES AFTER ────────────────────────────────────────────

// GET term fees for all students in a term
router.get("/:termId/fees", async (req, res) => {
  try {
    const { termId } = req.params
    const result = await pool.query(
      `SELECT tf.*, s.fname, s.lname, s.cls
       FROM term_fees tf
       JOIN students s ON tf.student_id = s.id
       WHERE tf.term_id = $1
       ORDER BY s.cls, s.fname`,
      [termId]
    )
    res.json(result.rows)
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
})

// POST setup term fees per class
router.post("/:termId/fees/setup", async (req, res) => {
  if (!isAdmin(req, res)) return
  try {
    const { termId } = req.params
    const { classFees } = req.body
    const students = await pool.query("SELECT id, cls FROM students")
    for (const student of students.rows) {
      const amount = classFees[student.cls] || 600
      await pool.query(
        `INSERT INTO term_fees (student_id, term_id, amount_due, amount_paid)
         VALUES ($1, $2, $3, 0)
         ON CONFLICT (student_id, term_id) DO UPDATE SET amount_due = $3`,
        [student.id, termId, amount]
      )
    }
    res.json({ message: "Term fees set up successfully" })
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
})

// PATCH record term fee payment
router.patch("/:termId/fees/:studentId", async (req, res) => {
  if (!isAdmin(req, res)) return
  try {
    const { termId, studentId } = req.params
    const { amount } = req.body
    const existing = await pool.query(
      "SELECT * FROM term_fees WHERE term_id = $1 AND student_id = $2",
      [termId, studentId]
    )
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: "Fee record not found" })
    }
    const fee     = existing.rows[0]
    const newPaid = Math.min(fee.amount_due, fee.amount_paid + parseFloat(amount))
    const result  = await pool.query(
      `UPDATE term_fees SET amount_paid = $1
       WHERE term_id = $2 AND student_id = $3 RETURNING *`,
      [newPaid, termId, studentId]
    )
    res.json(result.rows[0])
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
})

// GET all assessments for a term
router.get("/:termId/assessments", async (req, res) => {
  try {
    const { termId } = req.params
    const result = await pool.query(
      `SELECT a.*, s.fname, s.lname, s.cls, sub.name as subject_name
       FROM assessments a
       JOIN students s ON a.student_id = s.id
       JOIN subjects sub ON a.subject_id = sub.id
       WHERE a.term_id = $1
       ORDER BY s.cls, s.fname, sub.name`,
      [termId]
    )
    res.json(result.rows)
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
})

// GET assessments for a student in a term
router.get("/:termId/assessments/:studentId", async (req, res) => {
  try {
    const { termId, studentId } = req.params
    const result = await pool.query(
      `SELECT a.*, s.name as subject_name
       FROM assessments a
       JOIN subjects s ON a.subject_id = s.id
       WHERE a.term_id = $1 AND a.student_id = $2
       ORDER BY s.name`,
      [termId, studentId]
    )
    res.json(result.rows)
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
})

// POST or UPDATE assessment score
router.post("/:termId/assessments", async (req, res) => {
  if (!isAdmin(req, res)) return
  try {
    const { termId } = req.params
    const { studentId, subjectId, score, remarks } = req.body
    const grade =
      score >= 80 ? "A" :
      score >= 70 ? "B" :
      score >= 60 ? "C" :
      score >= 50 ? "D" : "F"
    const result = await pool.query(
      `INSERT INTO assessments (student_id, term_id, subject_id, score, grade, remarks)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (student_id, term_id, subject_id)
       DO UPDATE SET score = $4, grade = $5, remarks = $6
       RETURNING *`,
      [studentId, termId, subjectId, score, grade, remarks]
    )
    res.json(result.rows[0])
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
})

export default router