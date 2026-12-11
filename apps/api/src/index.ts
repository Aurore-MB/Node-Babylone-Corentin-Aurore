import { config } from "./config.ts";
import { compression, createKernel, errorHandler, logger, rateLimit, securityHeaders } from "@node-project/framework";

import "./routes.ts"; // un import juste pour éxécuter routes.ts une fois

const limiter = rateLimit();

// middlewares globaux : exécutés dans cet ordre pour CHAQUE requête (y compris 404 et 405)
// ordre : logger() → securityHeaders → errorHandler → cors → rateLimit → compression -> bodyParser → router -> controller
export const kernel = createKernel(config, {
  middlewares: [
    logger(), // le plus externe : il mesure toute la chaîne et voit le statut final (activable via LOGGER_ENABLED)
    securityHeaders(), // les réponses d'erreur reçoivent aussi les en-têtes
    errorHandler(), // format unique (500 générique si erreur interne)
    limiter.middleware, // limite par IP (RATE_LIMIT_MAX requêtes par RATE_LIMIT_WINDOW_MS)
    compression(), // config la taille minimale de compression (COMPRESSION_ENABLED, COMPRESSION_THRESHOLD)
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