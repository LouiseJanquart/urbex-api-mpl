// Recrée la base PostgreSQL à partir de la base SQLite de démo.
//
// Le seed (scripts/seed.js) remplit toujours un fichier SQLite (db/bdd.db).
// Ce script le recopie dans Postgres (local ou Neon) :
//   npm run seed:fresh     -> crée db/bdd.db avec les données de démo
//   npm run db:pg-import   -> efface la base Postgres de DATABASE_URL et y copie tout
//
// Attention : toutes les données de la base Postgres visée sont remplacées.
import fs from "node:fs";
import Database from "better-sqlite3";
import pg from "pg";
import { DATABASE_URL } from "../config/index.js";

const SQLITE_PATH = process.env.DB_PATH || "db/bdd.db";
if (!fs.existsSync(SQLITE_PATH)) {
  console.error(`Fichier SQLite introuvable : ${SQLITE_PATH}. Lance d'abord npm run seed:fresh.`);
  process.exit(1);
}

// Ordre qui respecte les clés étrangères
const TABLES = [
  "users",
  "scenarios",
  "communes",
  "commune_shapes",
  "missions",
  "mission_dependencies",
  "mission_progress",
  "players",
  "blocks",
  "scenario_communes",
  "scenario_progress",
  "friends",
  "startTutorial",
];

const lite = new Database(SQLITE_PATH, { readonly: true });
const client = new pg.Client({ connectionString: DATABASE_URL });
await client.connect();

const host = new URL(DATABASE_URL).host;
console.log(`Import vers ${host}`);

await client.query(fs.readFileSync("db/schema.pg.sql", "utf8"));

const existing = new Set(
  lite.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name)
);

await client.query("BEGIN");
for (const table of TABLES) {
  if (!existing.has(table)) continue;
  const rows = lite.prepare(`SELECT * FROM ${table}`).all();
  if (!rows.length) {
    console.log(`${table} : 0`);
    continue;
  }
  const cols = Object.keys(rows[0]);
  // Paquets de lignes pour rester sous la limite de paramètres de Postgres
  const size = Math.max(1, Math.floor(30000 / cols.length));
  for (let i = 0; i < rows.length; i += size) {
    const chunk = rows.slice(i, i + size);
    const params = [];
    const values = chunk.map((r) => {
      const ph = cols.map((c) => {
        params.push(r[c]);
        return `$${params.length}`;
      });
      return `(${ph.join(",")})`;
    });
    await client.query(
      `INSERT INTO ${table} (${cols.join(",")}) VALUES ${values.join(",")}`,
      params
    );
  }
  console.log(`${table} : ${rows.length}`);
}

// Amitiés de démo (db/friends.sql) si le seed n'en a pas créé
const { rows: fr } = await client.query("SELECT COUNT(*)::int AS n FROM friends");
if (fr[0].n === 0 && fs.existsSync("db/friends.sql")) {
  const insert = fs.readFileSync("db/friends.sql", "utf8").match(/INSERT INTO friends[\s\S]*?;/i);
  if (insert) {
    await client.query(insert[0]);
    console.log("friends : données de démo ajoutées");
  }
}

// Les compteurs SERIAL doivent repartir après le plus grand id importé
const serials = {
  users: "_id_user",
  scenarios: "_id_scenario",
  communes: "_id_commune",
  missions: "_id_mission",
  players: "_id_player",
  blocks: "_id_block",
  friends: "_id_friends",
  starttutorial: "id",
};
for (const [t, c] of Object.entries(serials)) {
  await client.query(
    `SELECT setval(pg_get_serial_sequence('${t}', '${c}'), COALESCE((SELECT MAX(${c}) FROM ${t}), 0) + 1, false)`
  );
}
// En ligne : mot de passe secret pour tous les comptes de démo, dans la même
// transaction, pour qu'aucun compte n'existe jamais avec password123.
if (process.env.DEMO_PASSWORD) {
  const bcrypt = (await import("bcryptjs")).default;
  const hash = bcrypt.hashSync(process.env.DEMO_PASSWORD, 10);
  const r = await client.query("UPDATE users SET password_user = $1", [hash]);
  console.log(`Mot de passe des ${r.rowCount} comptes de démo remplacé par DEMO_PASSWORD.`);
}
await client.query("COMMIT");
await client.end();
lite.close();
console.log("Import terminé.");
