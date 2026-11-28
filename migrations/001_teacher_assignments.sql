-- ─────────────────────────────────────────────
-- 001: What each teacher teaches.
-- One row per (teacher, class, subject), e.g.
--   Mr Mensah → Class 3 → Mathematics
--   Mr Mensah → Class 4 → Mathematics
-- A "class teacher" who teaches everything in a class simply has one row
-- for every subject in that class.
--
-- Deleting a user or subject removes their rows automatically (ON DELETE CASCADE).
-- Safe to run more than once (IF NOT EXISTS).
-- ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS teacher_assignments (
  user_id    INTEGER     NOT NULL REFERENCES users(id)    ON DELETE CASCADE,
  cls        VARCHAR(50) NOT NULL,
  subject_id INTEGER     NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, cls, subject_id)
);
