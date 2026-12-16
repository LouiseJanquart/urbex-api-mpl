-- Schéma PostgreSQL de l'API Urbex (version en ligne, Neon).
-- Traduit de db/schema.sql (SQLite) : mêmes tables, mêmes colonnes.
-- Différences principales :
--   INTEGER PRIMARY KEY AUTOINCREMENT -> SERIAL PRIMARY KEY
--   REAL -> DOUBLE PRECISION
--   datetime('now') -> fonction datetime() ci-dessous, qui renvoie le même format texte
--   json_object / json_group_array -> json_build_object / json_agg (vue du back office)
-- Attention : ce script efface toutes les données (DROP … CASCADE).

DROP VIEW IF EXISTS v_scenarios_full_json;
DROP TABLE IF EXISTS blocks, mission_dependencies, mission_progress, missions,
  scenario_communes, scenario_progress, players, commune_shapes, communes,
  scenarios, starttutorial, friends, passkeys, webauthn_challenges, users CASCADE;

-- Même format que datetime('now') de SQLite : '2026-12-09 19:37:29' (UTC)
CREATE OR REPLACE FUNCTION datetime(text) RETURNS text AS $$
  SELECT to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD HH24:MI:SS')
$$ LANGUAGE sql STABLE;

CREATE TABLE users (
  _id_user       SERIAL PRIMARY KEY,
  username_user  TEXT NOT NULL UNIQUE,
  password_user  TEXT NOT NULL,
  mail_user      TEXT NOT NULL UNIQUE,
  role_user      TEXT NOT NULL DEFAULT 'player' CHECK (role_user IN ('player','scenarist','admin'))
);

CREATE TABLE scenarios (
  _id_scenario   SERIAL PRIMARY KEY,
  title_scenario TEXT NOT NULL,
  is_published   INTEGER NOT NULL DEFAULT 0, -- 0 brouillon / 1 publié
  created_at     TEXT NOT NULL DEFAULT datetime('now'),
  updated_at     TEXT NOT NULL DEFAULT datetime('now'),
  created_by     INTEGER REFERENCES users(_id_user) ON DELETE SET NULL
);

CREATE TABLE communes (
  _id_commune    SERIAL PRIMARY KEY,
  name_fr        TEXT,
  name_nl        TEXT,
  name_de        TEXT,
  geo_point_lat  DOUBLE PRECISION,
  geo_point_lon  DOUBLE PRECISION,
  postal_codes   TEXT
);

CREATE TABLE commune_shapes (
  _id_commune       INTEGER PRIMARY KEY REFERENCES communes(_id_commune) ON DELETE CASCADE,
  geo_shape_geojson TEXT
);

CREATE TABLE missions (
  _id_mission       SERIAL PRIMARY KEY,
  _id_scenario      INTEGER NOT NULL REFERENCES scenarios(_id_scenario) ON DELETE CASCADE,
  position_mission  INTEGER NOT NULL DEFAULT 1,
  title_mission     TEXT NOT NULL,
  latitude          DOUBLE PRECISION NOT NULL,
  longitude         DOUBLE PRECISION NOT NULL,
  riddle_text       TEXT NOT NULL,
  answer_word       TEXT NOT NULL
);

CREATE TABLE mission_dependencies (
  _id_mission          INTEGER NOT NULL REFERENCES missions(_id_mission) ON DELETE CASCADE,
  _id_mission_required INTEGER NOT NULL REFERENCES missions(_id_mission) ON DELETE CASCADE,
  PRIMARY KEY (_id_mission, _id_mission_required),
  CHECK (_id_mission <> _id_mission_required)
);

CREATE TABLE mission_progress (
  _id_user     INTEGER NOT NULL REFERENCES users(_id_user) ON DELETE CASCADE,
  _id_mission  INTEGER NOT NULL REFERENCES missions(_id_mission) ON DELETE CASCADE,
  completed_at TEXT NOT NULL DEFAULT datetime('now'),
  PRIMARY KEY (_id_user, _id_mission)
);

