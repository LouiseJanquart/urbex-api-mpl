import db from "../db/index.js";

export const isAdmin = async (userId) => {
  if (!userId) return false;
  const row = await db
    .prepare("SELECT role_user FROM users WHERE _id_user = ?")
    .get(userId);
  return row?.role_user === "admin";
};

export const canEditScenario = async (userId, scenarioId) => {
  if (!userId || !scenarioId) return false;
  if (await isAdmin(userId)) return true;
  const owner = await db
    .prepare("SELECT created_by FROM scenarios WHERE _id_scenario = ?")
    .get(scenarioId);
  if (!owner) return false;
  return owner.created_by === userId;
};

export const canEditMission = async (userId, missionId) => {
  if (!userId || !missionId) return false;
  const row = await db
    .prepare("SELECT _id_scenario FROM missions WHERE _id_mission = ?")
    .get(missionId);
  if (!row) return false;
  return await canEditScenario(userId, row._id_scenario);
};

export const canEditBlock = async (userId, blockId) => {
  if (!userId || !blockId) return false;
  const b = await db
    .prepare(
      "SELECT owner_type, _id_scenario, _id_mission FROM blocks WHERE _id_block = ?"
    )
    .get(blockId);
  if (!b) return false;
  if (b.owner_type === "mission") {
    return await canEditMission(userId, b._id_mission);
  }
  return await canEditScenario(userId, b._id_scenario);
};

export default {
  isAdmin,
  canEditScenario,
  canEditMission,
  canEditBlock,
};
