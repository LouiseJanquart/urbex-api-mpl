import express from "express";
import db from "../db/index.js";
import requireAuth, { normalizeAnswer } from "../middleware/auth.js";

const router = express.Router();

// Bookmark a scenario
router.post("/scenarios/:id/bookmark", requireAuth, async (req, res) => {
  const userId = req.auth.sub;
  const scenarioId = Number(req.params.id);
  const scenario = await db
    .prepare(`SELECT 1 FROM scenarios WHERE _id_scenario = ?`)
    .get(scenarioId);
  if (!scenario) return res.status(404).json({ error: "Scenario not found" });
  const now = new Date().toISOString();
  const existing = await db
    .prepare(
      `SELECT * FROM scenario_progress WHERE _id_user = ? AND _id_scenario = ?`
    )
    .get(userId, scenarioId);
  if (!existing) {
    await db.prepare(
      `INSERT INTO scenario_progress(_id_user,_id_scenario,status,bookmarked,last_interaction_at) VALUES (?,?,?,?,?)`
    ).run(userId, scenarioId, "not_started", 1, now);
  } else if (!existing.bookmarked) {
    await db.prepare(
      `UPDATE scenario_progress SET bookmarked=1,last_interaction_at=? WHERE _id_user=? AND _id_scenario=?`
    ).run(now, userId, scenarioId);
  }
  {
    const scenarioFull = await db
      .prepare(
        `SELECT _id_scenario, title_scenario, is_published FROM scenarios WHERE _id_scenario = ?`
      )
      .get(scenarioId);
    const progress = await db
      .prepare(
        `SELECT * FROM scenario_progress WHERE _id_user = ? AND _id_scenario = ?`
      )
      .get(userId, scenarioId);
    const missions = await db
      .prepare(
        `SELECT _id_mission, title_mission AS title, position_mission AS position FROM missions WHERE _id_scenario = ? ORDER BY position_mission`
      )
      .all(scenarioId);
    const completedMissionRows = await db
      .prepare(
        `SELECT _id_mission FROM mission_progress WHERE _id_user = ? AND _id_mission IN (SELECT _id_mission FROM missions WHERE _id_scenario = ? )`
      )
      .all(userId, scenarioId);
    const completedMissionIds = new Set(
      completedMissionRows.map((r) => r._id_mission)
    );
    const depsRows = await db
      .prepare(
        `SELECT md._id_mission, md._id_mission_required FROM mission_dependencies md JOIN missions m ON m._id_mission = md._id_mission WHERE m._id_scenario = ?`
      )
      .all(scenarioId);
    const depsMap = depsRows.reduce((acc, r) => {
      (acc[r._id_mission] = acc[r._id_mission] || []).push(
        r._id_mission_required
      );
      return acc;
    }, {});
    const missionsWithState = missions.map((m) => {
      const required = depsMap[m._id_mission] || [];
      const locked = required.some((req) => !completedMissionIds.has(req));
      return {
        ...m,
        completed: completedMissionIds.has(m._id_mission),
        locked,
        prerequisites: required,
      };
    });
    return res.json({
      scenario: {
        id: scenarioFull._id_scenario,
        title: scenarioFull.title_scenario,
        is_published: scenarioFull.is_published,
      },
      progress: progress
        ? {
            status: progress.status,
            bookmarked: !!progress.bookmarked,
            started_at: progress.started_at,
            completed_at: progress.completed_at,
          }
        : { status: "not_started", bookmarked: false },
      missions: missionsWithState,
    });
  }
});

