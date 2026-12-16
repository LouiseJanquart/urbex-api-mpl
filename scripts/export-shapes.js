// Exporte les contours des communes dans public/communes-shapes.geojson.
// Sur Netlify, ce fichier statique remplace la route /api/communes/shapes.geojson
// (une fonction ne peut pas renvoyer plus de 6 Mo). Coordonnées arrondies à
// 4 décimales (environ 10 m), largement assez pour colorer une commune sur la carte.
// À relancer seulement si la liste des communes change : npm run export:shapes
import fs from "node:fs";
import db from "../db/index.js";

const round = (v) => (Array.isArray(v) ? v.map(round) : Math.round(v * 1e4) / 1e4);

const rows = await db
  .prepare(
    `SELECT c._id_commune AS id, c.name_fr, c.name_nl, c.name_de, cs.geo_shape_geojson
     FROM commune_shapes cs JOIN communes c ON c._id_commune = cs._id_commune
     ORDER BY c._id_commune ASC`
  )
  .all();
const features = [];
for (const r of rows) {
  if (!r.geo_shape_geojson) continue;
  try {
    const g = JSON.parse(r.geo_shape_geojson);
    features.push({
      type: "Feature",
      geometry: { ...g, coordinates: round(g.coordinates) },
      properties: { id: r.id, name_fr: r.name_fr, name_nl: r.name_nl, name_de: r.name_de },
    });
  } catch {
    /* géométrie invalide ignorée */
  }
}
fs.mkdirSync("public", { recursive: true });
fs.writeFileSync("public/communes-shapes.geojson", JSON.stringify({ type: "FeatureCollection", features }));
console.log(`${features.length} communes exportées`);
await db.pool.end();