CREATE TABLE players (
  _id_player     SERIAL PRIMARY KEY,
  _id_user       INTEGER NOT NULL UNIQUE REFERENCES users(_id_user) ON DELETE CASCADE,
  nickname       TEXT,
  bio            TEXT,
  url_img_avatar TEXT,
  score          INTEGER NOT NULL DEFAULT 0,
  level          INTEGER NOT NULL DEFAULT 1,
  xp             INTEGER NOT NULL DEFAULT 0,
  created_at     TEXT NOT NULL DEFAULT datetime('now')
);

CREATE TABLE blocks (
  _id_block      SERIAL PRIMARY KEY,
  owner_type     TEXT NOT NULL,
  _id_scenario   INTEGER REFERENCES scenarios(_id_scenario) ON DELETE CASCADE,
  _id_mission    INTEGER REFERENCES missions(_id_mission) ON DELETE CASCADE,
  position_block INTEGER NOT NULL DEFAULT 1,
  type_block     TEXT NOT NULL,        -- 'text' | 'image' | 'video' | 'audio'
  content_text   TEXT,
  url_media      TEXT,
  caption        TEXT,
  CHECK (owner_type IN ('scenario_intro','mission','scenario_outro')),
  CHECK (
    (owner_type = 'scenario_intro' AND _id_scenario IS NOT NULL AND _id_mission IS NULL) OR
    (owner_type = 'scenario_outro' AND _id_scenario IS NOT NULL AND _id_mission IS NULL) OR
    (owner_type = 'mission'        AND _id_mission  IS NOT NULL AND _id_scenario IS NULL)
  )
);

CREATE TABLE scenario_communes (
  _id_scenario INTEGER NOT NULL REFERENCES scenarios(_id_scenario) ON DELETE CASCADE,
  _id_commune  INTEGER NOT NULL REFERENCES communes(_id_commune) ON DELETE CASCADE,
  PRIMARY KEY (_id_scenario, _id_commune)
);

CREATE TABLE scenario_progress (
  _id_user            INTEGER NOT NULL REFERENCES users(_id_user) ON DELETE CASCADE,
  _id_scenario        INTEGER NOT NULL REFERENCES scenarios(_id_scenario) ON DELETE CASCADE,
  status              TEXT NOT NULL DEFAULT 'not_started' CHECK (status IN ('not_started','started','completed')),
  bookmarked          INTEGER NOT NULL DEFAULT 1,
  started_at          TEXT,
  completed_at        TEXT,
  last_interaction_at TEXT NOT NULL DEFAULT datetime('now'),
  PRIMARY KEY (_id_user, _id_scenario)
);

CREATE TABLE friends (
  _id_friends  SERIAL PRIMARY KEY,
  id_friend1   INTEGER NOT NULL,
  id_friend2   INTEGER NOT NULL,
  CHECK (id_friend1 < id_friend2),
  UNIQUE (id_friend1, id_friend2)
);

