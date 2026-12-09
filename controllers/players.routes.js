import { Router } from 'express';
import db from '../db/index.js';
import requireAuth from '../middleware/auth.js';

const router = Router();

// READ players
router.get('/players', async (req, res) => {
  try {
    const rows = await db
      .prepare(
        `SELECT p._id_player AS id, u.username_user AS username, p.nickname, p.url_img_avatar, p.score, p.level, p.xp
         FROM players p JOIN users u ON u._id_user = p._id_user`
      )
      .all();
    res.json(rows);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// READ player by id
router.get('/players/:id', async (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  if (!Number.isFinite(id) || id <= 0) return res.status(400).json({ error: 'invalid id' });
  try {
    const row = await db
      .prepare(
        `SELECT p._id_player AS id, u.username_user AS username, p.nickname, p.url_img_avatar, p.score, p.level, p.xp
         FROM players p JOIN users u ON u._id_user = p._id_user WHERE p._id_player = ?`
      )
      .get(id);
    if (!row) return res.status(404).json({ error: 'player not found' });
    res.json(row);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// READ player profile (self)
router.get('/me/player', requireAuth, async (req, res) => {
  try {
    const player = await db
      .prepare(
        `SELECT p._id_player AS id, p._id_user AS user_id, p.nickname, p.bio, p.url_img_avatar, p.score, p.level, p.xp, p.created_at
         FROM players p WHERE p._id_user = ?`
      )
      .get(req.auth?.sub);
    if (!player) return res.status(404).json({ error: 'player not found' });
    res.json(player);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// READ player friends (self)
router.get('/me/friends', requireAuth, async (req, res) => {
  try {
    const friends = await db
      .prepare(
        ` SELECT DISTINCT
          pf._id_player AS id,
          u.username_user AS username,
          pf.nickname,
          pf.url_img_avatar,
          pf.score,
          pf.level,
          pf.xp
        FROM friends f
        JOIN players pf ON pf._id_player = CASE
                                            WHEN f.id_friend1 = ? THEN f.id_friend2
                                            ELSE f.id_friend1
                                          END
        JOIN users u ON u._id_user = pf._id_user
        WHERE ? IN (f.id_friend1, f.id_friend2)
        ORDER BY id`
      )
      .all(req.auth?.sub, req.auth?.sub);

    // console.log('req.auth?.sub', req.auth?.sub);
    if (!friends) return res.status(404).json({ error: 'friends not found' });
    res.json(friends);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.get('/me/tutorial/:_id_user', requireAuth, async (req, res) => {
  // Toujours le joueur du jeton (l'id dans l'URL est gardé pour compatibilité)
  const _id_user = req.auth.sub;
  // console.log(_id_user);

  try {
    const player = await db.prepare(`SELECT id, _id_user, starttutorial AS "startTutorial" FROM startTutorial WHERE _id_user = ?`).get(_id_user);
    // Comptes créés avant le tutoriel (ou par le seed) : tutoriel considéré comme vu
    res.json(player ?? { _id_user, startTutorial: 0 });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});
/**
 * Objet attendu : 
 * {
    "_id_user": 1,
    "startTutorial" : 0
  }
 */
router.put('/me/tutorial', requireAuth, async (req, res) => {
  const _id_user = req.auth.sub; // jamais l'id envoyé par le navigateur
  const startTutorial = req.body.startTutorial;
  // console.log('_id_user', _id_user);
  // console.log('startTutorial', startTutorial);

  try {
    const user = await db.prepare('SELECT id FROM startTutorial WHERE _id_user = ?').get(_id_user);
    if (!user) {
      const info = await db.prepare('INSERT INTO startTutorial (_id_user, startTutorial) VALUES (?, ?)').run(_id_user, startTutorial ? 1 : 0);
      return res.json(info);
    }

    const row = await db.prepare(`UPDATE startTutorial SET startTutorial = ? WHERE _id_user = ?;`).run(startTutorial ? 1 : 0, _id_user);
    if (!row) return res.status(404).json({ error: 'player not found' });
    res.json(row);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// READ friend by nickname
router.get('/friends/:nickname', async (req, res) => {
  const nickname = req.params.nickname;
  // console.log(nickname);

  try {
    const row = await db.prepare(`select * from players where nickname = ?`).get(nickname);
    if (!row) return res.status(404).json({ error: 'player not found' });
    res.json(row);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// UPDATE player profile (self)
router.put('/me/player', requireAuth, async (req, res) => {
  // Accept some alias field names for dev ergonomics
  const allowed = ['nickname', 'bio', 'url_img_avatar'];
  const aliasMap = {
    pseudo: 'nickname',
    description: 'bio',
    avatar: 'url_img_avatar',
    avatar_url: 'url_img_avatar',
  };
  const raw = req.body || {};
  const payload = {};
  for (const k of Object.keys(raw)) {
    const mapped = aliasMap[k] || k;
    if (allowed.includes(mapped)) {
      payload[mapped] = raw[k];
    }
  }

  const fieldNames = Object.keys(payload);
  const userId = req.auth?.sub;

  try {
    // Ensure a row exists (INSERT OR IGNORE is idempotent thanks to UNIQUE on _id_user)
    await db.prepare('INSERT OR IGNORE INTO players (_id_user) VALUES (?)').run(userId);

    if (fieldNames.length === 0) {
      // Just return existing (or newly created blank) profile
      const player = await db
        .prepare(
          `SELECT p._id_player AS id, p._id_user AS user_id, p.nickname, p.bio, p.url_img_avatar, p.score, p.level, p.xp, p.created_at
           FROM players p WHERE p._id_user = ?`
        )
        .get(userId);
      const created = player && player.nickname == null && player.bio == null && player.url_img_avatar == null; // heuristic
      return res.status(200).json({ ...player, created });
    }

    // Build dynamic UPDATE only for provided fields
    const setClause = fieldNames.map((f) => `${f} = ?`).join(', ');
    const values = fieldNames.map((f) => payload[f]);
    const info = await db.prepare(`UPDATE players SET ${setClause} WHERE _id_user = ?`).run(...values, userId);

    if (info.changes === 0) {
      // This should be rare (would mean row vanished after INSERT OR IGNORE) => recreate explicitly
      await db.prepare('INSERT INTO players (_id_user) VALUES (?)').run(userId);
      await db.prepare(`UPDATE players SET ${setClause} WHERE _id_user = ?`).run(...values, userId);
    }

    const player = await db
      .prepare(
        `SELECT p._id_player AS id, p._id_user AS user_id, p.nickname, p.bio, p.url_img_avatar, p.score, p.level, p.xp, p.created_at
         FROM players p WHERE p._id_user = ?`
      )
      .get(userId);
    res.json({ ...player, created: false });
  } catch (err) {
    console.error('/me/player upsert error', err);
    return res.status(500).json({ error: err.message });
  }
});

/**
 * Met à jour une ressource en fonction de deux IDs reçus dans le body JSON.
 * Exemple de body attendu :
 * {
 *   "id1": 123,
 *   "id2": 456
 * }
 */
router.post('/friends/add', requireAuth, async (req, res) => {
  const { id1, id2 } = req.body || {};

  // Vérification basique
  if (!Number.isInteger(id1) || !Number.isInteger(id2)) {
    return res.status(400).json({ error: 'id1 et id2 sont obligatoires et doivent être des entiers' });
  }
  // On ne peut lier ou délier que soi-même ; la table veut id_friend1 < id_friend2
  if (id1 !== req.auth.sub && id2 !== req.auth.sub) {
    return res.status(403).json({ error: 'forbidden' });
  }
  const [a, b] = id1 < id2 ? [id1, id2] : [id2, id1];

  try {
    // Exemple de requête SQL : ici on met à jour une table fictive "liens"
    const info = await db.prepare(`INSERT INTO friends (id_friend1, id_friend2) VALUES (?, ?);`).run(a, b);

    if (info.changes === 0) {
      return res.status(404).json({ error: 'Aucune ressource trouvée avec ces IDs' });
    }

    res.json({ success: true, updated: info.changes });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.delete('/friends/delete', requireAuth, async (req, res) => {
  const { id1, id2 } = req.body || {};

  // Vérification basique
  if (!Number.isInteger(id1) || !Number.isInteger(id2)) {
    return res.status(400).json({ error: 'id1 et id2 sont obligatoires et doivent être des entiers' });
  }
  // On ne peut lier ou délier que soi-même ; la table veut id_friend1 < id_friend2
  if (id1 !== req.auth.sub && id2 !== req.auth.sub) {
    return res.status(403).json({ error: 'forbidden' });
  }
  const [a, b] = id1 < id2 ? [id1, id2] : [id2, id1];

  try {
    // Exemple de requête SQL : ici on met à jour une table fictive "liens"
    const info = await db.prepare(`DELETE FROM friends WHERE id_friend1 = ? AND id_friend2 = ?;`).run(a, b);

    if (info.changes === 0) {
      return res.status(404).json({ error: 'Aucune ressource trouvée avec ces IDs' });
    }

    res.json({ success: true, updated: info.changes });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

export default router;
