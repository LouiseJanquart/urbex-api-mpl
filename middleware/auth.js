import jwt from "jsonwebtoken";
import { JWT_SECRET, JWT_EXPIRES_IN } from "../config/index.js";

// Jeton de session (un an par défaut, voir JWT_EXPIRES_IN)
export const signToken = (user) =>
  jwt.sign({ sub: user.id, mail: user.mail_user }, JWT_SECRET, {
    expiresIn: JWT_EXPIRES_IN,
  });

// Simple JWT auth middleware shared across routers
export const requireAuth = (req, res, next) => {
  try {
    const auth = req.headers["authorization"] || "";
    const parts = auth.split(" ");
    if (parts.length !== 2 || parts[0] !== "Bearer") {
      return res
        .status(401)
        .json({ error: "missing or invalid Authorization header" });
    }
    const token = parts[1];
    const payload = jwt.verify(token, JWT_SECRET);
    req.auth = payload; // { sub, mail, iat, exp }
    next();
  } catch (e) {
    return res.status(401).json({ error: "invalid or expired token" });
  }
};

// Renvoie l'id du joueur si un jeton valide est fourni, sinon null (routes publiques)
export const optionalUserId = (req) => {
  try {
    const [scheme, token] = (req.headers["authorization"] || "").split(" ");
    if (scheme !== "Bearer" || !token) return null;
    return jwt.verify(token, JWT_SECRET).sub ?? null;
  } catch {
    return null;
  }
};

// Compare une réponse d'énigme sans tenir compte de la casse, des accents et des espaces
export const normalizeAnswer = (v) =>
  String(v ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");

export default requireAuth;
