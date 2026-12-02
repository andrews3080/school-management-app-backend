import pool from "../db.js"

// ─────────────────────────────────────────────
// Access helpers — "who is allowed to see/do what".
// Used by the route files so the rules live in ONE place.
//
// Rules:
//   admin   → everything
//   teacher → only students in classes they teach,
//             only scores for the subjects they teach in those classes,
//             no fee information at all
// ─────────────────────────────────────────────

export const isAdminUser = (req) => req.user?.role === "admin"

// Stop the request with 403 unless the user is an admin.
// Usage:  if (!requireAdmin(req, res)) return
export const requireAdmin = (req, res) => {
  if (!isAdminUser(req)) {
    res.status(403).json({ error: "Access denied. Admins only." })
    return false
  }
  return true
}

// All of a teacher's assignments: [{ cls, subject_id, subject_name }, ...]
export const getAssignments = async (userId) => {
  const result = await pool.query(
    `SELECT ta.cls, ta.subject_id, s.name AS subject_name
     FROM teacher_assignments ta
     JOIN subjects s ON s.id = ta.subject_id
     LEFT JOIN classes c ON c.name = ta.cls
     WHERE ta.user_id = $1
     ORDER BY c.sort_order, s.name`,   // classes in the admin's order
    [userId]
  )
  return result.rows
}

// Just the class names a teacher teaches in, e.g. ["Class 3", "Class 4"]
export const getTeacherClasses = async (userId) => {
  const result = await pool.query(
    `SELECT ta.cls FROM teacher_assignments ta
     LEFT JOIN classes c ON c.name = ta.cls
     WHERE ta.user_id = $1
     GROUP BY ta.cls, c.sort_order
     ORDER BY c.sort_order`,
    [userId]
  )
  return result.rows.map(r => r.cls)
}

// Does this teacher teach this subject in this class?
export const teaches = async (userId, cls, subjectId) => {
  const result = await pool.query(
    "SELECT 1 FROM teacher_assignments WHERE user_id = $1 AND cls = $2 AND subject_id = $3",
    [userId, cls, subjectId]
  )
  return result.rows.length > 0
}
