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

// Fail fast in non-dev if secret not overridden
const WEAK_SECRETS = ["dev-secret", "change-me-in-production"];
if (NODE_ENV !== "development" && WEAK_SECRETS.includes(JWT_SECRET)) {
  throw new Error(
    "Insecure JWT_SECRET. Set a strong JWT_SECRET in the environment."
  );
}
