-- ─────────────────────────────────────────────
-- 000: The starting tables (users, students, terms, fees, scores, ...)
--
-- These were first made by hand in pgAdmin. This file lets a BRAND-NEW
-- database (e.g. Neon, online) be built from nothing with:  npm run migrate
-- Migrations 001, 002, ... then add the newer tables and columns.
--
-- Everything uses IF NOT EXISTS / ON CONFLICT, so on a database that already
-- has these tables (your laptop) this file changes nothing.
-- ─────────────────────────────────────────────
BEGIN;

CREATE TABLE IF NOT EXISTS users (
  id            SERIAL       PRIMARY KEY,
  name          VARCHAR(100) NOT NULL,
  email         VARCHAR(100) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  role          VARCHAR(20)  NOT NULL DEFAULT 'teacher'
);

CREATE TABLE IF NOT EXISTS academic_years (
  id         SERIAL      PRIMARY KEY,
  year       VARCHAR(20) NOT NULL UNIQUE,          -- e.g. "2025/2026"
  is_current BOOLEAN     NOT NULL DEFAULT false
);

CREATE TABLE IF NOT EXISTS terms (
  id               SERIAL      PRIMARY KEY,
  academic_year_id INTEGER     NOT NULL REFERENCES academic_years(id),
  term_number      INTEGER     NOT NULL CHECK (term_number IN (1, 2, 3)),
  name             VARCHAR(20) NOT NULL,           -- e.g. "Term 1"
  start_date       DATE,
  end_date         DATE,
  is_current       BOOLEAN     NOT NULL DEFAULT false
);

CREATE TABLE IF NOT EXISTS subjects (
  id   SERIAL       PRIMARY KEY,
  name VARCHAR(100) NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS students (
  id        SERIAL      PRIMARY KEY,
  fname     VARCHAR(50) NOT NULL,
  lname     VARCHAR(50) NOT NULL,
  cls       VARCHAR(50) NOT NULL,                  -- class name (linked to classes in 002)
  gender    VARCHAR(10) NOT NULL,
  contact   VARCHAR(20) NOT NULL,
  fees_due  INTEGER     NOT NULL DEFAULT 600,      -- old columns, no longer used
  fees_paid INTEGER     NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS term_fees (
  id          SERIAL  PRIMARY KEY,
  student_id  INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  term_id     INTEGER NOT NULL REFERENCES terms(id),
  amount_due  INTEGER NOT NULL DEFAULT 600,
  amount_paid INTEGER NOT NULL DEFAULT 0,
  UNIQUE (student_id, term_id)
);

CREATE TABLE IF NOT EXISTS assessments (
  id         SERIAL       PRIMARY KEY,
  student_id INTEGER      NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  term_id    INTEGER      NOT NULL REFERENCES terms(id),
  subject_id INTEGER      NOT NULL REFERENCES subjects(id),
  score      NUMERIC(5,2) NOT NULL CHECK (score >= 0 AND score <= 100),
  grade      VARCHAR(5),
  remarks    TEXT,
  UNIQUE (student_id, term_id, subject_id)
);

-- Standard Ghanaian basic-school subjects for a new school
-- (only if there are no subjects yet; admins can change them on the Subjects page)
INSERT INTO subjects (name)
SELECT s FROM unnest(ARRAY[
  'English Language', 'Mathematics', 'Science', 'Social Studies',
  'Religious & Moral Education', 'ICT', 'French', 'Ghanaian Language', 'Creative Arts'
]) AS s
WHERE NOT EXISTS (SELECT 1 FROM subjects);

COMMIT;
