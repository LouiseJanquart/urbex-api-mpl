// Connexion par Face ID / Touch ID (passkeys WebAuthn)
// 1. Une fois connecté avec le mot de passe, le joueur enregistre la passkey de son appareil.
// 2. Ensuite il se connecte d'un geste : le téléphone signe un défi, l'API vérifie la signature
//    avec la clé publique enregistrée et rend un jeton de session (un an).
import { Router } from 'express';
import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} from '@simplewebauthn/server';
import db from '../db/index.js';
import requireAuth, { signToken } from '../middleware/auth.js';
import { WEBAUTHN_RP_NAME, WEBAUTHN_RP_ID, WEBAUTHN_ORIGINS } from '../config/index.js';

const router = Router();

// Tables créées au premier appel si la base en ligne existait déjà avant cette fonctionnalité
let ready = null;
const ensureTables = () => {
  ready ??= db
    .query(
      `CREATE TABLE IF NOT EXISTS passkeys (
        _id_passkey   SERIAL PRIMARY KEY,
        _id_user      INTEGER NOT NULL REFERENCES users(_id_user) ON DELETE CASCADE,
        credential_id TEXT NOT NULL UNIQUE,
        public_key    BYTEA NOT NULL,
        counter       BIGINT NOT NULL DEFAULT 0,
        transports    TEXT,
        device_label  TEXT,
        created_at    TEXT NOT NULL DEFAULT datetime('now'),
        last_used_at  TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_passkeys_user ON passkeys(_id_user);
      CREATE TABLE IF NOT EXISTS webauthn_challenges (
        challenge  TEXT PRIMARY KEY,
        purpose    TEXT NOT NULL CHECK (purpose IN ('register','login')),
        _id_user   INTEGER REFERENCES users(_id_user) ON DELETE CASCADE,
        expires_at TIMESTAMPTZ NOT NULL
      );`,
    )
    .catch((e) => {
      ready = null;
      throw e;
    });
  return ready;
};
router.use('/passkeys', (_req, _res, next) => ensureTables().then(() => next(), next));
router.use('/me/passkeys', (_req, _res, next) => ensureTables().then(() => next(), next));

// Défis en attente : 5 minutes, en base (plusieurs instances sur Netlify)
const saveChallenge = async (challenge, purpose, userId = null) => {
  await db.query(`DELETE FROM webauthn_challenges WHERE expires_at < NOW()`);
  await db.query(
    `INSERT INTO webauthn_challenges (challenge, purpose, _id_user, expires_at)
     VALUES ($1, $2, $3, NOW() + INTERVAL '5 minutes')`,
    [challenge, purpose, userId],
  );
};
// Consomme le défi (usage unique) et dit s'il était valable
const takeChallenge = async (challenge, purpose, userId = null) => {
  const { rows } = await db.query(
    `DELETE FROM webauthn_challenges
     WHERE challenge = $1 AND purpose = $2 AND expires_at >= NOW()
       AND ($3::int IS NULL OR _id_user = $3::int)
     RETURNING challenge`,
    [challenge, purpose, userId],
  );
  return rows.length === 1;
};

// Lit le défi signé par le navigateur (clientDataJSON, en base64url)
const challengeFrom = (response) => {
  try {
    const json = Buffer.from(response?.response?.clientDataJSON || '', 'base64url').toString('utf8');
    return JSON.parse(json).challenge || null;
  } catch {
    return null;
  }
};

const parseTransports = (t) => {
  try {
    return t ? JSON.parse(t) : undefined;
  } catch {
    return undefined;
  }
};

// --- Enregistrer Face ID / Touch ID sur cet appareil (joueur déjà connecté) ---
router.post('/passkeys/register/options', requireAuth, async (req, res) => {
  const user = await db
    .prepare(`SELECT _id_user AS id, username_user, mail_user FROM users WHERE _id_user = ?`)
    .get(req.auth?.sub);
  if (!user) return res.status(404).json({ error: 'user not found' });

  const existing = await db.prepare(`SELECT credential_id, transports FROM passkeys WHERE _id_user = ?`).all(user.id);
  const options = await generateRegistrationOptions({
    rpName: WEBAUTHN_RP_NAME,
    rpID: WEBAUTHN_RP_ID,
    userName: user.mail_user,
    userDisplayName: user.username_user,
    userID: new TextEncoder().encode(String(user.id)),
    attestationType: 'none',
    excludeCredentials: existing.map((p) => ({ id: p.credential_id, transports: parseTransports(p.transports) })),
    authenticatorSelection: {
      residentKey: 'required', // permet la connexion sans taper l'adresse e-mail
      userVerification: 'required', // Face ID, Touch ID ou code de l'appareil
      authenticatorAttachment: 'platform',
    },
  });
  await saveChallenge(options.challenge, 'register', user.id);
  res.json(options);
});

