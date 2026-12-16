import { Router } from 'express';
import db from '../db/index.js';
import bcrypt from 'bcryptjs';
import { BCRYPT_SALT_ROUNDS } from '../config/index.js';
import { signToken } from '../middleware/auth.js';
import requireAuth from '../middleware/auth.js';
import { isAdmin } from '../middleware/rbac.js';
const router = Router();

// LOGIN
router.post('/login', async (req, res) => {
  const { mail_user, password_user } = req.body || {};
  if (!mail_user || !password_user) {
    return res.status(400).json({ error: 'mail_user and password_user are required' });
  }
  try {
    const row = await db.prepare(`SELECT _id_user AS id, username_user, mail_user, role_user, password_user FROM users WHERE mail_user = ?`).get(mail_user);
    if (!row) return res.status(401).json('bad login or password');
    // Support hashed passwords (preferred) with a legacy plaintext fallback
    let ok = false;
    try {
      ok = bcrypt.compareSync(password_user, row.password_user);
    } catch (_) {
      ok = false;
    }
    if (!ok) {
      // legacy fallback: if DB still has plaintext passwords
      ok = row.password_user === password_user;
    }
    if (!ok) return res.status(401).json('bad login or password');

    const token = signToken(row);

    const { password_user: _pw, ...user } = row;
    // Back-compat: flatten user fields and add token at top-level
    res.status(200).json({ token, ...user });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// REGISTER
router.post(`/register`, async (req, res) => {
  const { username_user, mail_user, password_user } = req.body || {};
  if (!username_user || !mail_user || !password_user) {
    return res.status(400).json({ error: 'username_user, mail_user, password_user are required' });
  }
  try {
    const exists = await db.prepare('SELECT 1 FROM users WHERE mail_user = ?').get(mail_user);
    if (exists) return res.status(409).json({ error: 'mail already used' });

    const hash = bcrypt.hashSync(password_user, BCRYPT_SALT_ROUNDS);
    const stmt = await db.prepare(`INSERT INTO users (username_user, password_user, mail_user, role_user) VALUES (?, ?, ?, ?)`);
    const info = await stmt.run(username_user, hash, mail_user, 'player');

    // Create default player profile for this user (nickname defaults to username)
    await db.prepare(`INSERT INTO players (_id_user, nickname, bio, url_img_avatar, score, level, xp) VALUES (?, ?, ?, ?, ?, ?, ?)`).run(Number(info.lastInsertRowid), username_user, null, null, 0, 1, 0);

    const user = {
      id: Number(info.lastInsertRowid),
      username_user,
      mail_user,
      role_user: 'player',
    };

    const token = signToken(user);

    await db.prepare(`INSERT INTO startTutorial (_id_user, startTutorial) VALUES (?, 1)`).run(Number(info.lastInsertRowid));

    // Back-compat response: flatten user fields and add token
    res.status(201).json({ token, ...user });
  } catch (err) {
    // Unique constraint fallback
    if (
      String(err.message || '')
        .toLowerCase()
        .includes('unique')
    ) {
      return res.status(409).json({ error: 'username or mail already used' });
    }
    return res.status(500).json({ error: err.message });
  }
});

// REFRESH : renouvelle le jeton à chaque ouverture de l'app (la session court un an après la dernière visite)
router.post('/refresh', requireAuth, async (req, res) => {
  try {
    const user = await db.prepare(`SELECT _id_user AS id, mail_user FROM users WHERE _id_user = ?`).get(req.auth?.sub);
    if (!user) return res.status(401).json({ error: 'user not found' });
    res.json({ token: signToken(user) });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// READ all users (admin)
router.get('/users', requireAuth, async (req, res) => {
  if (!await isAdmin(req.auth?.sub)) return res.status(403).json({ error: 'forbidden' });
  try {
    const rows = await db.prepare(`SELECT _id_user AS id, username_user, mail_user, role_user FROM users`).all();
    res.json(rows);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// READ user (admin or self)
router.get('/users/:id', requireAuth, async (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  if (!Number.isFinite(id) || id <= 0) {
    return res.status(400).json({ error: 'invalid id' });
  }
  try {
    // Only allow if admin or requesting own profile
    const requesterId = req.auth?.sub;
    const admin = await isAdmin(requesterId);
    if (!admin && requesterId !== id) {
      return res.status(403).json({ error: 'forbidden' });
    }
    const row = await db.prepare(`SELECT _id_user AS id, username_user, mail_user, role_user FROM users WHERE _id_user = ?`).get(id);
    if (!row) return res.status(404).json({ error: 'user not found' });
    res.json(row);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// READ user (self)
router.get('/me', requireAuth, async (req, res) => {
  try {
    const user = await db.prepare(`SELECT _id_user AS id, username_user, mail_user, role_user FROM users WHERE _id_user = ?`).get(req.auth?.sub);
    if (!user) return res.status(404).json({ error: 'user not found' });
    res.json(user);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// UPDATE user role (admin)
router.put('/users/:id/role', requireAuth, async (req, res) => {
  if (!await isAdmin(req.auth?.sub)) return res.status(403).json({ error: 'forbidden' });
  const id = Number.parseInt(req.params.id, 10);
  const { role_user } = req.body || {};
  if (!Number.isFinite(id) || id <= 0) return res.status(400).json({ error: 'invalid id' });
  const allowed = new Set(['player', 'scenarist', 'admin']);
  if (!allowed.has(role_user)) return res.status(400).json({ error: 'invalid role' });
  try {
    const info = await db.prepare(`UPDATE users SET role_user = ? WHERE _id_user = ?`).run(role_user, id);
    if (info.changes === 0) return res.status(404).json({ error: 'user not found' });
    const user = await db.prepare(`SELECT _id_user AS id, username_user, mail_user, role_user FROM users WHERE _id_user = ?`).get(id);
    res.json(user);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

export default router;