// Start a scenario
router.post("/scenarios/:id/start", requireAuth, async (req, res) => {
  const userId = req.auth.sub;
  const scenarioId = Number(req.params.id);
  const scenario = await db
    .prepare(`SELECT _id_scenario FROM scenarios WHERE _id_scenario = ?`)
    .get(scenarioId);
  if (!scenario) return res.status(404).json({ error: "Scenario not found" });

  const now = new Date().toISOString();
  const existing = await db
    .prepare(
      `SELECT * FROM scenario_progress WHERE _id_user = ? AND _id_scenario = ?`
    )
    .get(userId, scenarioId);
  if (!existing) {
    await db.prepare(
      `INSERT INTO scenario_progress(_id_user,_id_scenario,status,bookmarked,started_at,last_interaction_at) VALUES (?,?,?,?,?,?)`
    ).run(userId, scenarioId, "started", 1, now, now);
  } else if (existing.status === "not_started") {
    await db.prepare(
      `UPDATE scenario_progress SET status='started', started_at=?, bookmarked=1, last_interaction_at=? WHERE _id_user=? AND _id_scenario=?`
    ).run(now, now, userId, scenarioId);
  } else {
    // ensure it's bookmarked
    if (!existing.bookmarked) {
      await db.prepare(
        `UPDATE scenario_progress SET bookmarked=1, last_interaction_at=? WHERE _id_user=? AND _id_scenario=?`
      ).run(now, userId, scenarioId);
    }
  }
  {
    const scenarioFull = await db
      .prepare(
        `SELECT _id_scenario, title_scenario, is_published FROM scenarios WHERE _id_scenario = ?`
      )
      .get(scenarioId);
    const progress = await db
      .prepare(
        `SELECT * FROM scenario_progress WHERE _id_user = ? AND _id_scenario = ?`
      )
      .get(userId, scenarioId);
    const missions = await db
      .prepare(
        `SELECT _id_mission, title_mission AS title, position_mission AS position FROM missions WHERE _id_scenario = ? ORDER BY position_mission`
      )
      .all(scenarioId);
    const completedMissionRows = await db
      .prepare(
        `SELECT _id_mission FROM mission_progress WHERE _id_user = ? AND _id_mission IN (SELECT _id_mission FROM missions WHERE _id_scenario = ? )`
      )
      .all(userId, scenarioId);
    const completedMissionIds = new Set(
      completedMissionRows.map((r) => r._id_mission)
    );
    const depsRows = await db
      .prepare(
        `SELECT md._id_mission, md._id_mission_required FROM mission_dependencies md JOIN missions m ON m._id_mission = md._id_mission WHERE m._id_scenario = ?`
      )
      .all(scenarioId);
    const depsMap = depsRows.reduce((acc, r) => {
      (acc[r._id_mission] = acc[r._id_mission] || []).push(
        r._id_mission_required
      );
      return acc;
    }, {});
    const missionsWithState = missions.map((m) => {
      const required = depsMap[m._id_mission] || [];
      const locked = required.some((req) => !completedMissionIds.has(req));
      return {
        ...m,
        completed: completedMissionIds.has(m._id_mission),
        locked,
        prerequisites: required,
      };
    });
    return res.json({
      scenario: {
        id: scenarioFull._id_scenario,
        title: scenarioFull.title_scenario,
        is_published: scenarioFull.is_published,
      },
      progress: progress
        ? {
            status: progress.status,
            bookmarked: !!progress.bookmarked,
            started_at: progress.started_at,
            completed_at: progress.completed_at,
          }
        : { status: "not_started", bookmarked: false },
      missions: missionsWithState,
    });
  }
});

// READ scenario progress detail
router.get("/scenarios/:id/progress", requireAuth, async (req, res) => {
  const userId = req.auth.sub;
  const scenarioId = Number(req.params.id);
  const scenarioFull = await db
    .prepare(
      `SELECT _id_scenario, title_scenario, is_published FROM scenarios WHERE _id_scenario = ?`
    )
    .get(scenarioId);
  if (!scenarioFull)
    return res.status(404).json({ error: "Scenario not found" });
  const progress = await db
    .prepare(
      `SELECT * FROM scenario_progress WHERE _id_user = ? AND _id_scenario = ?`
    )
    .get(userId, scenarioId);
  const missions = await db
    .prepare(
      `SELECT _id_mission, title_mission AS title, position_mission AS position FROM missions WHERE _id_scenario = ? ORDER BY position_mission`
    )
    .all(scenarioId);
  const completedMissionRows = await db
    .prepare(
      `SELECT _id_mission FROM mission_progress WHERE _id_user = ? AND _id_mission IN (SELECT _id_mission FROM missions WHERE _id_scenario = ? )`
    )
    .all(userId, scenarioId);
  const completedMissionIds = new Set(
    completedMissionRows.map((r) => r._id_mission)
  );
  const depsRows = await db
    .prepare(
      `SELECT md._id_mission, md._id_mission_required FROM mission_dependencies md JOIN missions m ON m._id_mission = md._id_mission WHERE m._id_scenario = ?`
    )
    .all(scenarioId);
  const depsMap = depsRows.reduce((acc, r) => {
    (acc[r._id_mission] = acc[r._id_mission] || []).push(
      r._id_mission_required
    );
    return acc;
  }, {});
  const missionsWithState = missions.map((m) => {
    const required = depsMap[m._id_mission] || [];
    const locked = required.some((req) => !completedMissionIds.has(req));
    return {
      ...m,
      completed: completedMissionIds.has(m._id_mission),
      locked,
      prerequisites: required,
    };
  });
  return res.json({
    scenario: {
      id: scenarioFull._id_scenario,
      title: scenarioFull.title_scenario,
      is_published: scenarioFull.is_published,
    },
    progress: progress
      ? {
          status: progress.status,
          bookmarked: !!progress.bookmarked,
          started_at: progress.started_at,
          completed_at: progress.completed_at,
        }
      : { status: "not_started", bookmarked: false },
    missions: missionsWithState,
  });
});

