// ─────────────────────────────────────────────
// Grading rules — shared by every route that saves scores.
//
// ✏️ The class score / exam score split. Ghanaian schools commonly use
//    30 + 70. If your school uses 50 + 50, change these two numbers
//    (they must add up to 100), and the same two in the frontend's
//    src/utils/constants.js.
// ─────────────────────────────────────────────
export const CLASS_MAX = 30
export const EXAM_MAX  = 70

// Total (0–100) → letter grade
export const gradeFor = (total) =>
  total >= 80 ? "A" :
  total >= 70 ? "B" :
  total >= 60 ? "C" :
  total >= 50 ? "D" : "F"