router.post('/passkeys/register/verify', requireAuth, async (req, res) => {
  const userId = req.auth?.sub;
  const response = req.body?.response ?? req.body;
  const challenge = challengeFrom(response);
  if (!challenge || !(await takeChallenge(challenge, 'register', userId))) {
    return res.status(400).json({ error: 'challenge expired' });
  }
  let registrationInfo;
  try {
    const result = await verifyRegistrationResponse({
      response,
      expectedChallenge: challenge,
      expectedOrigin: WEBAUTHN_ORIGINS,
      expectedRPID: WEBAUTHN_RP_ID,
      requireUserVerification: true,
    });
    if (!result.verified || !result.registrationInfo) return res.status(400).json({ error: 'verification failed' });
    registrationInfo = result.registrationInfo;
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }

  const { credential } = registrationInfo;
  try {
    await db
      .prepare(
        `INSERT INTO passkeys (_id_user, credential_id, public_key, counter, transports, device_label)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        userId,
        credential.id,
        Buffer.from(credential.publicKey),
        credential.counter,
        credential.transports ? JSON.stringify(credential.transports) : null,
        typeof req.body?.label === 'string' ? req.body.label.slice(0, 80) : null,
      );
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'passkey already registered' });
    throw err;
  }
  res.status(201).json({ ok: true });
});

// --- Se connecter avec Face ID / Touch ID ---
router.post('/passkeys/login/options', async (_req, res) => {
  const options = await generateAuthenticationOptions({
    rpID: WEBAUTHN_RP_ID,
    userVerification: 'required',
  });
  await saveChallenge(options.challenge, 'login');
  res.json(options);
});

router.post('/passkeys/login/verify', async (req, res) => {
  const response = req.body?.response ?? req.body;
  if (!response?.id) return res.status(400).json({ error: 'response is required' });
  const challenge = challengeFrom(response);
  if (!challenge || !(await takeChallenge(challenge, 'login'))) {
    return res.status(401).json({ error: 'challenge expired' });
  }
  const row = await db
    .prepare(
      `SELECT p._id_passkey, p.credential_id, p.public_key, p.counter, p.transports,
              u._id_user AS id, u.username_user, u.mail_user, u.role_user
       FROM passkeys p JOIN users u ON u._id_user = p._id_user
       WHERE p.credential_id = ?`,
    )
    .get(response.id);
  if (!row) return res.status(401).json({ error: 'unknown passkey' });

  let authenticationInfo;
  try {
    const result = await verifyAuthenticationResponse({
      response,
      expectedChallenge: challenge,
      expectedOrigin: WEBAUTHN_ORIGINS,
      expectedRPID: WEBAUTHN_RP_ID,
      credential: {
        id: row.credential_id,
        publicKey: new Uint8Array(row.public_key),
        counter: Number(row.counter),
        transports: parseTransports(row.transports),
      },
      requireUserVerification: true,
    });
    if (!result.verified) return res.status(401).json({ error: 'verification failed' });
    authenticationInfo = result.authenticationInfo;
  } catch (err) {
    return res.status(401).json({ error: err.message });
  }

  await db
    .prepare(`UPDATE passkeys SET counter = ?, last_used_at = datetime('now') WHERE _id_passkey = ?`)
    .run(authenticationInfo.newCounter, row._id_passkey);

  const { _id_passkey, credential_id, public_key, counter, transports, ...user } = row;
  res.json({ token: signToken(user), ...user });
});

// --- Gérer ses passkeys ---
router.get('/me/passkeys', requireAuth, async (req, res) => {
  const rows = await db
    .prepare(
      `SELECT _id_passkey AS id, device_label, created_at, last_used_at FROM passkeys WHERE _id_user = ? ORDER BY created_at DESC`,
    )
    .all(req.auth?.sub);
  res.json(rows);
});

router.delete('/me/passkeys/:id', requireAuth, async (req, res) => {
  const info = await db
    .prepare(`DELETE FROM passkeys WHERE _id_passkey = ? AND _id_user = ?`)
    .run(Number(req.params.id), req.auth?.sub);
  if (info.changes === 0) return res.status(404).json({ error: 'passkey not found' });
  res.json({ ok: true });
});

export default router;
