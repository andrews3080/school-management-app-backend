-- ─────────────────────────────────────────────
-- 007: Class names can be up to 50 characters everywhere.
-- classes.name allows 50, but students.cls only allowed 20, so a long class
-- name (e.g. "Nursery 1 (Morning Session)") couldn't be given to a student.
-- Making a column longer never changes or loses data.
-- ─────────────────────────────────────────────
BEGIN;
ALTER TABLE students ALTER COLUMN cls TYPE VARCHAR(50);
COMMIT;
