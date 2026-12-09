import { Router } from "express";
import db from "../db/index.js";
import requireAuth, { optionalUserId } from "../middleware/auth.js";
import { canEditScenario } from "../middleware/rbac.js";

const router = Router();

// Helper to build map pin dataset
const fetchScenarioCommunePins = async (query) => {
  const { published } = query || {};
  const clauses = [];
  const params = [];
  if (published === "1" || published === "true") {
    clauses.push("s.is_published = 1");
  }
  const where = clauses.length ? "WHERE " + clauses.join(" AND ") : "";
  const sql = `SELECT 
      s._id_scenario AS scenario_id,
      s.title_scenario AS title,
      s.is_published AS is_published,
      u.username_user AS author,
      c._id_commune AS commune_id,
      c.name_fr AS commune_name_fr,
      c.name_nl AS commune_name_nl,
      c.name_de AS commune_name_de,
      c.geo_point_lat AS lat,
      c.geo_point_lon AS lon
    FROM scenario_communes sc
    JOIN scenarios s ON s._id_scenario = sc._id_scenario
    LEFT JOIN users u ON u._id_user = s.created_by
    JOIN communes c ON c._id_commune = sc._id_commune
    ${where}
    ORDER BY s.title_scenario ASC, c.name_fr ASC`;
  return await db.prepare(sql).all(...params);
};

