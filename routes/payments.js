import express from "express"
import pool from "../db.js"
import { requireAdmin } from "../helpers/access.js"

const router = express.Router()

// ─────────────────────────────────────────────
// Payments (admins only) — every fee payment is its own record with a
// receipt number. Mistakes are reversed, never deleted.
//
//   GET  /api/payments?termId=2&studentId=5   → list (both filters optional)
//   POST /api/payments                        → record a payment
//   POST /api/payments/:id/reverse            → reverse a payment (with a reason)
//
// term_fees.amount_paid is kept equal to the total of non-reversed payments.
// ─────────────────────────────────────────────

router.use((req, res, next) => {
  if (!requireAdmin(req, res)) return
  next()
})

const METHODS = ["Cash", "Mobile Money", "Bank", "Cheque"]

// Everything a receipt needs, for one payment (or a filtered list)
const RECEIPT_SELECT = `
  SELECT p.*,
         s.fname, s.lname, s.cls, s.status AS student_status,
         t.name AS term_name, ay.year,
         tf.amount_due, tf.amount_paid AS total_paid
  FROM payments p
  JOIN students s        ON s.id  = p.student_id
  JOIN terms t           ON t.id  = p.term_id
  JOIN academic_years ay ON ay.id = t.academic_year_id
  LEFT JOIN term_fees tf ON tf.student_id = p.student_id AND tf.term_id = p.term_id`

// ── List ──
router.get("/", async (req, res) => {
  try {
    const { termId, studentId } = req.query
    const where = [], params = []
    if (termId)    { params.push(termId);    where.push(`p.term_id = $${params.length}`) }
    if (studentId) { params.push(studentId); where.push(`p.student_id = $${params.length}`) }

    const result = await pool.query(
      `${RECEIPT_SELECT}
       ${where.length ? "WHERE " + where.join(" AND ") : ""}
       ORDER BY p.paid_at DESC, p.id DESC
       LIMIT 500`,
      params
    )
    res.json(result.rows)
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
})

// ── Record a payment ──
// Body: { studentId, termId, amount, method, reference, note }
router.post("/", async (req, res) => {
  const { studentId, termId, method = "Cash", reference = "", note = "" } = req.body
  const amount = Number(req.body.amount)

  // Check the input (the page checks too, but the server must not trust it)
  if (!Number.isInteger(amount) || amount <= 0) {
    return res.status(400).json({ error: "Amount must be a whole number of cedis, more than 0" })
  }
  if (!METHODS.includes(method)) {
    return res.status(400).json({ error: `Payment method must be one of: ${METHODS.join(", ")}` })
  }
  if (!studentId || !termId) {
    return res.status(400).json({ error: "Student and term are required" })
  }

  const client = await pool.connect()
  try {
    await client.query("BEGIN")

    // Lock this student's fee record so two payments at the same moment
    // can't both pass the balance check
    const feeResult = await client.query(
      "SELECT * FROM term_fees WHERE student_id = $1 AND term_id = $2 FOR UPDATE",
      [studentId, termId]
    )
    if (feeResult.rows.length === 0) {
      await client.query("ROLLBACK")
      return res.status(404).json({ error: "No fee record for this student this term. Set up fees first." })
    }
    const fee     = feeResult.rows[0]
    const balance = fee.amount_due - fee.amount_paid
    if (amount > balance) {
      await client.query("ROLLBACK")
      return res.status(400).json({
        error: balance > 0
          ? `Amount is more than the balance of GH₵${balance.toLocaleString()}`
          : "This student has already paid in full",
      })
    }

    const inserted = await client.query(
      `INSERT INTO payments (student_id, term_id, amount, method, reference, note, recorded_by, recorded_by_name)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
      [studentId, termId, amount, method,
       String(reference).trim().slice(0, 100) || null,
       String(note).trim() || null,
       req.user.id, req.user.name]
    )
    const id = inserted.rows[0].id
    await client.query(
      "UPDATE payments SET receipt_no = 'RCT-' || LPAD(id::text, 6, '0') WHERE id = $1", [id]
    )
    await client.query(
      "UPDATE term_fees SET amount_paid = amount_paid + $1 WHERE id = $2", [amount, fee.id]
    )

    await client.query("COMMIT")

    const receipt = await pool.query(`${RECEIPT_SELECT} WHERE p.id = $1`, [id])
    res.status(201).json(receipt.rows[0])
  } catch (error) {
    await client.query("ROLLBACK")
    res.status(500).json({ error: error.message })
  } finally {
    client.release()
  }
})

// ── Reverse a payment ──
// Body: { reason: "Entered twice" }
router.post("/:id/reverse", async (req, res) => {
  const reason = String(req.body.reason || "").trim()
  if (reason.length < 3) {
    return res.status(400).json({ error: "Please give a reason for reversing this payment" })
  }

  const client = await pool.connect()
  try {
    await client.query("BEGIN")

    const payResult = await client.query(
      "SELECT * FROM payments WHERE id = $1 FOR UPDATE", [req.params.id]
    )
    if (payResult.rows.length === 0) {
      await client.query("ROLLBACK")
      return res.status(404).json({ error: "Payment not found" })
    }
    const payment = payResult.rows[0]
    if (payment.reversed_at) {
      await client.query("ROLLBACK")
      return res.status(400).json({ error: "This payment was already reversed" })
    }

    await client.query(
      `UPDATE payments
       SET reversed_at = NOW(), reversed_by_name = $1, reverse_reason = $2
       WHERE id = $3`,
      [req.user.name, reason, payment.id]
    )
    await client.query(
      `UPDATE term_fees SET amount_paid = GREATEST(0, amount_paid - $1)
       WHERE student_id = $2 AND term_id = $3`,
      [payment.amount, payment.student_id, payment.term_id]
    )

    await client.query("COMMIT")

    const receipt = await pool.query(`${RECEIPT_SELECT} WHERE p.id = $1`, [payment.id])
    res.json(receipt.rows[0])
  } catch (error) {
    await client.query("ROLLBACK")
    res.status(500).json({ error: error.message })
  } finally {
    client.release()
  }
})

export default router