-- Tutoriel : 1 = à montrer au joueur, 0 = déjà vu (créé à l'inscription).
-- Postgres met les noms sans guillemets en minuscules : la table s'appelle
-- starttutorial, les requêtes "startTutorial" la trouvent quand même.
CREATE TABLE startTutorial (
  id             SERIAL PRIMARY KEY,
  _id_user       INTEGER NOT NULL REFERENCES users(_id_user) ON DELETE CASCADE,
  startTutorial  INTEGER NOT NULL DEFAULT 0 CHECK (startTutorial IN (0, 1))
);

CREATE INDEX idx_blocks_mission  ON blocks(_id_mission, position_block);
CREATE INDEX idx_blocks_scenario ON blocks(_id_scenario, owner_type, position_block);
CREATE INDEX idx_communes_name_fr ON communes(name_fr);
CREATE INDEX idx_mission_dependencies_required ON mission_dependencies(_id_mission_required);
CREATE INDEX idx_mission_progress_mission ON mission_progress(_id_mission);
CREATE INDEX idx_missions_scenario ON missions(_id_scenario, position_mission);
CREATE INDEX idx_scenario_communes_commune ON scenario_communes(_id_commune);
CREATE INDEX idx_scenario_progress_scenario ON scenario_progress(_id_scenario);
CREATE INDEX idx_scenarios_creator ON scenarios(created_by);
CREATE INDEX idx_scenarios_published ON scenarios(is_published);

-- Vue utilisée par le back office (GET /scenarios/:id/fullVue)
CREATE VIEW v_scenarios_full_json AS
SELECT
  s._id_scenario,
  s.title_scenario,
  s.is_published,
  s.created_at,
  s.updated_at,
  s.created_by,
  json_build_object(
    '_id_user', u._id_user,
    'username_user', u.username_user,
    'mail_user', u.mail_user,
    'role_user', u.role_user
  ) AS creator,
  COALESCE((
    SELECT json_agg(json_build_object(
      '_id_commune', c._id_commune,
      'name_fr', c.name_fr,
      'name_nl', c.name_nl,
      'name_de', c.name_de,
      'geo_point_lat', c.geo_point_lat,
      'geo_point_lon', c.geo_point_lon,
      'postal_codes', c.postal_codes
    ) ORDER BY c.name_fr, c._id_commune)
    FROM scenario_communes sc
    JOIN communes c ON c._id_commune = sc._id_commune
    WHERE sc._id_scenario = s._id_scenario
  ), '[]'::json) AS communes,
  COALESCE((
    SELECT json_agg(json_build_object(
      '_id_block', b._id_block,
      'position_block', b.position_block,
      'type_block', b.type_block,
      'content_text', b.content_text,
      'url_media', b.url_media,
      'caption', b.caption
    ) ORDER BY b.position_block, b._id_block)
    FROM blocks b
    WHERE b.owner_type = 'scenario_intro' AND b._id_scenario = s._id_scenario
  ), '[]'::json) AS intro_blocks,
  COALESCE((
    SELECT json_agg(json_build_object(
      '_id_mission', m._id_mission,
      '_id_scenario', m._id_scenario,
      'position_mission', m.position_mission,
      'title_mission', m.title_mission,
      'latitude', m.latitude,
      'longitude', m.longitude,
      'riddle_text', m.riddle_text,
      'answer_word', m.answer_word,
      'blocks', COALESCE((
        SELECT json_agg(json_build_object(
          '_id_block', b2._id_block,
          'position_block', b2.position_block,
          'type_block', b2.type_block,
          'content_text', b2.content_text,
          'url_media', b2.url_media,
          'caption', b2.caption
        ) ORDER BY b2.position_block, b2._id_block)
        FROM blocks b2
        WHERE b2.owner_type = 'mission' AND b2._id_mission = m._id_mission
      ), '[]'::json),
      'prerequisites', COALESCE((
        SELECT json_agg(json_build_object(
          '_id_mission_required', d._id_mission_required,
          'title_mission_required', mr.title_mission,
          'position_mission_required', mr.position_mission
        ) ORDER BY mr.position_mission, mr._id_mission)
        FROM mission_dependencies d
        JOIN missions mr ON mr._id_mission = d._id_mission_required
        WHERE d._id_mission = m._id_mission
      ), '[]'::json)
    ) ORDER BY m.position_mission, m._id_mission)
    FROM missions m
    WHERE m._id_scenario = s._id_scenario
  ), '[]'::json) AS missions,
  COALESCE((
    SELECT json_agg(json_build_object(
      '_id_block', b._id_block,
      'position_block', b.position_block,
      'type_block', b.type_block,
      'content_text', b.content_text,
      'url_media', b.url_media,
      'caption', b.caption
    ) ORDER BY b.position_block, b._id_block)
    FROM blocks b
    WHERE b.owner_type = 'scenario_outro' AND b._id_scenario = s._id_scenario
  ), '[]'::json) AS outro_blocks
FROM scenarios s
LEFT JOIN users u ON u._id_user = s.created_by;;

-- Connexion Face ID / Touch ID (passkeys WebAuthn). Aussi créées au besoin par
-- controllers/passkeys.routes.js, pour une base déjà en ligne.
CREATE TABLE passkeys (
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
CREATE INDEX idx_passkeys_user ON passkeys(_id_user);

-- Défis WebAuthn en attente (5 min). En base et pas en mémoire : sur Netlify,
-- la demande et la vérification peuvent tomber sur deux instances différentes.
CREATE TABLE webauthn_challenges (
  challenge  TEXT PRIMARY KEY,
  purpose    TEXT NOT NULL CHECK (purpose IN ('register','login')),
  _id_user   INTEGER REFERENCES users(_id_user) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL
);
