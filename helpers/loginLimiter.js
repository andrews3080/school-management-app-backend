// ─────────────────────────────────────────────
// Login limiter — slows down password guessing.
//
//   • 5 wrong passwords for the same email from the same computer
//     → that email is locked on that computer for 15 minutes
//   • 30 wrong passwords from one computer (any emails)
//     → that computer is locked for 15 minutes
//   • A successful login clears the count for that email.
//
// Kept in memory: restarting the server clears it (fine for one school server).
// ─────────────────────────────────────────────

const WINDOW_MS     = 15 * 60 * 1000   // count failures over 15 minutes
const LOCK_MS       = 15 * 60 * 1000   // lock for 15 minutes
const MAX_PER_EMAIL = 5
const MAX_PER_IP    = 30

const failures = new Map()   // key → { count, firstAt, lockedUntil }

const keysFor = (req, email) => ({
  emailKey: `email:${req.ip}:${String(email || "").trim().toLowerCase()}`,
  ipKey:    `ip:${req.ip}`,
})

// How many minutes until this key unlocks (0 = not locked)
const minutesLocked = (key) => {
  const f = failures.get(key)
  if (!f?.lockedUntil) return 0
  const ms = f.lockedUntil - Date.now()
  if (ms <= 0) { failures.delete(key); return 0 }
  return Math.ceil(ms / 60000)
}

// Call BEFORE checking the password. Returns an error message if locked.
export const checkLocked = (req, email) => {
  const { emailKey, ipKey } = keysFor(req, email)
  const mins = Math.max(minutesLocked(emailKey), minutesLocked(ipKey))
  return mins > 0
    ? `Too many failed attempts. Please try again in ${mins} minute${mins === 1 ? "" : "s"}.`
    : null
}

const addFailure = (key, max) => {
  const now = Date.now()
  let f = failures.get(key)
  if (!f || now - f.firstAt > WINDOW_MS) f = { count: 0, firstAt: now, lockedUntil: 0 }
  f.count++
  if (f.count >= max) f.lockedUntil = now + LOCK_MS
  failures.set(key, f)
  return max - f.count   // tries left
}

// Call after a WRONG email/password. Returns how many tries are left for this email.
export const recordFailure = (req, email) => {
  const { emailKey, ipKey } = keysFor(req, email)
  addFailure(ipKey, MAX_PER_IP)
  return addFailure(emailKey, MAX_PER_EMAIL)
}

// Call after a SUCCESSFUL login
export const clearFailures = (req, email) => {
  failures.delete(keysFor(req, email).emailKey)
}

// Tidy up old entries every 10 minutes so memory doesn't grow forever
setInterval(() => {
  const now = Date.now()
  for (const [key, f] of failures) {
    if (now - f.firstAt > WINDOW_MS && (!f.lockedUntil || f.lockedUntil < now)) failures.delete(key)
  }
}, 10 * 60 * 1000).unref()
