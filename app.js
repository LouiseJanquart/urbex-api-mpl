import express from "express";
import cors from "cors";
import compression from "compression";

import usersRoutes from "./controllers/users.routes.js";
import scenariosRoutes from "./controllers/scenarios.routes.js";
import missionsRoutes from "./controllers/missions.routes.js";
import blocksRoutes from "./controllers/blocks.routes.js";
import docsRoutes, {
  routes as documentedRoutes,
} from "./controllers/docs.routes.js";
import playersRoutes from "./controllers/players.routes.js";
import communesRoutes from "./controllers/communes.routes.js";
import progressRoutes from "./controllers/progress.routes.js";
import missionDependenciesRoutes from "./controllers/missionDependencies.routes.js";
import passkeysRoutes from "./controllers/passkeys.routes.js";

const app = express();
// Sur Netlify, la fonction reçoit parfois le chemin /.netlify/functions/api/… :
// on le ramène à /api/… pour que les routes restent les mêmes qu'en local.
app.use((req, _res, next) => {
  if (req.url.startsWith("/.netlify/functions/api")) {
    req.url = "/api" + req.url.slice("/.netlify/functions/api".length) || "/";
  }
  next();
});
// Response compression (gzip) for faster GeoJSON / JSON transfer
// En local seulement : sur Netlify, le CDN compresse déjà les réponses
if (!process.env.AWS_LAMBDA_FUNCTION_NAME && !process.env.NETLIFY) {
  app.use(compression({ threshold: 1024 }));
}
const START_TIME = new Date().toISOString();
const BUILD_INFO = { started_at: START_TIME };
// serverless-http (Netlify) donne déjà le corps en Buffer dans req.body,
// que express.json() ignore : on le décode nous-mêmes dans ce cas.
app.use((req, _res, next) => {
  if (Buffer.isBuffer(req.body)) {
    const raw = req.body.toString("utf8");
    try {
      req.body = raw ? JSON.parse(raw) : {};
    } catch {
      req.body = {};
    }
    req._body = true;
  }
  next();
});
app.use(express.json());
app.use(
  cors({
    origin: "*",
    methods: ["GET", "POST", "PUT", "DELETE"],
    allowedHeaders: ["Content-Type", "Authorization"],
  })
);
// Health (unique)
app.get("/health", (_req, res) => res.json({ ok: true, ...BUILD_INFO }));

app.use("/api/", usersRoutes);
app.use("/api/", scenariosRoutes);
app.use("/api/", missionsRoutes);
app.use("/api/", blocksRoutes);
app.use("/api/", docsRoutes);
app.use("/api/", playersRoutes);
app.use("/api/", communesRoutes);
app.use("/api/", progressRoutes);
app.use("/api/", missionDependenciesRoutes);
app.use("/api/", passkeysRoutes);

// Root: show API documentation summary instead of login form (frontend not served here)
app.get("/", (_req, res) => {
  res.status(200).json({ name: "Urbex API", routes: documentedRoutes });
});

// Erreurs non rattrapées dans une route (Express 5 attrape les promesses rejetées)
app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: err.message || "server error" });
});

export default app;
