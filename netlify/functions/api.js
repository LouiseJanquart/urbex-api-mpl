// L'API Express tourne sur Netlify comme une fonction : /api/* arrive ici.
import serverless from "serverless-http";
import app from "../../app.js";

export const handler = serverless(app);
