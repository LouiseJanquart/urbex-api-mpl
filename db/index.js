// Accès à PostgreSQL (Neon en ligne, Postgres local en dev).
// On garde la forme de better-sqlite3 (db.prepare(sql).get/all/run) pour ne pas
// réécrire toutes les routes, mais chaque appel est maintenant asynchrone :
// il faut écrire `await db.prepare(...).get(...)`.
import pg from "pg";
import { DATABASE_URL } from "../config/index.js";

// COUNT(*) renvoie un bigint : Postgres le donne en texte par défaut,
// on le remet en nombre comme SQLite.
pg.types.setTypeParser(20, (v) => Number(v));
pg.types.setTypeParser(1700, (v) => Number(v));

const pool = new pg.Pool({
  connectionString: DATABASE_URL,
  max: Number(process.env.DB_POOL_MAX || 5),
});

// "?" (SQLite) -> "$1, $2…" (Postgres), sans toucher aux "?" dans les chaînes
const toPg = (sql) => {
  let i = 0;
  let out = "";
  let inStr = false;
  for (const ch of sql) {
    if (ch === "'") inStr = !inStr;
    out += ch === "?" && !inStr ? "$" + ++i : ch;
  }
  out = out.trim().replace(/;$/, "");
  // INSERT OR IGNORE (SQLite) -> INSERT … ON CONFLICT DO NOTHING (Postgres)
  if (/^INSERT\s+OR\s+IGNORE\s+INTO/i.test(out)) {
    out = out.replace(/^INSERT\s+OR\s+IGNORE\s+INTO/i, "INSERT INTO") + " ON CONFLICT DO NOTHING";
  }
  return out;
};

const makeDb = (runner) => ({
  prepare(sql) {
    const text = toPg(sql);
    const isInsert = /^INSERT\s/i.test(text) && !/RETURNING/i.test(text);
    return {
      async get(...params) {
        const { rows } = await runner.query(text, params);
        return rows[0];
      },
      async all(...params) {
        const { rows } = await runner.query(text, params);
        return rows;
      },
      // Renvoie { changes, lastInsertRowid } comme better-sqlite3.
      // L'id créé est la première colonne de la table (sa clé primaire).
      async run(...params) {
        const q = isInsert ? text + " RETURNING *" : text;
        const { rows, rowCount } = await runner.query(q, params);
        const first = rows?.[0];
        return {
          changes: rowCount ?? 0,
          lastInsertRowid: first ? Object.values(first)[0] : undefined,
        };
      },
    };
  },
  query: (text, params) => runner.query(text, params),
});

const db = makeDb(pool);

// Transaction : await db.transaction(async (tx) => { await tx.prepare(...).run(...) })
db.transaction = async (fn) => {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(makeDb(client));
    await client.query("COMMIT");
    return result;
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
};

db.pool = pool;
export default db;
