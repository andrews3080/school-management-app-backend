-- ─────────────────────────────────────────────
-- 004: Payment history + student status (Active / Withdrawn)
--
-- PAYMENTS
--   Before: term_fees.amount_paid was just a running total, so there was no
--   record of WHEN money came in, HOW, or WHO recorded it, and no receipts.
--   Now: every payment is its own row with a receipt number.
--   • Mistakes are REVERSED (marked, with a reason), never deleted.
--   • term_fees.amount_paid is kept up to date as the total of the
--     payments that are not reversed (so the rest of the app still works).
--   • Existing totals become one "Opening balance" payment each, so no
--     money disappears from the records.
--
-- STUDENT STATUS
--   Students who leave are marked "withdrawn" instead of deleted, so their
--   payments and scores are kept. A student with payments can no longer be
--   deleted at all (ON DELETE RESTRICT).
--
-- Runs once (npm run migrate records it).
-- ─────────────────────────────────────────────
BEGIN;

-- ── Student status ──
ALTER TABLE students ADD COLUMN IF NOT EXISTS status      VARCHAR(20) NOT NULL DEFAULT 'active';
ALTER TABLE students ADD COLUMN IF NOT EXISTS left_on     DATE;
ALTER TABLE students ADD COLUMN IF NOT EXISTS left_reason TEXT;
ALTER TABLE students DROP CONSTRAINT IF EXISTS students_status_check;
ALTER TABLE students ADD  CONSTRAINT students_status_check CHECK (status IN ('active', 'withdrawn'));

-- ── Payments ──
CREATE TABLE IF NOT EXISTS payments (
  id               SERIAL       PRIMARY KEY,
  student_id       INTEGER      NOT NULL REFERENCES students(id) ON DELETE RESTRICT,
  term_id          INTEGER      NOT NULL REFERENCES terms(id),
  amount           INTEGER      NOT NULL CHECK (amount > 0),        -- whole cedis
  method           VARCHAR(30)  NOT NULL DEFAULT 'Cash',            -- Cash, Mobile Money, Bank, Cheque
  reference        VARCHAR(100),                                    -- e.g. MoMo transaction ID
  note             TEXT,
  receipt_no       VARCHAR(30)  UNIQUE,                             -- e.g. RCT-000042
  recorded_by      INTEGER      REFERENCES users(id) ON DELETE SET NULL,
  recorded_by_name VARCHAR(100),                                    -- kept even if the user is deleted
  paid_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  reversed_at      TIMESTAMPTZ,                                     -- NULL = still counts
  reversed_by_name VARCHAR(100),
  reverse_reason   TEXT
);
CREATE INDEX IF NOT EXISTS payments_student_term_idx ON payments (student_id, term_id);

-- Carry over existing totals as opening-balance payments
INSERT INTO payments (student_id, term_id, amount, method, note, recorded_by_name)
SELECT tf.student_id, tf.term_id, tf.amount_paid,
       'Opening balance', 'Paid before payment history was kept', 'System'
FROM term_fees tf
WHERE tf.amount_paid > 0
  AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.student_id = tf.student_id AND p.term_id = tf.term_id);

UPDATE payments SET receipt_no = 'RCT-' || LPAD(id::text, 6, '0') WHERE receipt_no IS NULL;

COMMIT;
