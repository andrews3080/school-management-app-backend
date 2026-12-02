-- ─────────────────────────────────────────────
-- 002: Classes the school runs (KG 1, Class 1, JHS 1, ...).
-- Admins add / rename / reorder / delete them from the Classes page.
--
-- students.cls and teacher_assignments.cls still hold the class NAME,
-- but now must match a row here (FOREIGN KEY), so:
--   • renaming a class renames it for every student and assignment
--     automatically (ON UPDATE CASCADE)
--   • a class that still has students can't be deleted (database refuses)
--   • deleting an empty class removes its teacher assignments (ON DELETE CASCADE)
--
-- sort_order decides the display order (KG before Class 1 before JHS),
-- since sorting by name alone would put "JHS" before "KG".
--
-- Safe to run more than once.
-- ─────────────────────────────────────────────
BEGIN;

CREATE TABLE IF NOT EXISTS classes (
  id         SERIAL      PRIMARY KEY,
  name       VARCHAR(50) NOT NULL UNIQUE,
  sort_order INTEGER     NOT NULL DEFAULT 0
);

-- The classes the app used to have hard-coded
INSERT INTO classes (name, sort_order)
SELECT 'Class ' || n, n * 10
FROM generate_series(1, 6) AS n
ON CONFLICT (name) DO NOTHING;

-- Any other class name already used by a student or teacher assignment,
-- so the foreign keys below don't fail on existing data
INSERT INTO classes (name, sort_order)
SELECT used.cls,
       (SELECT COALESCE(MAX(sort_order), 0) FROM classes) + 10 * ROW_NUMBER() OVER (ORDER BY used.cls)
FROM (
  SELECT DISTINCT cls FROM students            WHERE cls IS NOT NULL
  UNION
  SELECT DISTINCT cls FROM teacher_assignments WHERE cls IS NOT NULL
) AS used
WHERE NOT EXISTS (SELECT 1 FROM classes c WHERE c.name = used.cls);

-- Link students and teacher assignments to the classes table
ALTER TABLE students            DROP CONSTRAINT IF EXISTS students_cls_fkey;
ALTER TABLE students            ADD  CONSTRAINT students_cls_fkey
  FOREIGN KEY (cls) REFERENCES classes(name) ON UPDATE CASCADE;

ALTER TABLE teacher_assignments DROP CONSTRAINT IF EXISTS teacher_assignments_cls_fkey;
ALTER TABLE teacher_assignments ADD  CONSTRAINT teacher_assignments_cls_fkey
  FOREIGN KEY (cls) REFERENCES classes(name) ON UPDATE CASCADE ON DELETE CASCADE;

COMMIT;
