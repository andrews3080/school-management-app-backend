import express from "express"
import pool from "../db.js"
import { requireAdmin as isAdmin, isAdminUser, teaches } from "../helpers/access.js"
import { DEFAULT_CLASS_MAX, DEFAULT_EXAM_MAX, gradeFor, GRADE_SQL, getSplit } from "../helpers/grading.js"

const router = express.Router()

// Rules (see helpers/access.js):
//   • Everything about FEES is admin-only — teachers get no fee information.
//   • Teachers see/enter ASSESSMENTS only for the subjects they teach,
//     in the classes they teach them.


// ─── STATIC NAMED ROUTES FIRST ───────────────────────────────────────────────

// GET all academic years (newest first)
router.get("/years", async (req, res) => {
  try {
    const result = await pool.query("SELECT * FROM academic_years ORDER BY year DESC")
    res.json(result.rows)
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
})

// POST create a new academic year + its 3 terms (admin only)
// Body: { year: "2025/2026", terms: [{ start_date, end_date }, x3]  ← dates optional }
router.post("/years", async (req, res) => {
  if (!isAdmin(req, res)) return

  const { year, terms = [] } = req.body

  // Year must look like "2025/2026" and the second year must follow the first
  const match = /^(\d{4})\/(\d{4})$/.exec(year || "")
  if (!match || Number(match[2]) !== Number(match[1]) + 1) {
    return res.status(400).json({ error: 'Year must look like "2025/2026"' })
  }

  // A "client" lets us run several queries as ONE transaction:
  // either the year AND all 3 terms are saved, or nothing is.
  const client = await pool.connect()
  try {
    await client.query("BEGIN")

    const yearResult = await client.query(
      "INSERT INTO academic_years (year, is_current) VALUES ($1, false) RETURNING *",
      [year]
    )
    const newYear = yearResult.rows[0]

    const createdTerms = []
    for (let n = 1; n <= 3; n++) {
      const dates = terms[n - 1] || {}
      const termResult = await client.query(
        `INSERT INTO terms (academic_year_id, term_number, name, start_date, end_date, is_current)
         VALUES ($1, $2, $3, $4, $5, false) RETURNING *`,
        [newYear.id, n, `Term ${n}`, dates.start_date || null, dates.end_date || null]
      )
      createdTerms.push(termResult.rows[0])
    }

    await client.query("COMMIT")
    res.status(201).json({ ...newYear, terms: createdTerms })
  } catch (error) {
    await client.query("ROLLBACK")
    // 23505 = Postgres "unique value already exists" error
    if (error.code === "23505") {
      return res.status(400).json({ error: `${year} already exists` })
    }
    res.status(500).json({ error: error.message })
  } finally {
    client.release()   // always give the connection back to the pool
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

// GET all subjects, with how many teachers teach each one and how many
// scores have been recorded for it (used by the admin Subjects page)
router.get("/subjects", async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT s.*,
              (SELECT COUNT(DISTINCT ta.user_id) FROM teacher_assignments ta WHERE ta.subject_id = s.id)::int AS teacher_count,
              (SELECT COUNT(*) FROM assessments a WHERE a.subject_id = s.id)::int AS score_count
       FROM subjects s
       ORDER BY s.name`
    )
    res.json(result.rows)
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
})

// Check a subject name from the request: trimmed, 2–100 characters.
// Returns the clean name, or null (after sending a 400) if it's not valid.
const cleanSubjectName = (req, res) => {
  const name = String(req.body.name || "").trim().replace(/\s+/g, " ")
  if (name.length < 2 || name.length > 100) {
    res.status(400).json({ error: "Subject name must be 2–100 characters" })
    return null
  }
  return name
}

// Is there already a subject with this name? (ignores upper/lower case,
// so "maths" and "Maths" count as the same). exceptId = the one being renamed.
const subjectNameTaken = async (name, exceptId = 0) => {
  const r = await pool.query(
    "SELECT 1 FROM subjects WHERE LOWER(name) = LOWER($1) AND id <> $2",
    [name, exceptId]
  )
  return r.rows.length > 0
}

// POST add a subject (admin only)   Body: { name: "Ghanaian Language" }
router.post("/subjects", async (req, res) => {
  if (!isAdmin(req, res)) return
  try {
    const name = cleanSubjectName(req, res)
    if (!name) return
    if (await subjectNameTaken(name)) {
      return res.status(400).json({ error: `"${name}" already exists` })
    }
    const result = await pool.query(
      "INSERT INTO subjects (name) VALUES ($1) RETURNING *", [name]
    )
    res.status(201).json({ ...result.rows[0], teacher_count: 0, score_count: 0 })
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
})

// PUT rename a subject (admin only) — existing scores keep pointing to it
router.put("/subjects/:id", async (req, res) => {
  if (!isAdmin(req, res)) return
  try {
    const { id } = req.params
    const name = cleanSubjectName(req, res)
    if (!name) return
    if (await subjectNameTaken(name, id)) {
      return res.status(400).json({ error: `"${name}" already exists` })
    }
    const result = await pool.query(
      "UPDATE subjects SET name = $1 WHERE id = $2 RETURNING *", [name, id]
    )
    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Subject not found" })
    }
    res.json(result.rows[0])
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
})

// DELETE a subject (admin only)
// Refused if any scores use it — deleting would lose students' results.
// Teacher assignments for it are removed automatically (ON DELETE CASCADE).
router.delete("/subjects/:id", async (req, res) => {
  if (!isAdmin(req, res)) return
  try {
    const { id } = req.params
    const scores = await pool.query(
      "SELECT COUNT(*)::int AS n FROM assessments WHERE subject_id = $1", [id]
    )
    if (scores.rows[0].n > 0) {
      return res.status(400).json({
        error: `This subject has ${scores.rows[0].n} score(s) recorded, so it can't be deleted. You can rename it instead.`,
      })
    }
    const result = await pool.query("DELETE FROM subjects WHERE id = $1 RETURNING id", [id])
    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Subject not found" })
    }
    res.json({ message: "Subject deleted" })
  } catch (error) {
    // 23503 = a score was added at the same moment; the database protects it
    if (error.code === "23503") {
      return res.status(400).json({ error: "This subject has scores recorded, so it can't be deleted." })
    }
    res.status(500).json({ error: error.message })
  }
})

