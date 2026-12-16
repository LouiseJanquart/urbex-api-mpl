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

// Table créée au besoin pour ne pas devoir réinitialiser une base existante
db.exec(`
  CREATE TABLE IF NOT EXISTS passkeys (
    _id_passkey   INTEGER PRIMARY KEY AUTOINCREMENT,
    _id_user      INTEGER NOT NULL REFERENCES users(_id_user) ON DELETE CASCADE,
    credential_id TEXT NOT NULL UNIQUE,
    public_key    BLOB NOT NULL,
    counter       INTEGER NOT NULL DEFAULT 0,
    transports    TEXT,
    device_label  TEXT,
    created_at    TEXT NOT NULL DEFAULT (datetime('now')),
    last_used_at  TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_passkeys_user ON passkeys(_id_user);
`);

// Défis en attente (5 minutes), gardés en mémoire
const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const registrationChallenges = new Map(); // userId -> { challenge, expires }
const loginChallenges = new Map(); // challenge -> expires

const purgeExpired = () => {
  const now = Date.now();
  for (const [k, v] of registrationChallenges) if (v.expires < now) registrationChallenges.delete(k);
  for (const [k, exp] of loginChallenges) if (exp < now) loginChallenges.delete(k);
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
  try {
    purgeExpired();
    const user = db
      .prepare(`SELECT _id_user AS id, username_user, mail_user FROM users WHERE _id_user = ?`)
      .get(req.auth?.sub);
    if (!user) return res.status(404).json({ error: 'user not found' });

    const existing = db.prepare(`SELECT credential_id, transports FROM passkeys WHERE _id_user = ?`).all(user.id);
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
    registrationChallenges.set(user.id, { challenge: options.challenge, expires: Date.now() + CHALLENGE_TTL_MS });
    res.json(options);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/passkeys/register/verify', requireAuth, async (req, res) => {
  const userId = req.auth?.sub;
  const pending = registrationChallenges.get(userId);
  registrationChallenges.delete(userId);
  if (!pending || pending.expires < Date.now()) return res.status(400).json({ error: 'challenge expired' });
  try {
    const { verified, registrationInfo } = await verifyRegistrationResponse({
      response: req.body?.response ?? req.body,
      expectedChallenge: pending.challenge,
      expectedOrigin: WEBAUTHN_ORIGINS,
      expectedRPID: WEBAUTHN_RP_ID,
      requireUserVerification: true,
    });
    if (!verified || !registrationInfo) return res.status(400).json({ error: 'verification failed' });

    const { credential } = registrationInfo;
    db.prepare(
      `INSERT INTO passkeys (_id_user, credential_id, public_key, counter, transports, device_label)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(
      userId,
      credential.id,
      Buffer.from(credential.publicKey),
      credential.counter,
      credential.transports ? JSON.stringify(credential.transports) : null,
      typeof req.body?.label === 'string' ? req.body.label.slice(0, 80) : null,
    );
    res.status(201).json({ ok: true });
  } catch (err) {
    if (String(err.message || '').toLowerCase().includes('unique')) {
      return res.status(409).json({ error: 'passkey already registered' });
    }
    res.status(400).json({ error: err.message });
  }
});

// --- Se connecter avec Face ID / Touch ID ---
router.post('/passkeys/login/options', async (_req, res) => {
  try {
    purgeExpired();
    const options = await generateAuthenticationOptions({
      rpID: WEBAUTHN_RP_ID,
      userVerification: 'required',
    });
    loginChallenges.set(options.challenge, Date.now() + CHALLENGE_TTL_MS);
    res.json(options);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/passkeys/login/verify', async (req, res) => {
  const response = req.body?.response ?? req.body;
  if (!response?.id) return res.status(400).json({ error: 'response is required' });
  try {
    const row = db
      .prepare(
        `SELECT p._id_passkey, p.credential_id, p.public_key, p.counter, p.transports,
                u._id_user AS id, u.username_user, u.mail_user, u.role_user
         FROM passkeys p JOIN users u ON u._id_user = p._id_user
         WHERE p.credential_id = ?`,
      )
      .get(response.id);
    if (!row) return res.status(401).json({ error: 'unknown passkey' });

    let usedChallenge = null;
    const { verified, authenticationInfo } = await verifyAuthenticationResponse({
      response,
      expectedChallenge: (c) => {
        const exp = loginChallenges.get(c);
        if (!exp || exp < Date.now()) return false;
        usedChallenge = c;
        return true;
      },
      expectedOrigin: WEBAUTHN_ORIGINS,
      expectedRPID: WEBAUTHN_RP_ID,
      credential: {
        id: row.credential_id,
        publicKey: new Uint8Array(row.public_key),
        counter: row.counter,
        transports: parseTransports(row.transports),
      },
      requireUserVerification: true,
    });
    if (usedChallenge) loginChallenges.delete(usedChallenge);
    if (!verified) return res.status(401).json({ error: 'verification failed' });

    db.prepare(`UPDATE passkeys SET counter = ?, last_used_at = datetime('now') WHERE _id_passkey = ?`).run(
      authenticationInfo.newCounter,
      row._id_passkey,
    );

    const { _id_passkey, credential_id, public_key, counter, transports, ...user } = row;
    res.json({ token: signToken(user), ...user });
  } catch (err) {
    res.status(401).json({ error: err.message });
  }
});

// --- Gérer ses passkeys ---
router.get('/me/passkeys', requireAuth, (req, res) => {
  const rows = db
    .prepare(
      `SELECT _id_passkey AS id, device_label, created_at, last_used_at FROM passkeys WHERE _id_user = ? ORDER BY created_at DESC`,
    )
    .all(req.auth?.sub);
  res.json(rows);
});

router.delete('/me/passkeys/:id', requireAuth, (req, res) => {
  const info = db
    .prepare(`DELETE FROM passkeys WHERE _id_passkey = ? AND _id_user = ?`)
    .run(Number(req.params.id), req.auth?.sub);
  if (info.changes === 0) return res.status(404).json({ error: 'passkey not found' });
  res.json({ ok: true });
});

export default router;
