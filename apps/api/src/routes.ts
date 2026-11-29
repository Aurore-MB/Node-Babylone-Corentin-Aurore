import { Router } from "@node-project/framework";
import type { Controller } from "@node-project/framework";


const healthRoute: Controller = () => {
    return {status: 200, body: {status: "ok"}, headers: {}, format: "json"}
}

Router.get("/health", healthRoute); // on crée la route GET /health en donnant la fonction correspondante en tant que Controller.

