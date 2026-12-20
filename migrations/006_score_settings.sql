-- ─────────────────────────────────────────────
-- 006: Teachers choose the class score / exam score split
--
-- score_settings: one row per TERM + CLASS + SUBJECT, e.g.
--   Term 2 · Class 3 · Mathematics → class 40, exam 60
-- No row = the default split (30 + 70, set in helpers/grading.js).
-- Every student in that subject + class uses the same split (fair positions).
--
-- assessments.class_max / exam_max: the split each score was entered with,
-- so a score always shows correctly (e.g. 24 / 30). When a teacher changes
-- the split, existing scores are rescaled to it (routes/terms.js).
--
-- Runs once (npm run migrate records it).
-- ─────────────────────────────────────────────
BEGIN;

CREATE TABLE IF NOT EXISTS score_settings (
  term_id         INTEGER      NOT NULL REFERENCES terms(id),
  cls             VARCHAR(50)  NOT NULL REFERENCES classes(name) ON UPDATE CASCADE ON DELETE CASCADE,
  subject_id      INTEGER      NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  class_max       NUMERIC(5,2) NOT NULL CHECK (class_max BETWEEN 0 AND 100),
  exam_max        NUMERIC(5,2) NOT NULL CHECK (exam_max  BETWEEN 0 AND 100),
  updated_by_name VARCHAR(100),
  updated_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  PRIMARY KEY (term_id, cls, subject_id),
  CHECK (class_max + exam_max = 100)
);

ALTER TABLE assessments ADD COLUMN IF NOT EXISTS class_max NUMERIC(5,2);
ALTER TABLE assessments ADD COLUMN IF NOT EXISTS exam_max  NUMERIC(5,2);

-- Scores already entered with the split were all 30 + 70
UPDATE assessments SET class_max = 30, exam_max = 70
WHERE class_score IS NOT NULL AND class_max IS NULL;

COMMIT;
