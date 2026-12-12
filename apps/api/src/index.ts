import { config } from "./config.ts";
import { authenticate, bodyParser, compression, cors, createKernel, errorHandler, logger, rateLimit, securityHeaders } from "@node-project/framework";
import { stats } from "./metrics.ts";

import "./routes.ts"; // un import juste pour éxécuter routes.ts une fois

const limiter = rateLimit();

// middlewares globaux : exécutés dans cet ordre pour CHAQUE requête (y compris 404 et 405)
// ordre : metrics → logger() → securityHeaders → cors → errorHandler → rateLimit → compression → authenticate → bodyParser → router → controller
export const kernel = createKernel(config, {
  middlewares: [
    stats.middleware, // compte toutes les réponses finales (compressées, 429...)
    logger(), // le plus externe : il mesure toute la chaîne et voit le statut final (activable via LOGGER_ENABLED)
    securityHeaders(), // les réponses d'erreur reçoivent aussi les en-têtes
    cors(), // avant errorHandler : les erreurs reçoivent aussi les en-têtes CORS (CORS_ENABLED, CORS_ORIGINS)
    errorHandler(), // format unique (500 générique si erreur interne)
    limiter.middleware, // limite par IP (RATE_LIMIT_MAX requêtes par RATE_LIMIT_WINDOW_MS)
    compression(), // config la taille minimale de compression (COMPRESSION_ENABLED, COMPRESSION_THRESHOLD)
    authenticate({ optional: true }), // remplit ctx.user si jeton présent (401 si invalide)
    bodyParser(), // corps JSON → ctx.body, limité à MAX_BODY_SIZE
  ],
  onStop: [limiter.close], // annule les minuteurs du rate limit à l'arrêt
});

try {
  await kernel.start();
} catch (error: unknown) {
  if (error instanceof Error) {
    console.error(error.message);
  }
  console.error(String(error));
  process.exitCode = 1;
}