// Primary route (nested naming convention)
router.get("/scenarios/communes", async (req, res) => {
  try {
    const rows = await fetchScenarioCommunePins(req.query);
    res.json(rows);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// CREATE scenario
router.post("/scenarios", requireAuth, async (req, res) => {
  const body = req.body || {};
  const title_scenario = body.title_scenario;
  if (!title_scenario)
    return res.status(400).json({ error: "title_scenario is required" });
  const is_published = body.is_published ? 1 : 0;
  try {
    const info = await db
      .prepare(
        `INSERT INTO scenarios (title_scenario,is_published,created_by) VALUES (?,?,?)`
      )
      .run(
        title_scenario,
        is_published,
        req.auth?._id_user ?? req.auth?.sub ?? null
      );
    const created = await db
      .prepare(
        `SELECT _id_scenario AS id, title_scenario, is_published, created_at, updated_at, created_by FROM scenarios WHERE _id_scenario = ?`
      )
      .get(Number(info.lastInsertRowid));
    return res.status(201).json(created);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Mettre à jour les communes liées à un scénario
router.post("/scenarios/:id/communes", requireAuth, async (req, res) => {
  console.log("Payload reçu pour communes:", req.body);
  const scenarioId = Number.parseInt(req.params.id, 10);
  if (!Number.isFinite(scenarioId) || scenarioId <= 0)
    return res.status(400).json({ error: "invalid scenario id" });
  const communeIds = Array.isArray(req.body?.commune_ids)
    ? req.body.commune_ids.map(Number).filter((id) => Number.isFinite(id))
    : [];
  try {
    // RBAC: admin ou auteur
    const owner = await db
      .prepare("SELECT created_by FROM scenarios WHERE _id_scenario = ?")
      .get(scenarioId);
    if (!owner) return res.status(404).json({ error: "scenario not found" });
    const me = await db
      .prepare("SELECT role_user FROM users WHERE _id_user = ?")
      .get(req.auth?.sub);
    const isAdmin = me?.role_user === "admin";
    const isAuthor = owner?.created_by === req.auth?.sub;
    if (!isAdmin && !isAuthor)
      return res.status(403).json({ error: "forbidden" });
    // Récupérer les communes déjà liées
    const current = (await db
      .prepare(
        "SELECT _id_commune FROM scenario_communes WHERE _id_scenario = ?"
      )
      .all(scenarioId))
      .map((r) => r._id_commune);
    // Supprimer celles qui ne sont plus dans la liste
    const toDelete = current.filter((id) => !communeIds.includes(id));
    if (toDelete.length) {
      const delStmt = await db.prepare(
        "DELETE FROM scenario_communes WHERE _id_scenario = ? AND _id_commune = ?"
      );
      for (const id of toDelete) await delStmt.run(scenarioId, id);
    }
    // Ajouter celles qui sont nouvelles
    const toAdd = communeIds.filter((id) => !current.includes(id));
    if (toAdd.length) {
      const addStmt = await db.prepare(
        "INSERT INTO scenario_communes (_id_scenario, _id_commune) VALUES (?, ?)"
      );
      for (const id of toAdd) await addStmt.run(scenarioId, id);
    }
    return res.json({ success: true, added: toAdd, deleted: toDelete });
  } catch (err) {
    console.error("Erreur POST /scenarios/:id/communes:", err);
    return res.status(500).json({ error: err.message });
  }
});

// READ scenarios created by current user (doit être avant /:id)
router.get("/scenarios/mine", requireAuth, async (req, res) => {
  try {
    const userId = Number(req.auth?.sub);
    if (!userId) return res.status(401).json({ error: "unauthorized" });
    const rows = await db
      .prepare(
        `SELECT _id_scenario AS id, title_scenario, is_published, created_at, updated_at
       FROM scenarios WHERE created_by = ?`
      )
      .all(userId);
    res.json(rows);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.get("/scenarios/:id", async (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  if (!Number.isFinite(id) || id <= 0) {
    return res.status(400).json({ error: "invalid id" });
  }
  try {
    const row = await db
      .prepare(
        `SELECT _id_scenario AS id, title_scenario, is_published, created_at, updated_at FROM scenarios WHERE _id_scenario = ?`
      )
      .get(id);
    if (!row) return res.status(404).json({ error: "scenario not found" });
    res.json(row);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// READ scenarios
// READ scenarios (all)
router.get("/scenarios", async (_req, res) => {
  try {
    const rows = await db
      .prepare(
        `SELECT _id_scenario AS id, title_scenario, is_published, created_at, updated_at FROM scenarios`
      )
      .all();
    res.json(rows);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// READ scenarios created by current user
router.get("/scenarios/mine", requireAuth, async (req, res) => {
  try {
    const userId = Number(req.auth?.sub);
    if (!userId) return res.status(401).json({ error: "unauthorized" });
    const rows = await db
      .prepare(
        `SELECT _id_scenario AS id, title_scenario, is_published, created_at, updated_at
       FROM scenarios WHERE created_by = ?`
      )
      .all(userId);
    res.json(rows);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});
// Helpers
function parseJSON(val, fallback) {
  if (val == null) return fallback;
  if (typeof val !== "string") return val;
  try {
    return JSON.parse(val);
  } catch {
    return fallback;
  }
}
// READ scenario full vue
router.get("/scenarios/:id/fullVue", requireAuth, async (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  if (!Number.isFinite(id) || id <= 0) {
    return res.status(400).json({ error: "invalid id" });
  }
  // Vue complète avec les réponses : réservée au back office (auteur ou admin)
  if (!await canEditScenario(req.auth.sub, id))
    return res.status(403).json({ error: "forbidden" });
  try {
    const row = await db
      .prepare(`SELECT * FROM v_scenarios_full_json WHERE _id_scenario = ?`)
      .get(id);
    if (!row) return res.status(404).json({ error: "scenario not found" });

    const creator = parseJSON(row.creator, null);
    const communes = parseJSON(row.communes, []);
    const intro_blocks = parseJSON(row.intro_blocks, []);
    const missions = parseJSON(row.missions, []);
    const outro_blocks = parseJSON(row.outro_blocks, []);

    // Option: parser postal_codes si stocké comme JSON string
    for (const c of communes) {
      if (
        typeof c?.postal_codes === "string" &&
        c.postal_codes.trim().startsWith("[")
      ) {
        try {
          c.postal_codes = JSON.parse(c.postal_codes);
        } catch {}
      }
    }

    return res.json({
      _id_scenario: row._id_scenario,
      title_scenario: row.title_scenario,
      is_published: row.is_published,
      created_at: row.created_at,
      updated_at: row.updated_at,
      created_by: row.created_by,
      creator,
      communes,
      intro_blocks,
      missions,
      outro_blocks,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// READ full scenario
router.get("/scenarios/:id/full", async (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  if (!Number.isFinite(id) || id <= 0) {
    return res.status(400).json({ error: "invalid id" });
  }
  try {
    // Scenario
    const scenario = await db
      .prepare(
        `SELECT _id_scenario AS id, title_scenario, is_published, created_at, updated_at FROM scenarios WHERE _id_scenario = ?`
      )
      .get(id);
    if (!scenario) return res.status(404).json({ error: "scenario not found" });

    // Intro blocks
    const introBlocks = await db
      .prepare(
        `SELECT _id_block AS id, position_block AS position, type_block AS type, content_text, url_media, caption
         FROM blocks WHERE owner_type = 'scenario_intro' AND _id_scenario = ? ORDER BY position_block ASC`
      )
      .all(id);

    // Outro blocks
    const outroBlocks = await db
      .prepare(
        `SELECT _id_block AS id, position_block AS position, type_block AS type, content_text, url_media, caption
         FROM blocks WHERE owner_type = 'scenario_outro' AND _id_scenario = ? ORDER BY position_block ASC`
      )
      .all(id);

    // Communes assigned to this scenario
    const communes = await db
      .prepare(
        `SELECT c._id_commune AS id, c.name_fr, c.name_nl, c.name_de, c.geo_point_lat AS lat, c.geo_point_lon AS lon, c.postal_codes
         FROM scenario_communes sc
         JOIN communes c ON c._id_commune = sc._id_commune
         WHERE sc._id_scenario = ? ORDER BY c.name_fr ASC`
      )
      .all(id);

    // Missions for scenario (ordered)
    const missions = await db
      .prepare(
        `SELECT _id_mission AS id, position_mission AS position, title_mission AS title, latitude, longitude, riddle_text, answer_word
         FROM missions WHERE _id_scenario = ? ORDER BY position_mission ASC`
      )
      .all(id);

    // Route publique : la réponse d'une énigme n'est donnée qu'au joueur qui l'a déjà résolue
    {
      const userId = optionalUserId(req);
      const solved = new Set(
        userId
          ? (await db
              .prepare(
                `SELECT mp._id_mission AS id FROM mission_progress mp JOIN missions m ON m._id_mission = mp._id_mission WHERE mp._id_user = ? AND m._id_scenario = ?`
              )
              .all(userId, id))
              .map((r) => r.id)
          : []
      );
      for (const m of missions) if (!solved.has(m.id)) m.answer_word = null;
    }

    // If no missions, return without mission blocks
    if (missions.length === 0) {
      return res.json({
        scenario,
        communes,
        introBlocks,
        missions: [],
        outroBlocks,
      });
    }

    // Fetch all mission blocks in one query and group by mission id
    const missionIds = missions.map((m) => m.id);
    const placeholders = missionIds.map(() => "?").join(",");
    const missionBlocks = await db
      .prepare(
        `SELECT _id_block AS id, position_block AS position, type_block AS type, content_text, url_media, caption, _id_mission AS mission_id
         FROM blocks WHERE owner_type = 'mission' AND _id_mission IN (${placeholders}) ORDER BY _id_mission, position_block ASC`
      )
      .all(...missionIds);

    const byMission = new Map();
    for (const m of missions) byMission.set(m.id, []);
    for (const b of missionBlocks) {
      const arr = byMission.get(b.mission_id);
      if (arr)
        arr.push({
          id: b.id,
          position: b.position,
          type: b.type,
          content_text: b.content_text,
          url_media: b.url_media,
          caption: b.caption,
        });
    }

    const missionsWithBlocks = missions.map((m) => ({
      ...m,
      blocks: byMission.get(m.id) || [],
    }));

    // Optionally enrich with progress if Authorization header is present and valid
    let progressData = null;
    try {
      if (req.auth?.sub) {
        const userId = req.auth.sub;
        const sp = await db
          .prepare(
            `SELECT status, bookmarked, started_at, completed_at FROM scenario_progress WHERE _id_user=? AND _id_scenario=?`
          )
          .get(userId, id);
        const completedMissionRows = await db
          .prepare(
            `SELECT _id_mission FROM mission_progress WHERE _id_user=? AND _id_mission IN (SELECT _id_mission FROM missions WHERE _id_scenario=?)`
          )
          .all(userId, id);
        const completedSet = new Set(
          completedMissionRows.map((r) => r._id_mission)
        );
        progressData = {
          scenario: sp
            ? {
                status: sp.status,
                bookmarked: !!sp.bookmarked,
                started_at: sp.started_at,
                completed_at: sp.completed_at,
              }
            : { status: "not_started", bookmarked: false },
          completedMissionIds: Array.from(completedSet),
        };
      }
    } catch (_e) {
      // silent ignore
    }

    res.json({
      scenario,
      communes,
      introBlocks,
      missions: missionsWithBlocks,
      outroBlocks,
      progress: progressData,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// UPDATE scenario
router.put("/scenarios/:id", requireAuth, async (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  if (!Number.isFinite(id) || id <= 0)
    return res.status(400).json({ error: "invalid id" });
  const allowed = ["title_scenario", "is_published"];
  const payload = req.body || {};
  const keys = Object.keys(payload).filter((k) => allowed.includes(k));
  if (keys.length === 0)
    return res.status(400).json({ error: "no valid fields to update" });
  try {
    // RBAC: allow if admin or author
    const owner = await db
      .prepare("SELECT created_by FROM scenarios WHERE _id_scenario = ?")
      .get(id);
    if (!owner) return res.status(404).json({ error: "scenario not found" });
    const me = await db
      .prepare("SELECT role_user FROM users WHERE _id_user = ?")
      .get(req.auth?.sub);
    const isAdmin = me?.role_user === "admin";
    const isAuthor = owner?.created_by === req.auth?.sub;
    if (!isAdmin && !isAuthor)
      return res.status(403).json({ error: "forbidden" });

    // Normalize boolean-like field
    if (keys.includes("is_published")) {
      payload.is_published = payload.is_published ? 1 : 0;
    }
    const setClause =
      keys.map((k) => `${k} = ?`).join(", ") + ", updated_at = datetime('now')";
    const values = keys.map((k) => payload[k]);
    const info = await db
      .prepare(`UPDATE scenarios SET ${setClause} WHERE _id_scenario = ?`)
      .run(...values, id);
    if (info.changes === 0)
      return res.status(404).json({ error: "scenario not found" });
    const updated = await db
      .prepare(
        `SELECT _id_scenario AS id, title_scenario, is_published, created_at, updated_at, created_by FROM scenarios WHERE _id_scenario = ?`
      )
      .get(id);
    return res.json(updated);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// DELETE scenario
router.delete("/scenarios/:id", requireAuth, async (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  if (!Number.isFinite(id) || id <= 0)
    return res.status(400).json({ error: "invalid id" });
  try {
    // RBAC: allow if admin or author
    const owner = await db
      .prepare("SELECT created_by FROM scenarios WHERE _id_scenario = ?")
      .get(id);
    if (!owner) return res.status(404).json({ error: "scenario not found" });
    const me = await db
      .prepare("SELECT role_user FROM users WHERE _id_user = ?")
      .get(req.auth?.sub);
    const isAdmin = me?.role_user === "admin";
    const isAuthor = owner?.created_by === req.auth?.sub;
    if (!isAdmin && !isAuthor)
      return res.status(403).json({ error: "forbidden" });

    const info = await db
      .prepare("DELETE FROM scenarios WHERE _id_scenario = ?")
      .run(id);
    if (info.changes === 0)
      return res.status(404).json({ error: "scenario not found" });
    return res.status(204).send();
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

export default router;

// Réordonner les blocs intro
router.put("/scenarios/:id/intro/blocks/reorder", requireAuth, async (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  if (!Number.isFinite(id) || id <= 0)
    return res.status(400).json({ error: "invalid id" });
  const blockIds = req.body?.blockIds;
  if (!Array.isArray(blockIds) || blockIds.length === 0)
    return res.status(400).json({ error: "blockIds array required" });
  try {
    // Vérifier que l'utilisateur est admin ou auteur
    const owner = await db
      .prepare("SELECT created_by FROM scenarios WHERE _id_scenario = ?")
      .get(id);
    if (!owner) return res.status(404).json({ error: "scenario not found" });
    const me = await db
      .prepare("SELECT role_user FROM users WHERE _id_user = ?")
      .get(req.auth?.sub);
    const isAdmin = me?.role_user === "admin";
    const isAuthor = owner?.created_by === req.auth?.sub;
    if (!isAdmin && !isAuthor)
      return res.status(403).json({ error: "forbidden" });
    // Mettre à jour la position de chaque bloc
    const stmt = await db.prepare(
      "UPDATE blocks SET position_block = ? WHERE _id_block = ? AND owner_type = 'scenario_intro' AND _id_scenario = ?"
    );
    for (const [idx, blockId] of blockIds.entries()) {
      await stmt.run(idx, blockId, id);
    }
    return res.json({ success: true });
  } catch (err) {
    console.error("Erreur PUT /scenarios/:id/intro/blocks/reorder:", err);
    return res.status(500).json({ error: err.message });
  }
});

// Réordonner les blocs outro
router.put("/scenarios/:id/outro/blocks/reorder", requireAuth, async (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  if (!Number.isFinite(id) || id <= 0)
    return res.status(400).json({ error: "invalid id" });
  const blockIds = req.body?.blockIds;
  if (!Array.isArray(blockIds) || blockIds.length === 0)
    return res.status(400).json({ error: "blockIds array required" });
  try {
    // Vérifier que l'utilisateur est admin ou auteur
    const owner = await db
      .prepare("SELECT created_by FROM scenarios WHERE _id_scenario = ?")
      .get(id);
    if (!owner) return res.status(404).json({ error: "scenario not found" });
    const me = await db
      .prepare("SELECT role_user FROM users WHERE _id_user = ?")
      .get(req.auth?.sub);
    const isAdmin = me?.role_user === "admin";
    const isAuthor = owner?.created_by === req.auth?.sub;
    if (!isAdmin && !isAuthor)
      return res.status(403).json({ error: "forbidden" });
    // Mettre à jour la position de chaque bloc
    const stmt = await db.prepare(
      "UPDATE blocks SET position_block = ? WHERE _id_block = ? AND owner_type = 'scenario_outro' AND _id_scenario = ?"
    );
    for (const [idx, blockId] of blockIds.entries()) {
      await stmt.run(idx, blockId, id);
    }
    return res.json({ success: true });
  } catch (err) {
    console.error("Erreur PUT /scenarios/:id/outro/blocks/reorder:", err);
    return res.status(500).json({ error: err.message });
  }
});
