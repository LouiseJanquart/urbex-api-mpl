// Lancé à chaque build Netlify : remplit la base PostgreSQL avec les données
// de démo SEULEMENT si elle est vide (aucune table users). Une base déjà
// remplie n'est jamais touchée.
import { execSync } from "node:child_process";
import pg from "pg";
import { DATABASE_URL } from "../config/index.js";

if (!process.env.DATABASE_URL) {
  console.log("DATABASE_URL absente : rien à initialiser.");
  process.exit(0);
}
const client = new pg.Client({ connectionString: DATABASE_URL });
await client.connect();
const { rows } = await client.query("SELECT to_regclass('public.users') AS t");
await client.end();
if (rows[0].t) {
  console.log("Base déjà initialisée : on n'y touche pas.");
  process.exit(0);
}
console.log("Base vide : création du schéma et des données de démo…");
execSync("npm run seed:fresh && node scripts/pg-import.js", { stdio: "inherit" });

// Le mot de passe des comptes de démo (password123) est public dans le dépôt :
// en ligne, on le remplace par DEMO_PASSWORD (variable Netlify, gardée secrète).
if (process.env.DEMO_PASSWORD) {
  const bcrypt = (await import("bcryptjs")).default;
  const hash = bcrypt.hashSync(process.env.DEMO_PASSWORD, 10);
  const c = new pg.Client({ connectionString: DATABASE_URL });
  await c.connect();
  const r = await c.query("UPDATE users SET password_user = $1", [hash]);
  await c.end();
  console.log(`Mot de passe des ${r.rowCount} comptes de démo remplacé par DEMO_PASSWORD.`);
} else {
  console.warn("ATTENTION : DEMO_PASSWORD absente, les comptes de démo gardent password123.");
}
