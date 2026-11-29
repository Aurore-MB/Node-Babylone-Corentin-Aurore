import { config } from "./config.ts";
import { createKernel } from "@node-project/framework";

import "./routes.ts"; // un import juste pour éxécuter routes.ts une fois


export const kernel = createKernel(config);

try {
  await kernel.start();
} catch (error: unknown) {
  if (error instanceof Error) {
    console.error(error.message);
  }
  console.error(String(error));
  process.exitCode = 1;
}