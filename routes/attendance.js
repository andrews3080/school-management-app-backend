import express from "express"
import pool from "../db.js"
import { isAdminUser, getTeacherClasses } from "../helpers/access.js"

const router = express.Router()

// ─────────────────────────────────────────────
// Attendance — a daily register per class.
//   admin   → any class
//   teacher → only classes they teach in
//
//   GET  /api/attendance?cls=Class 1&date=2026-12-20   → the register for that day
//   POST /api/attendance                               → save the register
//   GET  /api/attendance/summary?termId=2[&cls=...]    → days present per student
// ─────────────────────────────────────────────

const STATUSES = ["present", "late", "absent"]

// Is this user allowed to see/take attendance for this class?
const canUseClass = async (req, cls) =>
  isAdminUser(req) || (await getTeacherClasses(req.user.id)).includes(cls)

// "2026-12-20" (and a real date)?
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || "")) && !Number.isNaN(Date.parse(s))

// Which term does a date belong to? The term whose dates include it,
// otherwise the current term.
const termForDate = async (client, date) => {
  const byDates = await client.query(
    "SELECT id FROM terms WHERE start_date IS NOT NULL AND end_date IS NOT NULL AND $1::date BETWEEN start_date AND end_date LIMIT 1",
    [date]
  )
  if (byDates.rows.length) return byDates.rows[0].id
  const current = await client.query("SELECT id FROM terms WHERE is_current = true LIMIT 1")
  return current.rows[0]?.id || null
}

// ── The register for one class on one day ──
router.get("/", async (req, res) => {
  try {
    const { cls, date } = req.query
    if (!cls || !isDate(date)) {
      return res.status(400).json({ error: "Class and date (YYYY-MM-DD) are required" })
    }
    if (!(await canUseClass(req, cls))) {
      return res.status(403).json({ error: "You don't teach in this class" })
    }
    // Every active student in the class, with their mark for that day (null = not taken)
    const result = await pool.query(
      `SELECT s.id AS student_id, s.fname, s.lname, s.admission_no, a.status, a.recorded_by_name, a.updated_at
       FROM students s
       LEFT JOIN attendance a ON a.student_id = s.id AND a.date = $2
       WHERE s.cls = $1 AND s.status = 'active'
       ORDER BY s.fname, s.lname`,
      [cls, date]
    )
    res.json(result.rows)
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
})

// ── Save the register ──
// Body: { cls: "Class 1", date: "2026-12-20", records: [{ studentId: 3, status: "present" }, ...] }
router.post("/", async (req, res) => {
  const { cls, date, records } = req.body

  if (!cls || !isDate(date)) {
    return res.status(400).json({ error: "Class and date (YYYY-MM-DD) are required" })
  }
  if (new Date(date) > new Date()) {
    return res.status(400).json({ error: "You can't take attendance for a future date" })
  }
  if (!Array.isArray(records) || records.length === 0 ||
      records.some(r => !Number.isInteger(r?.studentId) || !STATUSES.includes(r?.status))) {
    return res.status(400).json({ error: "Mark every student as present, late or absent" })
  }

  const client = await pool.connect()
  try {
    if (!(await canUseClass(req, cls))) {
      return res.status(403).json({ error: "You don't teach in this class" })
    }

    await client.query("BEGIN")

    // Only students who really are active in this class can be marked
    const ids = records.map(r => r.studentId)
    const valid = await client.query(
      "SELECT id FROM students WHERE id = ANY($1) AND cls = $2 AND status = 'active'", [ids, cls]
    )
    if (valid.rows.length !== new Set(ids).size) {
      await client.query("ROLLBACK")
      return res.status(400).json({ error: "The class list changed. Reload the register and try again." })
    }

    const termId = await termForDate(client, date)
    for (const r of records) {
      await client.query(
        `INSERT INTO attendance (student_id, term_id, date, status, recorded_by_name)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (student_id, date)
         DO UPDATE SET status = $4, recorded_by_name = $5, term_id = $2, updated_at = NOW()`,
        [r.studentId, termId, date, r.status, req.user.name]
      )
    }

    await client.query("COMMIT")
    res.json({ message: "Attendance saved", count: records.length })
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {})
    res.status(500).json({ error: error.message })
  } finally {
    client.release()
  }
})

// ── Summary for a term: days present / late / absent per student ──
// "present" on the report card = present + late (they came to school)
router.get("/summary", async (req, res) => {
  try {
    const { termId, cls } = req.query
    if (!termId) return res.status(400).json({ error: "termId is required" })

    let classes = null   // null = all classes (admin)
    if (!isAdminUser(req)) classes = await getTeacherClasses(req.user.id)
    if (cls) {
      if (!(await canUseClass(req, cls))) return res.status(403).json({ error: "You don't teach in this class" })
      classes = [cls]
    }

    const result = await pool.query(
      `SELECT a.student_id, s.fname, s.lname, s.cls,
              COUNT(*)                                     ::int AS days,
              COUNT(*) FILTER (WHERE a.status = 'present') ::int AS present,
              COUNT(*) FILTER (WHERE a.status = 'late')    ::int AS late,
              COUNT(*) FILTER (WHERE a.status = 'absent')  ::int AS absent
       FROM attendance a
       JOIN students s ON s.id = a.student_id
       LEFT JOIN classes c ON c.name = s.cls
       WHERE a.term_id = $1 AND ($2::text[] IS NULL OR s.cls = ANY($2))
       GROUP BY a.student_id, s.fname, s.lname, s.cls, c.sort_order
       ORDER BY c.sort_order, s.fname`,
      [termId, classes]
    )
    res.json(result.rows)
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
})

export default router