// GET dashboard stats for current term
router.get("/stats", async (req, res) => {
  if (!isAdmin(req, res)) return   // fee totals: admin only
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
  if (!isAdmin(req, res)) return   // fee chart: admin only
  try {
    const termResult = await pool.query(
      "SELECT * FROM terms WHERE is_current = true LIMIT 1"
    )
    if (termResult.rows.length === 0) return res.json([])
    const term = termResult.rows[0]
    const result = await pool.query(
      `SELECT 
        s.cls,
        COUNT(DISTINCT s.id) FILTER (WHERE s.status = 'active') as student_count,
        SUM(tf.amount_due)   as total_due,
        SUM(tf.amount_paid)  as total_collected
       FROM students s
       LEFT JOIN term_fees tf ON tf.student_id = s.id AND tf.term_id = $1
       LEFT JOIN classes c    ON c.name = s.cls
       WHERE s.status = 'active' OR tf.id IS NOT NULL   -- withdrawn students only if they had fees this term
       GROUP BY s.cls
       ORDER BY MIN(c.sort_order), s.cls`,
      [term.id]
    )
    res.json(result.rows)
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
})

// GET class summary for current term
router.get("/class-summary", async (req, res) => {
  if (!isAdmin(req, res)) return   // fees per class: admin only
  try {
    const termResult = await pool.query(
      "SELECT * FROM terms WHERE is_current = true LIMIT 1"
    )
    if (termResult.rows.length === 0) return res.json([])
    const term = termResult.rows[0]
    const result = await pool.query(
      `SELECT 
        s.cls,
        COUNT(DISTINCT s.id) FILTER (WHERE s.status = 'active') as student_count,
        SUM(tf.amount_due)   as total_due,
        SUM(tf.amount_paid)  as total_collected
       FROM students s
       LEFT JOIN term_fees tf ON tf.student_id = s.id AND tf.term_id = $1
       LEFT JOIN classes c    ON c.name = s.cls
       WHERE s.status = 'active' OR tf.id IS NOT NULL   -- withdrawn students only if they had fees this term
       GROUP BY s.cls
       ORDER BY MIN(c.sort_order), s.cls`,
      [term.id]
    )
    res.json(result.rows)
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
})

// ─── DYNAMIC :termId ROUTES AFTER ────────────────────────────────────────────

// PUT make this term the current one (admin only)
// Only ONE term (and its year) can be current at a time, so we switch
// everything off first, then switch this one on — all in one transaction.
router.put("/:termId/set-current", async (req, res) => {
  if (!isAdmin(req, res)) return

  const client = await pool.connect()
  try {
    const { termId } = req.params
    await client.query("BEGIN")

    const termResult = await client.query("SELECT * FROM terms WHERE id = $1", [termId])
    if (termResult.rows.length === 0) {
      await client.query("ROLLBACK")
      return res.status(404).json({ error: "Term not found" })
    }
    const term = termResult.rows[0]

    await client.query("UPDATE terms SET is_current = (id = $1)", [termId])
    await client.query("UPDATE academic_years SET is_current = (id = $1)", [term.academic_year_id])

    await client.query("COMMIT")
    res.json({ ...term, is_current: true })
  } catch (error) {
    await client.query("ROLLBACK")
    res.status(500).json({ error: error.message })
  } finally {
    client.release()
  }
})

// GET term fees for all students in a term
router.get("/:termId/fees", async (req, res) => {
  if (!isAdmin(req, res)) return   // fee records: admin only
  try {
    const { termId } = req.params
    const result = await pool.query(
      `SELECT tf.*, s.fname, s.lname, s.cls, s.status
       FROM term_fees tf
       JOIN students s ON tf.student_id = s.id
       LEFT JOIN classes c ON c.name = s.cls
       WHERE tf.term_id = $1
       ORDER BY c.sort_order, s.fname`,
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
    const { classFees = {} } = req.body
    // Only students still at the school (withdrawn students get no new fees)
    const students = await pool.query("SELECT id, cls FROM students WHERE status = 'active'")
    for (const student of students.rows) {
      // A fee of 0 is allowed (e.g. free KG); only a missing/invalid fee falls back to GH₵600
      const fee = Number(classFees[student.cls])
      const amount = Number.isFinite(fee) && fee >= 0 ? fee : 600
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

// (Recording payments moved to routes/payments.js — POST /api/payments —
//  so every payment gets its own record and receipt number.)

// GET all assessments for a term
//   admin   → all of them
//   teacher → only the subjects they teach, in the classes they teach them
//             (the JOIN on teacher_assignments does the filtering)
router.get("/:termId/assessments", async (req, res) => {
  try {
    const { termId } = req.params
    const base = `SELECT a.*, s.fname, s.lname, s.cls, sub.name as subject_name
       FROM assessments a
       JOIN students s ON a.student_id = s.id
       JOIN subjects sub ON a.subject_id = sub.id
       LEFT JOIN classes c ON c.name = s.cls`
    const order = "ORDER BY c.sort_order, s.fname, sub.name"

    const result = isAdminUser(req)
      ? await pool.query(`${base} WHERE a.term_id = $1 ${order}`, [termId])
      : await pool.query(
          `${base}
           JOIN teacher_assignments ta
             ON ta.user_id = $2 AND ta.cls = s.cls AND ta.subject_id = a.subject_id
           WHERE a.term_id = $1 ${order}`,
          [termId, req.user.id]
        )
    res.json(result.rows)
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
})

// GET assessments for one student in a term (teachers: only their subjects)
router.get("/:termId/assessments/:studentId", async (req, res) => {
  try {
    const { termId, studentId } = req.params
    const base = `SELECT a.*, sub.name as subject_name
       FROM assessments a
       JOIN subjects sub ON a.subject_id = sub.id
       JOIN students s ON s.id = a.student_id`

    const result = isAdminUser(req)
      ? await pool.query(`${base} WHERE a.term_id = $1 AND a.student_id = $2 ORDER BY sub.name`, [termId, studentId])
      : await pool.query(
          `${base}
           JOIN teacher_assignments ta
             ON ta.user_id = $3 AND ta.cls = s.cls AND ta.subject_id = a.subject_id
           WHERE a.term_id = $1 AND a.student_id = $2 ORDER BY sub.name`,
          [termId, studentId, req.user.id]
        )
    res.json(result.rows)
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
})

// POST or UPDATE an assessment score
//   admin   → any student, any subject
//   teacher → only a subject they teach, for a student in that class
router.post("/:termId/assessments", async (req, res) => {
  try {
    const { termId } = req.params
    const { studentId, subjectId, remarks } = req.body
    if (!studentId || !subjectId) {
      return res.status(400).json({ error: "Student and subject are required" })
    }

    const student = await pool.query("SELECT cls FROM students WHERE id = $1", [studentId])
    if (student.rows.length === 0) {
      return res.status(404).json({ error: "Student not found" })
    }
    const cls = student.rows[0].cls

    // Teachers: make sure they teach this subject in this student's class
    if (!isAdminUser(req) && !(await teaches(req.user.id, cls, subjectId))) {
      return res.status(403).json({ error: "You don't teach this subject in this student's class" })
    }

    // The split the teacher chose for this subject + class this term (default 30 + 70)
    const { classMax, examMax } = await getSplit(pool, termId, cls, subjectId)

    const classScore = Number(req.body.classScore)
    const examScore  = Number(req.body.examScore)
    const inRange = (v, max) => req.body[v] !== "" && req.body[v] != null &&
      Number.isFinite(Number(req.body[v])) && Number(req.body[v]) >= 0 && Number(req.body[v]) <= max

    if (!inRange("classScore", classMax)) {
      return res.status(400).json({ error: `Class score must be from 0 to ${classMax}` })
    }
    if (!inRange("examScore", examMax)) {
      return res.status(400).json({ error: `Exam score must be from 0 to ${examMax}` })
    }
    const score = Math.round((classScore + examScore) * 100) / 100   // total out of 100, 2 decimals
    const grade = gradeFor(score)

    const result = await pool.query(
      `INSERT INTO assessments (student_id, term_id, subject_id, class_score, exam_score, class_max, exam_max, score, grade, remarks)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT (student_id, term_id, subject_id)
       DO UPDATE SET class_score = $4, exam_score = $5, class_max = $6, exam_max = $7,
                     score = $8, grade = $9, remarks = $10
       RETURNING *`,
      [studentId, termId, subjectId, classScore, examScore, classMax, examMax, score, grade, remarks]
    )
    res.json(result.rows[0])
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
})

// ─────────────────────────────────────────────
// SCORE SPLITS — class score % / exam score % per subject + class + term.
// Chosen by the teacher who teaches it (or an admin). No row = default.
// ─────────────────────────────────────────────

// GET the splits set for a term (teachers: only their own subjects/classes)
// → { default: { class_max, exam_max }, settings: [{ cls, subject_id, subject_name, class_max, exam_max, ... }] }
router.get("/:termId/score-settings", async (req, res) => {
  try {
    const { termId } = req.params
    const result = isAdminUser(req)
      ? await pool.query(
          `SELECT ss.*, s.name AS subject_name FROM score_settings ss
           JOIN subjects s ON s.id = ss.subject_id
           WHERE ss.term_id = $1 ORDER BY ss.cls, s.name`, [termId])
      : await pool.query(
          `SELECT ss.*, s.name AS subject_name FROM score_settings ss
           JOIN subjects s ON s.id = ss.subject_id
           JOIN teacher_assignments ta ON ta.user_id = $2 AND ta.cls = ss.cls AND ta.subject_id = ss.subject_id
           WHERE ss.term_id = $1 ORDER BY ss.cls, s.name`, [termId, req.user.id])
    res.json({
      default:  { class_max: DEFAULT_CLASS_MAX, exam_max: DEFAULT_EXAM_MAX },
      settings: result.rows,
    })
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
})

// PUT set the split for one subject in one class this term
// Body: { cls: "Class 3", subjectId: 1, classMax: 40 }   (exam = 100 − class)
// Scores already entered are RESCALED to the new split, keeping each mark's
// proportion (24/30 → 32/40), and totals + grades are recalculated.
router.put("/:termId/score-settings", async (req, res) => {
  const { termId } = req.params
  const { cls, subjectId } = req.body
  const classMax = Number(req.body.classMax)

  if (!cls || !Number.isInteger(Number(subjectId))) {
    return res.status(400).json({ error: "Class and subject are required" })
  }
  if (!Number.isInteger(classMax) || classMax < 0 || classMax > 100) {
    return res.status(400).json({ error: "Class score % must be a whole number from 0 to 100" })
  }
  const examMax = 100 - classMax

  if (!isAdminUser(req) && !(await teaches(req.user.id, cls, subjectId))) {
    return res.status(403).json({ error: "You don't teach this subject in this class" })
  }

  const client = await pool.connect()
  try {
    await client.query("BEGIN")

    await client.query(
      `INSERT INTO score_settings (term_id, cls, subject_id, class_max, exam_max, updated_by_name)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (term_id, cls, subject_id)
       DO UPDATE SET class_max = $4, exam_max = $5, updated_by_name = $6, updated_at = NOW()`,
      [termId, cls, subjectId, classMax, examMax, req.user.name]
    )

    // Rescale scores already entered with a split, for students in this class.
    // (A part that was out of 0 can't be scaled, so it becomes 0.)
    const rescaled = await client.query(
      `WITH scaled AS (
         SELECT a.id,
                ROUND(CASE WHEN a.class_max > 0 THEN a.class_score * $4 / a.class_max ELSE 0 END, 2) AS new_class,
                ROUND(CASE WHEN a.exam_max  > 0 THEN a.exam_score  * $5 / a.exam_max  ELSE 0 END, 2) AS new_exam
         FROM assessments a
         JOIN students s ON s.id = a.student_id
         WHERE a.term_id = $1 AND a.subject_id = $2 AND s.cls = $3
           AND a.class_score IS NOT NULL
           AND (a.class_max IS DISTINCT FROM $4 OR a.exam_max IS DISTINCT FROM $5)
       )
       UPDATE assessments a
       SET class_score = scaled.new_class,
           exam_score  = scaled.new_exam,
           class_max   = $4,
           exam_max    = $5,
           score       = scaled.new_class + scaled.new_exam,
           grade       = ${GRADE_SQL("(scaled.new_class + scaled.new_exam)")}
       FROM scaled
       WHERE a.id = scaled.id`,
      [termId, subjectId, cls, classMax, examMax]
    )

    await client.query("COMMIT")
    res.json({ message: "Split saved", class_max: classMax, exam_max: examMax, rescaled: rescaled.rowCount })
  } catch (error) {
    await client.query("ROLLBACK")
    res.status(500).json({ error: error.message })
  } finally {
    client.release()
  }
})

export default router