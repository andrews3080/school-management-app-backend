// ─────────────────────────────────────────────
// Grading rules — shared by every route that saves scores.
//
// The class score / exam score split is chosen by the TEACHER for each
// subject + class + term (score_settings table). These numbers are only the
// DEFAULT used when nobody has chosen one yet. They must add up to 100.
// ─────────────────────────────────────────────
export const DEFAULT_CLASS_MAX = 30
export const DEFAULT_EXAM_MAX  = 70

// Total (0–100) → letter grade
export const gradeFor = (total) =>
  total >= 80 ? "A" :
  total >= 70 ? "B" :
  total >= 60 ? "C" :
  total >= 50 ? "D" : "F"

// The same rule written in SQL (used when rescaling many scores at once)
export const GRADE_SQL = (col) => `
  CASE WHEN ${col} >= 80 THEN 'A'
       WHEN ${col} >= 70 THEN 'B'
       WHEN ${col} >= 60 THEN 'C'
       WHEN ${col} >= 50 THEN 'D'
       ELSE 'F' END`

// The split for one subject in one class this term → { classMax, examMax }
// (db = pool or a transaction client)
export const getSplit = async (db, termId, cls, subjectId) => {
  const r = await db.query(
    "SELECT class_max, exam_max FROM score_settings WHERE term_id = $1 AND cls = $2 AND subject_id = $3",
    [termId, cls, subjectId]
  )
  return r.rows.length
    ? { classMax: Number(r.rows[0].class_max), examMax: Number(r.rows[0].exam_max) }
    : { classMax: DEFAULT_CLASS_MAX, examMax: DEFAULT_EXAM_MAX }
}
