import { metrics } from "@node-project/framework";
import type { Controller } from "@node-project/framework";

// compteurs de toutes les requêtes (branché en 1er middleware dans index.ts)
export const stats = metrics();

// GET /metrics : nb de requêtes, statuts, 429 (rate limit), réponses compressées, durées moyenne/max
export const showMetrics: Controller = () => {
    return { status: 200, body: stats.snapshot(), headers: {}, format: "json" };
};
