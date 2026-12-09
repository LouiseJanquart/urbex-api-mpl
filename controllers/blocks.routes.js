import { Router } from "express";
import db from "../db/index.js";
import requireAuth from "../middleware/auth.js";
import {
  canEditScenario,
  canEditMission,
  canEditBlock,
} from "../middleware/rbac.js";

const router = Router();

// UPDATE block
router.put("/blocks/:id", requireAuth, async (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  if (!Number.isFinite(id) || id <= 0)
    return res.status(400).json({ error: "invalid id" });
  const allowed = [
    "position_block",
    "type_block",
    "content_text",
    "url_media",
    "caption",
  ];
  const payload = req.body || {};
  const keys = Object.keys(payload).filter((k) => allowed.includes(k));
  if (keys.length === 0)
    return res.status(400).json({ error: "no valid fields to update" });
  try {
    if (!await canEditBlock(req.auth?.sub, id))
      return res.status(403).json({ error: "forbidden" });
    const setClause = keys.map((k) => `${k} = ?`).join(", ");
    const values = keys.map((k) => payload[k]);
    const info = await db
      .prepare(`UPDATE blocks SET ${setClause} WHERE _id_block = ?`)
      .run(...values, id);
    if (info.changes === 0)
      return res.status(404).json({ error: "block not found" });
    const updated = await db
      .prepare(
        `SELECT _id_block AS id, position_block AS position, type_block AS type, content_text, url_media, caption FROM blocks WHERE _id_block = ?`
      )
      .get(id);
    return res.json(updated);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// DELETE block
router.delete("/blocks/:id", requireAuth, async (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  if (!Number.isFinite(id) || id <= 0)
    return res.status(400).json({ error: "invalid id" });
  try {
    if (!await canEditBlock(req.auth?.sub, id))
      return res.status(403).json({ error: "forbidden" });
    const info = await db.prepare("DELETE FROM blocks WHERE _id_block = ?").run(id);
    if (info.changes === 0)
      return res.status(404).json({ error: "block not found" });
    return res.status(204).send();
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// CREATE intro block
router.post("/scenarios/:id/intro/blocks", requireAuth, async (req, res) => {
  const scenarioId = Number.parseInt(req.params.id, 10);
  if (!Number.isFinite(scenarioId) || scenarioId <= 0)
    return res.status(400).json({ error: "invalid scenario id" });
  const {
    type_block,
    content_text = null,
    url_media = null,
    caption = null,
    position_block,
  } = req.body || {};
  if (!type_block)
    return res.status(400).json({ error: "type_block is required" });
  try {
    if (!await canEditScenario(req.auth?.sub, scenarioId))
      return res.status(403).json({ error: "forbidden" });
    const exists = await db
      .prepare("SELECT 1 FROM scenarios WHERE _id_scenario = ?")
      .get(scenarioId);
    if (!exists) return res.status(404).json({ error: "scenario not found" });
    let position = position_block;
    if (!Number.isFinite(position)) {
      const maxPos = (await db
        .prepare(
          `SELECT COALESCE(MAX(position_block), 0) AS maxp FROM blocks WHERE owner_type = 'scenario_intro' AND _id_scenario = ?`
        )
        .get(scenarioId))?.maxp;
      position = Number(maxPos) + 1;
    }
    const info = await db
      .prepare(
        `INSERT INTO blocks (owner_type, _id_scenario, position_block, type_block, content_text, url_media, caption)
         VALUES ('scenario_intro', ?, ?, ?, ?, ?, ?)`
      )
      .run(scenarioId, position, type_block, content_text, url_media, caption);
    const created = await db
      .prepare(
        `SELECT _id_block AS id, position_block AS position, type_block AS type, content_text, url_media, caption
         FROM blocks WHERE _id_block = ?`
      )
      .get(Number(info.lastInsertRowid));
    return res.status(201).json(created);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// READ scenario intro blocks
router.get("/scenarios/:id/intro", async (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  if (!Number.isFinite(id) || id <= 0)
    return res.status(400).json({ error: "invalid id" });
  try {
    const rows = await db
      .prepare(
        `SELECT 
           _id_block AS id,
           position_block AS position,
           type_block AS type,
           content_text,
           url_media,
           caption
         FROM blocks
         WHERE owner_type = 'scenario_intro' AND _id_scenario = ?
         ORDER BY position_block ASC`
      )
      .all(id);
    res.json(rows);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// UPDATE scenario intro blocks order
router.put("/scenarios/:id/intro/blocks/reorder", requireAuth, async (req, res) => {
  const scenarioId = Number.parseInt(req.params.id, 10);
  if (!Number.isFinite(scenarioId) || scenarioId <= 0)
    return res.status(400).json({ error: "invalid scenario id" });
  const items = Array.isArray(req.body) ? req.body : [];
  if (items.length === 0)
    return res.status(400).json({ error: "expected array of {id, position}" });
  try {
    if (!await canEditScenario(req.auth?.sub, scenarioId))
      return res.status(403).json({ error: "forbidden" });
    await db.transaction(async (tx) => {
      const updates = items;
      for (const u of updates) {
        if (!Number.isFinite(u.id) || !Number.isFinite(u.position)) {
          throw new Error("invalid id/position in payload");
        }
        await tx.prepare(
          "UPDATE blocks SET position_block = ? WHERE _id_block = ? AND owner_type = 'scenario_intro' AND _id_scenario = ?"
        ).run(u.position, u.id, scenarioId);
      }
    });
    const rows = await db
      .prepare(
        `SELECT _id_block AS id, position_block AS position, type_block AS type, content_text, url_media, caption
         FROM blocks WHERE owner_type = 'scenario_intro' AND _id_scenario = ? ORDER BY position_block ASC`
      )
      .all(scenarioId);
    return res.json(rows);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// CREATE mission block
router.post("/missions/:id/blocks", requireAuth, async (req, res) => {
  const missionId = Number.parseInt(req.params.id, 10);
  if (!Number.isFinite(missionId) || missionId <= 0)
    return res.status(400).json({ error: "invalid mission id" });
  const {
    type_block,
    content_text = null,
    url_media = null,
    caption = null,
    position_block,
  } = req.body || {};
  if (!type_block)
    return res.status(400).json({ error: "type_block is required" });
  try {
    if (!await canEditMission(req.auth?.sub, missionId))
      return res.status(403).json({ error: "forbidden" });
    const exists = await db
      .prepare("SELECT 1 FROM missions WHERE _id_mission = ?")
      .get(missionId);
    if (!exists) return res.status(404).json({ error: "mission not found" });
    let position = position_block;
    if (!Number.isFinite(position)) {
      const maxPos = (await db
        .prepare(
          `SELECT COALESCE(MAX(position_block), 0) AS maxp FROM blocks WHERE owner_type = 'mission' AND _id_mission = ?`
        )
        .get(missionId))?.maxp;
      position = Number(maxPos) + 1;
    }
    const info = await db
      .prepare(
        `INSERT INTO blocks (owner_type, _id_mission, position_block, type_block, content_text, url_media, caption)
       VALUES ('mission', ?, ?, ?, ?, ?, ?)`
      )
      .run(missionId, position, type_block, content_text, url_media, caption);
    const created = await db
      .prepare(
        `SELECT _id_block AS id, position_block AS position, type_block AS type, content_text, url_media, caption
       FROM blocks WHERE _id_block = ?`
      )
      .get(Number(info.lastInsertRowid));
    return res.status(201).json(created);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// READ mission blocks
router.get("/missions/:id/blocks", async (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  if (!Number.isFinite(id) || id <= 0)
    return res.status(400).json({ error: "invalid id" });
  try {
    const rows = await db
      .prepare(
        `SELECT 
           _id_block AS id,
           position_block AS position,
           type_block AS type,
           content_text,
           url_media,
           caption
         FROM blocks
         WHERE owner_type = 'mission' AND _id_mission = ?
         ORDER BY position_block ASC`
      )
      .all(id);
    res.json(rows);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// UPDATE scenario mission blocks order
router.put("/missions/:id/blocks/reorder", requireAuth, async (req, res) => {
  const missionId = Number.parseInt(req.params.id, 10);
  if (!Number.isFinite(missionId) || missionId <= 0)
    return res.status(400).json({ error: "invalid mission id" });
  const items = Array.isArray(req.body) ? req.body : [];
  if (items.length === 0)
    return res.status(400).json({ error: "expected array of {id, position}" });
  try {
    if (!await canEditMission(req.auth?.sub, missionId))
      return res.status(403).json({ error: "forbidden" });
    await db.transaction(async (tx) => {
      const updates = items;
      for (const u of updates) {
        if (!Number.isFinite(u.id) || !Number.isFinite(u.position)) {
          throw new Error("invalid id/position in payload");
        }
        await tx.prepare(
          "UPDATE blocks SET position_block = ? WHERE _id_block = ? AND owner_type = 'mission' AND _id_mission = ?"
        ).run(u.position, u.id, missionId);
      }
    });
    const rows = await db
      .prepare(
        `SELECT _id_block AS id, position_block AS position, type_block AS type, content_text, url_media, caption
       FROM blocks WHERE owner_type = 'mission' AND _id_mission = ? ORDER BY position_block ASC`
      )
      .all(missionId);
    return res.json(rows);
  } catch (err) {
    console.error("Erreur PUT /missions/:id/blocks/reorder:", err);
    return res.status(500).json({ error: err.message });
  }
});

// READ scenario outro blocks
router.get("/scenarios/:id/outro", async (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  if (!Number.isFinite(id) || id <= 0)
    return res.status(400).json({ error: "invalid id" });
  try {
    const rows = await db
      .prepare(
        `SELECT 
           _id_block AS id,
           position_block AS position,
           type_block AS type,
           content_text,
           url_media,
           caption
         FROM blocks
         WHERE owner_type = 'scenario_outro' AND _id_scenario = ?
         ORDER BY position_block ASC`
      )
      .all(id);
    res.json(rows);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// CREATE outro block
router.post("/scenarios/:id/outro/blocks", requireAuth, async (req, res) => {
  const scenarioId = Number.parseInt(req.params.id, 10);
  if (!Number.isFinite(scenarioId) || scenarioId <= 0)
    return res.status(400).json({ error: "invalid scenario id" });
  const {
    type_block,
    content_text = null,
    url_media = null,
    caption = null,
    position_block,
  } = req.body || {};
  if (!type_block)
    return res.status(400).json({ error: "type_block is required" });
  try {
    if (!await canEditScenario(req.auth?.sub, scenarioId))
      return res.status(403).json({ error: "forbidden" });
    const exists = await db
      .prepare("SELECT 1 FROM scenarios WHERE _id_scenario = ?")
      .get(scenarioId);
    if (!exists) return res.status(404).json({ error: "scenario not found" });
    let position = position_block;
    if (!Number.isFinite(position)) {
      const maxPos = (await db
        .prepare(
          `SELECT COALESCE(MAX(position_block), 0) AS maxp FROM blocks WHERE owner_type = 'scenario_outro' AND _id_scenario = ?`
        )
        .get(scenarioId))?.maxp;
      position = Number(maxPos) + 1;
    }
    const info = await db
      .prepare(
        `INSERT INTO blocks (owner_type, _id_scenario, position_block, type_block, content_text, url_media, caption)
         VALUES ('scenario_outro', ?, ?, ?, ?, ?, ?)`
      )
      .run(scenarioId, position, type_block, content_text, url_media, caption);
    const created = await db
      .prepare(
        `SELECT _id_block AS id, position_block AS position, type_block AS type, content_text, url_media, caption
         FROM blocks WHERE _id_block = ?`
      )
      .get(Number(info.lastInsertRowid));
    return res.status(201).json(created);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// UPDATE scenario outro blocks order
router.put("/scenarios/:id/outro/blocks/reorder", requireAuth, async (req, res) => {
  const scenarioId = Number.parseInt(req.params.id, 10);
  if (!Number.isFinite(scenarioId) || scenarioId <= 0)
    return res.status(400).json({ error: "invalid scenario id" });
  const items = Array.isArray(req.body) ? req.body : [];
  if (items.length === 0)
    return res.status(400).json({ error: "expected array of {id, position}" });
  try {
    if (!await canEditScenario(req.auth?.sub, scenarioId))
      return res.status(403).json({ error: "forbidden" });
    await db.transaction(async (tx) => {
      const updates = items;
      for (const u of updates) {
        if (!Number.isFinite(u.id) || !Number.isFinite(u.position)) {
          throw new Error("invalid id/position in payload");
        }
        await tx.prepare(
          "UPDATE blocks SET position_block = ? WHERE _id_block = ? AND owner_type = 'scenario_outro' AND _id_scenario = ?"
        ).run(u.position, u.id, scenarioId);
      }
    });
    const rows = await db
      .prepare(
        `SELECT _id_block AS id, position_block AS position, type_block AS type, content_text, url_media, caption
         FROM blocks WHERE owner_type = 'scenario_outro' AND _id_scenario = ? ORDER BY position_block ASC`
      )
      .all(scenarioId);
    return res.json(rows);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

export default router;
