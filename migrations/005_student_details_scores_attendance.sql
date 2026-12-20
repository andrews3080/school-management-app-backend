-- ─────────────────────────────────────────────
-- 005: Student details, class + exam scores, attendance
--
-- STUDENT DETAILS
--   admission_no  – e.g. ADM-0005 (made automatically if left blank; unique,
--                   ignoring upper/lower case). Existing students get one now.
--   date_of_birth, guardian_name
--
-- CLASS + EXAM SCORES
--   assessments.score stays the TOTAL (0–100), so everything that reads it
--   keeps working. class_score and exam_score are stored next to it.
--   The split (30 + 70 by default) is set in helpers/grading.js, so the
--   database only checks each part is 0–100.
--   Older scores have no split (both NULL) — they still show their total.
--
-- ATTENDANCE
--   One row per student per school day: present / late / absent.
--
-- Runs once (npm run migrate records it).
-- ─────────────────────────────────────────────
BEGIN;

-- ── Student details ──
ALTER TABLE students ADD COLUMN IF NOT EXISTS admission_no  VARCHAR(30);
ALTER TABLE students ADD COLUMN IF NOT EXISTS date_of_birth DATE;
ALTER TABLE students ADD COLUMN IF NOT EXISTS guardian_name VARCHAR(100);

UPDATE students SET admission_no = 'ADM-' || LPAD(id::text, 4, '0') WHERE admission_no IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS students_admission_no_key ON students (LOWER(admission_no));

-- ── Class + exam scores ──
ALTER TABLE assessments ADD COLUMN IF NOT EXISTS class_score NUMERIC(5,2);
ALTER TABLE assessments ADD COLUMN IF NOT EXISTS exam_score  NUMERIC(5,2);
ALTER TABLE assessments DROP CONSTRAINT IF EXISTS assessments_class_score_check;
ALTER TABLE assessments ADD  CONSTRAINT assessments_class_score_check CHECK (class_score IS NULL OR class_score BETWEEN 0 AND 100);
ALTER TABLE assessments DROP CONSTRAINT IF EXISTS assessments_exam_score_check;
ALTER TABLE assessments ADD  CONSTRAINT assessments_exam_score_check  CHECK (exam_score  IS NULL OR exam_score  BETWEEN 0 AND 100);

-- ── Attendance ──
CREATE TABLE IF NOT EXISTS attendance (
  id               SERIAL       PRIMARY KEY,
  student_id       INTEGER      NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  term_id          INTEGER      REFERENCES terms(id),
  date             DATE         NOT NULL,
  status           VARCHAR(10)  NOT NULL CHECK (status IN ('present', 'late', 'absent')),
  recorded_by_name VARCHAR(100),
  updated_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  UNIQUE (student_id, date)                 -- one mark per student per day
);
CREATE INDEX IF NOT EXISTS attendance_term_idx ON attendance (term_id);
CREATE INDEX IF NOT EXISTS attendance_date_idx ON attendance (date);

COMMIT;
