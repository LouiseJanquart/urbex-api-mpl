import dotenv from "dotenv";
dotenv.config(); // no-op if .env absent

// Minimal helper
const toNumber = (v, fallback) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

export const NODE_ENV = process.env.NODE_ENV || "development";
export const PORT = toNumber(process.env.PORT, 3000);
export const DB_PATH = process.env.DB_PATH || "db/bdd.db"; // SQLite du seed
// Base PostgreSQL de l'API (Neon en ligne, Postgres local en dev)
export const DATABASE_URL =
  process.env.DATABASE_URL || "postgres://urbex:urbex@localhost:5432/urbex";
export const JWT_SECRET = process.env.JWT_SECRET || "dev-secret";
export const BCRYPT_SALT_ROUNDS = toNumber(process.env.BCRYPT_SALT_ROUNDS, 10);

// Durée de la session : un an par défaut, pour ne pas redemander la connexion
export const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || "365d";

// Face ID / Touch ID (passkeys WebAuthn). Le RP ID est le domaine du front
// (sans protocole ni port), les origines sont les URL complètes du front.
export const WEBAUTHN_RP_NAME = process.env.WEBAUTHN_RP_NAME || "Urbex";
export const WEBAUTHN_RP_ID = process.env.WEBAUTHN_RP_ID || "localhost";
export const WEBAUTHN_ORIGINS = (
  process.env.WEBAUTHN_ORIGINS || "http://localhost:5173"
)
  .split(",")
  .map((o) => o.trim().replace(/\/$/, ""))
  .filter(Boolean);

// Fail fast in non-dev if secret not overridden
const WEAK_SECRETS = ["dev-secret", "change-me-in-production"];
if (NODE_ENV !== "development" && WEAK_SECRETS.includes(JWT_SECRET)) {
  throw new Error(
    "Insecure JWT_SECRET. Set a strong JWT_SECRET in the environment."
  );
}
