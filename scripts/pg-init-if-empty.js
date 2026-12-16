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
// Le mot de passe des comptes de démo (password123) est public dans le dépôt :
// en ligne, on exige DEMO_PASSWORD (variable Netlify, gardée secrète) avant
// de créer quoi que ce soit. pg-import.js l'applique dans la même transaction.
if (!process.env.DEMO_PASSWORD) {
  console.error("DEMO_PASSWORD absente : on ne crée pas de comptes de démo avec un mot de passe public.");
  process.exit(1);
}
console.log("Base vide : création du schéma et des données de démo…");
execSync("npm run seed:fresh && node scripts/pg-import.js", { stdio: "inherit" });
