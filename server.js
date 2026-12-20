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

const app  = express()
const PORT = 3000

// Vite uses 5173 by default, but moves to 5174+ if that port is busy
app.use(cors({ origin: ["http://localhost:5173", "http://localhost:5174"] }))
app.use(express.json())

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
  console.log(`Server running on http://localhost:${PORT}`)
})