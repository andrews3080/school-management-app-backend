import express from "express"
import pool from "../db.js"
import { isAdminUser, requireAdmin, getTeacherClasses } from "../helpers/access.js"

const router = express.Router()

// Shape of a student sent to the frontend.
// (The old fees_due / fees_paid columns are NOT sent: fees live in term_fees,
//  and teachers must never receive fee information.)
const formatStudent = (s) => ({
  id:          s.id,
  fname:       s.fname,
  lname:       s.lname,
  cls:         s.cls,
  gender:      s.gender,
  contact:     s.contact,
  status:      s.status,        // "active" or "withdrawn"
  left_on:     s.left_on,       // date they left (withdrawn only)
  left_reason: s.left_reason,
  admission_no:  s.admission_no,    // e.g. ADM-0005
  date_of_birth: s.date_of_birth,   // "2016-03-14" (or null)
  guardian_name: s.guardian_name,
})

// Check and tidy the optional details from a form.
// Returns { admissionNo, dob, guardian } or { error }.
const readDetails = (body) => {
  const admissionNo = String(body.admission_no || "").trim().slice(0, 30) || null
  const guardian    = String(body.guardian_name || "").trim().slice(0, 100) || null
  let dob = body.date_of_birth || null
  if (dob) {
    const d = new Date(dob)
    if (Number.isNaN(d.getTime()))  return { error: "Invalid date of birth" }
    if (d > new Date())             return { error: "Date of birth can't be in the future" }
    if (d.getFullYear() < 1950)     return { error: "Please check the date of birth" }
    dob = String(dob).slice(0, 10)
  }
  return { admissionNo, dob, guardian }
}

// Friendly message for the "admission number already used" database error
const duplicateAdmission = (error) =>
  error.code === "23505" && String(error.constraint || "").includes("admission_no")

// GET students
//   ?status=active (default) | withdrawn
//   admin   → every student with that status
//   teacher → only ACTIVE students in the classes they teach
router.get("/", async (req, res) => {
  try {
    const status = req.query.status === "withdrawn" ? "withdrawn" : "active"
    let result
    if (isAdminUser(req)) {
      result = await pool.query(
        `SELECT s.* FROM students s
         LEFT JOIN classes c ON c.name = s.cls
         WHERE s.status = $1
         ORDER BY c.sort_order, s.fname`,   // classes in the admin's order (KG before Class 1)
        [status]
      )
    } else {
      const classes = await getTeacherClasses(req.user.id)
      result = await pool.query(
        `SELECT s.* FROM students s
         LEFT JOIN classes c ON c.name = s.cls
         WHERE s.cls = ANY($1) AND s.status = 'active'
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
    const details = readDetails(req.body)
    if (details.error) return res.status(400).json({ error: details.error })

    // Add student
    const result = await pool.query(
      `INSERT INTO students (fname, lname, cls, gender, contact, admission_no, date_of_birth, guardian_name, fees_due, fees_paid)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 0, 0) RETURNING *`,
      [fname, lname, cls, gender, contact, details.admissionNo, details.dob, details.guardian]
    )
    let student = result.rows[0]

    // No admission number typed? Make one from their id, e.g. ADM-0007
    if (!student.admission_no) {
      student = (await pool.query(
        "UPDATE students SET admission_no = 'ADM-' || LPAD(id::text, 4, '0') WHERE id = $1 RETURNING *",
        [student.id]
      )).rows[0]
    }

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
    if (duplicateAdmission(error)) {
      return res.status(400).json({ error: "That admission number is already used by another student" })
    }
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
    const details = readDetails(req.body)
    if (details.error) return res.status(400).json({ error: details.error })

    // An empty admission number keeps the old one (COALESCE) — it's never removed
    const result = await pool.query(
      `UPDATE students
       SET fname=$1, lname=$2, cls=$3, gender=$4, contact=$5,
           admission_no = COALESCE($6, admission_no), date_of_birth = $7, guardian_name = $8
       WHERE id=$9 RETURNING *`,
      [fname, lname, cls, gender, contact, details.admissionNo, details.dob, details.guardian, id]
    )
    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Student not found" })
    }
    res.json(formatStudent(result.rows[0]))
  } catch (error) {
    if (duplicateAdmission(error)) {
      return res.status(400).json({ error: "That admission number is already used by another student" })
    }
    if (error.code === "23503") {   // class not in the classes table
      return res.status(400).json({ error: "That class doesn't exist. Add it on the Classes page first." })
    }
    res.status(500).json({ error: error.message })
  }
})

// PUT withdraw a student who has left the school (admin only)
// Their payments and scores are KEPT; they just stop appearing in lists.
// Body: { reason: "Transferred", date: "2026-12-20" }   (date optional → today)
router.put("/:id/withdraw", async (req, res) => {
  if (!requireAdmin(req, res)) return
  try {
    const reason = String(req.body.reason || "").trim()
    if (!reason) {
      return res.status(400).json({ error: "Please give a reason (e.g. Transferred to another school)" })
    }
    const date = req.body.date || null
    if (date && Number.isNaN(Date.parse(date))) {
      return res.status(400).json({ error: "Invalid date" })
    }
    const result = await pool.query(
      `UPDATE students
       SET status = 'withdrawn', left_reason = $1, left_on = COALESCE($2::date, CURRENT_DATE)
       WHERE id = $3 AND status = 'active'
       RETURNING *`,
      [reason, date, req.params.id]
    )
    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Active student not found" })
    }
    res.json(formatStudent(result.rows[0]))
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
})

// PUT bring a withdrawn student back (admin only)
router.put("/:id/reinstate", async (req, res) => {
  if (!requireAdmin(req, res)) return
  try {
    const result = await pool.query(
      `UPDATE students
       SET status = 'active', left_reason = NULL, left_on = NULL
       WHERE id = $1 AND status = 'withdrawn'
       RETURNING *`,
      [req.params.id]
    )
    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Withdrawn student not found" })
    }
    res.json(formatStudent(result.rows[0]))
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
})

// DELETE a student permanently (admin only)
// Only for students added BY MISTAKE: anyone with payments or scores must be
// withdrawn instead, so the school's records are never lost.
router.delete("/:id", async (req, res) => {
  if (!requireAdmin(req, res)) return
  try {
    const { id } = req.params
    const counts = await pool.query(
      `SELECT (SELECT COUNT(*) FROM payments    WHERE student_id = $1)::int AS payments,
              (SELECT COUNT(*) FROM assessments WHERE student_id = $1)::int AS scores`,
      [id]
    )
    const { payments, scores } = counts.rows[0]
    if (payments > 0 || scores > 0) {
      const what = [payments && `${payments} payment(s)`, scores && `${scores} score(s)`].filter(Boolean).join(" and ")
      return res.status(400).json({
        error: `This student has ${what} on record, so they can't be deleted. Withdraw them instead.`,
      })
    }
    const result = await pool.query("DELETE FROM students WHERE id = $1 RETURNING *", [id])
    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Student not found" })
    }
    res.json({ message: "Student deleted" })
  } catch (error) {
    // 23503 = a payment was added at the same moment; the database protects it
    if (error.code === "23503") {
      return res.status(400).json({ error: "This student has records, so they can't be deleted. Withdraw them instead." })
    }
    res.status(500).json({ error: error.message })
  }
})

// (The old PATCH /:id/fees route was removed: it used the legacy fee columns,
//  had no admin check, and nothing in the app called it any more.
//  Payments are recorded through /api/terms/:termId/fees/:studentId.)

export default router
