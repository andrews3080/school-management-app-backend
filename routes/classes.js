import express from "express"
import pool from "../db.js"
import { requireAdmin } from "../helpers/access.js"

const router = express.Router()

// ─────────────────────────────────────────────
// Classes (KG 1, Class 1, JHS 1, ...)
//   GET           → any logged-in user (needed for dropdowns)
//   everything else → admins only
// See migrations/002_classes.sql for how classes link to students.
// ─────────────────────────────────────────────

// GET all classes in display order, with how many students and teachers each has
router.get("/", async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT c.*,
              (SELECT COUNT(*) FROM students s WHERE s.cls = c.name AND s.status = 'active')::int AS student_count,
              (SELECT COUNT(DISTINCT ta.user_id) FROM teacher_assignments ta WHERE ta.cls = c.name)::int AS teacher_count
       FROM classes c
       ORDER BY c.sort_order, c.name`
    )
    res.json(result.rows)
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
})

// Check a class name from the request: trimmed, single spaces, 1–50 characters.
// Returns the clean name, or null (after sending a 400) if it's not valid.
const cleanClassName = (req, res) => {
  const name = String(req.body.name || "").trim().replace(/\s+/g, " ")
  if (name.length < 1 || name.length > 50) {
    res.status(400).json({ error: "Class name must be 1–50 characters" })
    return null
  }
  return name
}

// Is there already a class with this name? Ignores upper/lower case,
// so "jhs 1" and "JHS 1" count as the same. exceptId = the one being renamed.
const classNameTaken = async (name, exceptId = 0) => {
  const r = await pool.query(
    "SELECT 1 FROM classes WHERE LOWER(name) = LOWER($1) AND id <> $2",
    [name, exceptId]
  )
  return r.rows.length > 0
}

// ─────────────────────────────────────────────
// Where does a class belong in the list?
// Each school level gets a rank (lower = earlier), then the class number:
//   Crèche 1 → Nursery 2 → KG 1 → Class 1 → JHS 3 → SHS 1
// "Class", "Primary", "Basic", "P1", "B1" and "Grade" all count as primary.
// Returns [levelRank, number] or null if the name isn't recognised
// (e.g. "Special Needs"), in which case the class goes to the bottom.
// ─────────────────────────────────────────────
const LEVELS = [
  { rank: 0, pattern: /^(cr[eè]che|day\s*care|pre-?school)/i },
  { rank: 1, pattern: /^(nursery|nur\b|n\s*\d)/i },
  { rank: 2, pattern: /^(kg|kindergarten|k\s*\d)/i },
  { rank: 3, pattern: /^(class|primary|basic|grade|p\s*\d|b\s*\d)/i },
  { rank: 4, pattern: /^(jhs|jss|junior)/i },
  { rank: 5, pattern: /^(shs|sss|senior)/i },
]

const classRank = (name) => {
  const level = LEVELS.find(l => l.pattern.test(name.trim()))
  if (!level) return null
  const number = Number((name.match(/\d+/) || [0])[0])
  return [level.rank, number]
}

// Is rank a before rank b? (by level, then number)
const rankBefore = (a, b) => a[0] !== b[0] ? a[0] < b[0] : a[1] < b[1]

// POST add a class (admin only)
// It's placed automatically by school level: "KG 1" goes before "Class 1",
// "JHS 1" after "Class 6". Unrecognised names go to the end.
// The admin can still adjust the order with the arrows afterwards.
// Body: { name: "KG 1" }
router.post("/", async (req, res) => {
  if (!requireAdmin(req, res)) return

  const name = cleanClassName(req, res)
  if (!name) return

  const client = await pool.connect()
  try {
    await client.query("BEGIN")

    if (await classNameTaken(name)) {
      await client.query("ROLLBACK")
      return res.status(400).json({ error: `"${name}" already exists` })
    }

    const inserted = await client.query(
      "INSERT INTO classes (name, sort_order) VALUES ($1, 0) RETURNING *", [name]
    )
    const newClass = inserted.rows[0]

    // Current order, without the new class
    const existing = (await client.query(
      "SELECT id, name FROM classes WHERE id <> $1 ORDER BY sort_order, name", [newClass.id]
    )).rows

    // Put it just before the first recognised class that should come after it.
    // If none does (e.g. "SHS 1" is the highest), put it right after the last
    // recognised class, so unrecognised names ("Special Needs") stay at the bottom.
    const rank = classRank(name)
    let index = existing.length   // default: at the end
    if (rank) {
      const ranks = existing.map(c => classRank(c.name))
      const firstAfter = ranks.findIndex(r => r && rankBefore(rank, r))
      const lastKnown  = ranks.findLastIndex(r => r)
      if (firstAfter !== -1) index = firstAfter
      else if (lastKnown !== -1) index = lastKnown + 1
    }
    const placedBefore = existing[index]?.name || null

    // Renumber everything: sort_order 10, 20, 30, ...
    const ids = existing.map(c => c.id)
    ids.splice(index, 0, newClass.id)
    await client.query(
      `UPDATE classes c SET sort_order = o.pos * 10
       FROM unnest($1::int[]) WITH ORDINALITY AS o(id, pos)
       WHERE c.id = o.id`,
      [ids]
    )

    await client.query("COMMIT")
    res.status(201).json({
      ...newClass,
      sort_order: (index + 1) * 10,
      student_count: 0,
      teacher_count: 0,
      placed_before: placedBefore,   // e.g. "Class 1", or null if added at the end
    })
  } catch (error) {
    await client.query("ROLLBACK")
    if (error.code === "23505") {   // same name added at the same moment
      return res.status(400).json({ error: `"${name}" already exists` })
    }
    res.status(500).json({ error: error.message })
  } finally {
    client.release()
  }
})

// PUT set the display order (admin only)
// Body: { ids: [3, 1, 2, ...] }  ← every class id, in the new order
// (Must come BEFORE "/:id" so "order" isn't read as an id.)
router.put("/order", async (req, res) => {
  if (!requireAdmin(req, res)) return

  const { ids } = req.body
  if (!Array.isArray(ids) || ids.length === 0 || !ids.every(Number.isInteger) ||
      new Set(ids).size !== ids.length) {
    return res.status(400).json({ error: "ids must be a list of class ids" })
  }

  const client = await pool.connect()
  try {
    await client.query("BEGIN")
    const count = await client.query("SELECT COUNT(*)::int AS n FROM classes WHERE id = ANY($1)", [ids])
    const total = await client.query("SELECT COUNT(*)::int AS n FROM classes")
    if (count.rows[0].n !== ids.length || total.rows[0].n !== ids.length) {
      await client.query("ROLLBACK")
      return res.status(400).json({ error: "The class list changed. Refresh and try again." })
    }
    // Position in the list → sort_order 10, 20, 30, ...
    await client.query(
      `UPDATE classes c SET sort_order = o.pos * 10
       FROM unnest($1::int[]) WITH ORDINALITY AS o(id, pos)
       WHERE c.id = o.id`,
      [ids]
    )
    await client.query("COMMIT")
    res.json({ message: "Order saved" })
  } catch (error) {
    await client.query("ROLLBACK")
    res.status(500).json({ error: error.message })
  } finally {
    client.release()
  }
})

// PUT put EVERY class back in school order (admin only)
//   Crèche → Nursery → KG → Class → JHS → SHS, then by number.
//   Classes with other names ("Special Needs") go last, in their current order.
// (Must also come BEFORE "/:id".)
router.put("/order/auto", async (req, res) => {
  if (!requireAdmin(req, res)) return
  try {
    const all = (await pool.query("SELECT id, name FROM classes ORDER BY sort_order, name")).rows

    // [level, number] for recognised names; unrecognised → level 99 (last).
    // Array.sort keeps equal items in their current order, so unrecognised
    // classes stay in the order the admin had them.
    const key = (c) => classRank(c.name) || [99, 0]
    const sorted = [...all].sort((a, b) => {
      const ka = key(a), kb = key(b)
      return ka[0] - kb[0] || (ka[0] === 99 ? 0 : ka[1] - kb[1])
    })

    await pool.query(
      `UPDATE classes c SET sort_order = o.pos * 10
       FROM unnest($1::int[]) WITH ORDINALITY AS o(id, pos)
       WHERE c.id = o.id`,
      [sorted.map(c => c.id)]
    )
    res.json({ message: "Classes sorted by school level", order: sorted.map(c => c.name) })
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
})

// PUT rename a class (admin only)
// Students and teacher assignments follow automatically (ON UPDATE CASCADE).
router.put("/:id", async (req, res) => {
  if (!requireAdmin(req, res)) return
  try {
    const { id } = req.params
    const name = cleanClassName(req, res)
    if (!name) return
    if (await classNameTaken(name, id)) {
      return res.status(400).json({ error: `"${name}" already exists` })
    }
    const result = await pool.query(
      "UPDATE classes SET name = $1 WHERE id = $2 RETURNING *", [name, id]
    )
    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Class not found" })
    }
    res.json(result.rows[0])
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
})

// DELETE a class (admin only)
// Refused while students are in it — move them to another class first.
// Teacher assignments for it are removed automatically (ON DELETE CASCADE).
router.delete("/:id", async (req, res) => {
  if (!requireAdmin(req, res)) return
  try {
    const { id } = req.params
    const students = await pool.query(
      `SELECT COUNT(*)::int AS n FROM students s
       JOIN classes c ON c.name = s.cls WHERE c.id = $1`,
      [id]
    )
    if (students.rows[0].n > 0) {
      return res.status(400).json({
        error: `This class has ${students.rows[0].n} student(s) (withdrawn students count too, since their records are kept), so it can't be deleted. Move them to another class first.`,
      })
    }
    const result = await pool.query("DELETE FROM classes WHERE id = $1 RETURNING id", [id])
    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Class not found" })
    }
    res.json({ message: "Class deleted" })
  } catch (error) {
    // 23503 = a student was added at the same moment; the database protects it
    if (error.code === "23503") {
      return res.status(400).json({ error: "This class has students, so it can't be deleted." })
    }
    res.status(500).json({ error: error.message })
  }
})

export default router
