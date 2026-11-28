import jwt from "jsonwebtoken"
import dotenv from "dotenv"

dotenv.config()

// ─────────────────────────────────────────────
// verifyToken — put this on any route that needs a logged-in user.
// It reads the "Authorization: Bearer <token>" header, checks the token,
// and saves the user's details (id, name, email, role) on req.user.
//
// Status codes used:
//   401 = "you are not logged in" (no token, or token expired/invalid)
//         → the frontend logs the user out when it sees this
//   403 = "you are logged in but not allowed" (used by admin-only checks
//         in the route files, NOT here)
// ─────────────────────────────────────────────
const verifyToken = (req, res, next) => {
  const authHeader = req.headers["authorization"]
  const token = authHeader && authHeader.split(" ")[1]

  if (!token) {
    return res.status(401).json({ error: "Access denied. No token provided." })
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET)
    req.user = decoded
    next()
  } catch (error) {
    // Token is expired or fake → 401 so the frontend logs out
    res.status(401).json({ error: "Invalid or expired token." })
  }
}

export default verifyToken
