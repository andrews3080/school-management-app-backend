import express from "express"
import cors from "cors"
import dotenv from "dotenv"
import studentsRouter from "./routes/students.js"
import authRouter from "./routes/auth.js"
import termsRouter from "./routes/terms.js"
import verifyToken from "./middleware/auth.js"
import usersRouter from "./routes/users.js"
import profileRouter from "./routes/profile.js"
import classesRouter from "./routes/classes.js"
import paymentsRouter from "./routes/payments.js"
import attendanceRouter from "./routes/attendance.js"

dotenv.config()

// ─────────────────────────────────────────────
// Settings (from .env on your laptop, or the host's "Environment" page online)
//   PORT          – hosts like Render choose the port themselves
//   JWT_SECRET    – long random text used to sign logins (REQUIRED)
//   CORS_ORIGINS  – the website address(es) allowed to use this API, comma
//                   separated, e.g. https://assk-tec.vercel.app
// ─────────────────────────────────────────────
if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 16) {
  console.error("JWT_SECRET is missing or too short (use at least 16 random characters). Stopping.")
  process.exit(1)
}

const PORT = process.env.PORT || 3000

// Laptop addresses are always allowed (Vite uses 5173, or 5174+ if busy)
const allowedOrigins = [
  "http://localhost:5173",
  "http://localhost:5174",
  // Browsers send the address WITHOUT a slash at the end, so remove any
  // trailing "/" typed in the setting (https://x.vercel.app/ → https://x.vercel.app)
  ...(process.env.CORS_ORIGINS || "").split(",").map(s => s.trim().replace(/\/+$/, "")).filter(Boolean),
]

const app = express()

// Online hosts sit behind a proxy: this makes req.ip the visitor's real
// address, which the login limiter (helpers/loginLimiter.js) relies on.
app.set("trust proxy", 1)

// Basic security headers on every response
app.use((req, res, next) => {
  res.set({
    "X-Content-Type-Options": "nosniff",       // don't guess file types
    "X-Frame-Options":        "DENY",          // can't be put inside another site's frame
    "Referrer-Policy":        "no-referrer",
  })
  next()
})

app.use(cors({ origin: allowedOrigins }))
app.use(express.json({ limit: "100kb" }))   // no huge request bodies

// Public routes
app.get("/", (req, res) => {
  res.json({ message: "AsSK-Tec School Management API is running!" })
})
app.use("/api/auth", authRouter)

// Protected routes
app.use("/api/students", verifyToken, studentsRouter)
app.use("/api/terms",    verifyToken, termsRouter)
app.use("/api/users", verifyToken, usersRouter)
app.use("/api/profile", verifyToken, profileRouter)
app.use("/api/classes", verifyToken, classesRouter)
app.use("/api/payments", verifyToken, paymentsRouter)   // fee payments + receipts (admin only)
app.use("/api/attendance", verifyToken, attendanceRouter) // daily register (admins + their teachers)

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`)
  console.log(`Allowed websites: ${allowedOrigins.join(", ")}`)
})
