import { config } from "./config.ts";
import { createKernel, logger } from "@node-project/framework";

import "./routes.ts"; // un import juste pour éxécuter routes.ts une fois


// middlewares globaux : exécutés dans cet ordre pour CHAQUE requête (y compris 404 et 405)
// ordre : logger() → securityHeaders → errorHandler → cors → rateLimit → compression -> bodyParser → router -> controller
export const kernel = createKernel(config, {
  middlewares: [
    logger(), // le plus externe : il mesure toute la chaîne et voit le statut final (activable via LOGGER_ENABLED)
  ],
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