// READ scenarios progress
router.get("/me/scenarios", requireAuth, async (req, res) => {
  const userId = req.auth.sub;
  const rows = await db
    .prepare(
      `SELECT 
         s._id_scenario AS id,
         s.title_scenario AS title,
         u.username_user AS author,
         COALESCE(sp.status,'not_started') as status,
         COALESCE(sp.bookmarked,0) as bookmarked,
         sp.started_at,
         sp.completed_at
       FROM scenarios s
       LEFT JOIN users u ON u._id_user = s.created_by
       LEFT JOIN scenario_progress sp ON sp._id_scenario = s._id_scenario AND sp._id_user = ?
       WHERE sp.bookmarked = 1 OR sp.status IS NOT NULL
       ORDER BY sp.bookmarked DESC, sp.last_interaction_at DESC NULLS LAST, s.title_scenario`
    )
    .all(userId);
  return res.json(rows);
});

// Remove bookmark : delete progress & related mission progress to fully reset
router.delete("/scenarios/:id/bookmark", requireAuth, async (req, res) => {
  const userId = req.auth.sub;
  const scenarioId = Number(req.params.id);
  const existing = await db
    .prepare(
      `SELECT * FROM scenario_progress WHERE _id_user=? AND _id_scenario=?`
    )
    .get(userId, scenarioId);
  if (!existing) return res.status(204).end();
  await db.transaction(async (db) => {
    // delete mission progress for this scenario
    await db.prepare(
      `DELETE FROM mission_progress WHERE _id_user=? AND _id_mission IN (SELECT _id_mission FROM missions WHERE _id_scenario=?)`
    ).run(userId, scenarioId);
    await db.prepare(
      `DELETE FROM scenario_progress WHERE _id_user=? AND _id_scenario=?`
    ).run(userId, scenarioId);
  });
  return res.status(204).end();
});

// Complete a mission
router.post("/missions/:id/complete", requireAuth, async (req, res) => {
  const userId = req.auth.sub;
  const missionId = Number(req.params.id);
  const mission = await db
    .prepare(`SELECT * FROM missions WHERE _id_mission = ?`)
    .get(missionId);
  if (!mission) return res.status(404).json({ error: "Mission not found" });

  // La réponse est vérifiée ici, le téléphone ne la connaît pas
  const given = normalizeAnswer(req.body?.answer);
  if (!given) return res.status(400).json({ error: "answer required" });
  if (given !== normalizeAnswer(mission.answer_word))
    return res.status(400).json({ error: "wrong answer" });

  // prerequisites check
  const unmet = await db
    .prepare(
      `SELECT md._id_mission_required as req_id FROM mission_dependencies md WHERE md._id_mission=? AND md._id_mission_required NOT IN (SELECT _id_mission FROM mission_progress WHERE _id_user=?)`
    )
    .all(missionId, userId);
  if (unmet.length)
    return res.status(400).json({
      error: "Prerequisites not completed",
      missing: unmet.map((r) => r.req_id),
    });

  const now = new Date().toISOString();
  // ensure scenario progress row exists & started
  const scenarioProgress = await db
    .prepare(
      `SELECT * FROM scenario_progress WHERE _id_user=? AND _id_scenario=?`
    )
    .get(userId, mission._id_scenario);
  if (!scenarioProgress) {
    await db.prepare(
      `INSERT INTO scenario_progress(_id_user,_id_scenario,status,bookmarked,started_at,last_interaction_at) VALUES (?,?,?,?,?,?)`
    ).run(userId, mission._id_scenario, "started", 1, now, now);
  } else if (scenarioProgress.status === "not_started") {
    await db.prepare(
      `UPDATE scenario_progress SET status='started', started_at=?, last_interaction_at=? WHERE _id_user=? AND _id_scenario=?`
    ).run(now, now, userId, mission._id_scenario);
  }

  // insert mission completion if not already
  try {
    await db.prepare(
      `INSERT INTO mission_progress(_id_user,_id_mission) VALUES (?,?)`
    ).run(userId, missionId);
  } catch (e) {
    // ignore constraint errors (already completed)
  }

  // DO NOT auto-complete the scenario; only the explicit finish endpoint should set status='completed'
  await db.prepare(
    `UPDATE scenario_progress SET last_interaction_at=? WHERE _id_user=? AND _id_scenario=?`
  ).run(now, userId, mission._id_scenario);

  {
    const scenarioId = mission._id_scenario;
    const scenarioFull = await db
      .prepare(
        `SELECT _id_scenario, title_scenario, is_published FROM scenarios WHERE _id_scenario = ?`
      )
      .get(scenarioId);
    const progress = await db
      .prepare(
        `SELECT * FROM scenario_progress WHERE _id_user = ? AND _id_scenario = ?`
      )
      .get(userId, scenarioId);
    const missions = await db
      .prepare(
        `SELECT _id_mission, title_mission AS title, position_mission AS position FROM missions WHERE _id_scenario = ? ORDER BY position_mission`
      )
      .all(scenarioId);
    const completedMissionRows = await db
      .prepare(
        `SELECT _id_mission FROM mission_progress WHERE _id_user = ? AND _id_mission IN (SELECT _id_mission FROM missions WHERE _id_scenario = ? )`
      )
      .all(userId, scenarioId);
    const completedMissionIds = new Set(
      completedMissionRows.map((r) => r._id_mission)
    );
    const depsRows = await db
      .prepare(
        `SELECT md._id_mission, md._id_mission_required FROM mission_dependencies md JOIN missions m ON m._id_mission = md._id_mission WHERE m._id_scenario = ?`
      )
      .all(scenarioId);
    const depsMap = depsRows.reduce((acc, r) => {
      (acc[r._id_mission] = acc[r._id_mission] || []).push(
        r._id_mission_required
      );
      return acc;
    }, {});
    const missionsWithState = missions.map((m) => {
      const required = depsMap[m._id_mission] || [];
      const locked = required.some((req) => !completedMissionIds.has(req));
      return {
        ...m,
        completed: completedMissionIds.has(m._id_mission),
        locked,
        prerequisites: required,
      };
    });
    return res.json({
      scenario: {
        id: scenarioFull._id_scenario,
        title: scenarioFull.title_scenario,
        is_published: scenarioFull.is_published,
      },
      progress: progress
        ? {
            status: progress.status,
            bookmarked: !!progress.bookmarked,
            started_at: progress.started_at,
            completed_at: progress.completed_at,
          }
        : { status: "not_started", bookmarked: false },
      missions: missionsWithState,
    });
  }
});

