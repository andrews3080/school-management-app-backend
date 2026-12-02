import express from "express"
import pool from "../db.js"
import { isAdminUser, requireAdmin, getTeacherClasses } from "../helpers/access.js"

const router = express.Router()

// Shape of a student sent to the frontend.
// (The old fees_due / fees_paid columns are NOT sent: fees live in term_fees,
//  and teachers must never receive fee information.)
const formatStudent = (s) => ({
  id:      s.id,
  fname:   s.fname,
  lname:   s.lname,
  cls:     s.cls,
  gender:  s.gender,
  contact: s.contact,
})

// GET all students
//   admin   → every student
//   teacher → only students in the classes they teach
router.get("/", async (req, res) => {
  try {
    let result
    if (isAdminUser(req)) {
      result = await pool.query(
        `SELECT s.* FROM students s
         LEFT JOIN classes c ON c.name = s.cls
         ORDER BY c.sort_order, s.fname`   // classes in the admin's order (KG before Class 1)
      )
    } else {
      const classes = await getTeacherClasses(req.user.id)
      result = await pool.query(
        `SELECT s.* FROM students s
         LEFT JOIN classes c ON c.name = s.cls
         WHERE s.cls = ANY($1)
         ORDER BY c.sort_order, s.fname`,
        [classes]
      )
    }
    res.json(result.rows.map(formatStudent))
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
})

// GET single student (teachers: only from their own classes)
router.get("/:id", async (req, res) => {
  try {
    const { id } = req.params
    const result = await pool.query("SELECT * FROM students WHERE id = $1", [id])
    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Student not found" })
    }
    const student = result.rows[0]
    if (!isAdminUser(req)) {
      const classes = await getTeacherClasses(req.user.id)
      if (!classes.includes(student.cls)) {
        return res.status(403).json({ error: "This student is not in your classes" })
      }
    }
    res.json(formatStudent(student))
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
})

// POST add new student (admin only)
router.post("/", async (req, res) => {
  if (!requireAdmin(req, res)) return
  try {
    const { fname, lname, cls, gender, contact } = req.body
    if (!fname || !lname || !cls) {
      return res.status(400).json({ error: "First name, last name and class are required" })
    }

    // Add student
    const result = await pool.query(
      "INSERT INTO students (fname, lname, cls, gender, contact, fees_due, fees_paid) VALUES ($1, $2, $3, $4, $5, 0, 0) RETURNING *",
      [fname, lname, cls, gender, contact]
    )
    const student = result.rows[0]

    // Create a fee record for the current term, using the same fee as
    // other students in this class (or GH₵600 if there are none yet)
    const termResult = await pool.query(
      "SELECT * FROM terms WHERE is_current = true LIMIT 1"
    )
    if (termResult.rows.length > 0) {
      const term = termResult.rows[0]
      const feeResult = await pool.query(
        `SELECT amount_due FROM term_fees tf
         JOIN students s ON tf.student_id = s.id
         WHERE tf.term_id = $1 AND s.cls = $2 LIMIT 1`,
        [term.id, cls]
      )
      const amountDue = feeResult.rows.length > 0 ? feeResult.rows[0].amount_due : 600

      await pool.query(
        `INSERT INTO term_fees (student_id, term_id, amount_due, amount_paid)
         VALUES ($1, $2, $3, 0)
         ON CONFLICT (student_id, term_id) DO NOTHING`,
        [student.id, term.id, amountDue]
      )
    }

    res.status(201).json(formatStudent(student))
  } catch (error) {
    if (error.code === "23503") {   // class not in the classes table
      return res.status(400).json({ error: "That class doesn't exist. Add it on the Classes page first." })
    }
    res.status(500).json({ error: error.message })
  }
})

// PUT update student (admin only)
router.put("/:id", async (req, res) => {
  if (!requireAdmin(req, res)) return
  try {
    const { id } = req.params
    const { fname, lname, cls, gender, contact } = req.body
    if (!fname || !lname || !cls) {
      return res.status(400).json({ error: "First name, last name and class are required" })
    }
    const result = await pool.query(
      "UPDATE students SET fname=$1, lname=$2, cls=$3, gender=$4, contact=$5 WHERE id=$6 RETURNING *",
      [fname, lname, cls, gender, contact, id]
    )
    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Student not found" })
    }
    res.json(formatStudent(result.rows[0]))
  } catch (error) {
    if (error.code === "23503") {   // class not in the classes table
      return res.status(400).json({ error: "That class doesn't exist. Add it on the Classes page first." })
    }
    res.status(500).json({ error: error.message })
  }
})

// DELETE student (admin only — this check was missing before!)
router.delete("/:id", async (req, res) => {
  if (!requireAdmin(req, res)) return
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

// (The old PATCH /:id/fees route was removed: it used the legacy fee columns,
//  had no admin check, and nothing in the app called it any more.
//  Payments are recorded through /api/terms/:termId/fees/:studentId.)

export default router