// Manually complete a scenario (explicit finish action)
router.post("/scenarios/:id/complete", requireAuth, async (req, res) => {
  const userId = req.auth.sub;
  const scenarioId = Number(req.params.id);
  const scenario = await db
    .prepare(`SELECT _id_scenario FROM scenarios WHERE _id_scenario = ?`)
    .get(scenarioId);
  if (!scenario) return res.status(404).json({ error: "Scenario not found" });
  const now = new Date().toISOString();
  // Ensure all missions are completed before allowing manual completion
  const totalMissions = (await db
    .prepare(`SELECT COUNT(*) as c FROM missions WHERE _id_scenario=?`)
    .get(scenarioId)).c;
  const completedCount = (await db
    .prepare(
      `SELECT COUNT(*) as c FROM mission_progress mp JOIN missions m ON m._id_mission=mp._id_mission WHERE mp._id_user=? AND m._id_scenario=?`
    )
    .get(userId, scenarioId)).c;
  if (totalMissions > 0 && completedCount !== totalMissions) {
    return res.status(400).json({
      error:
        "Toutes les missions doivent être complétées avant de terminer l'aventure",
    });
  }
  const progress = await db
    .prepare(
      `SELECT * FROM scenario_progress WHERE _id_user=? AND _id_scenario=?`
    )
    .get(userId, scenarioId);
  if (!progress) {
    await db.prepare(
      `INSERT INTO scenario_progress(_id_user,_id_scenario,status,bookmarked,started_at,completed_at,last_interaction_at) VALUES (?,?,?,?,?,?,?)`
    ).run(userId, scenarioId, "completed", 1, now, now, now);
  } else if (progress.status !== "completed") {
    await db.prepare(
      `UPDATE scenario_progress SET status='completed', completed_at=?, last_interaction_at=? WHERE _id_user=? AND _id_scenario=?`
    ).run(now, now, userId, scenarioId);
  }
  const updated = await db
    .prepare(
      `SELECT status, bookmarked, started_at, completed_at FROM scenario_progress WHERE _id_user=? AND _id_scenario=?`
    )
    .get(userId, scenarioId);
  return res.json({
    scenario: { id: scenarioId },
    progress: {
      status: updated.status,
      bookmarked: !!updated.bookmarked,
      started_at: updated.started_at,
      completed_at: updated.completed_at,
    },
  });
});

export default router;
