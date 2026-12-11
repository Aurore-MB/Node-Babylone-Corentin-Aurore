import { Router } from "@node-project/framework";
import type { Controller } from "@node-project/framework";
import { addStep, moveStep } from "./steps.ts";

const healthRoute: Controller = () => {
    return {status: 200, body: {status: "ok"}, headers: {}, format: "json"}
}

Router.get("/health", healthRoute, {version: false});

Router.post("/journeys/{journeyId}/steps", addStep, {name: "steps.add"});
Router.patch("/journeys/{journeyId}/steps/{stepId}/position", moveStep, {name: "steps.move"});

const pingV1: Controller = (context) => {
    return { status: 200, body: { pong: true, version: context.apiVersion }, headers: {}, format: "json" };
};

const pingV2: Controller = (context) => {
    return {
        status: 200,
        body: {pong:true, version: context.apiVersion, serverTime: new Date().toISOString()},
        headers: {},
        format: "json",
    };
};

Router.get("/ping", pingV1);
Router.get("/ping", pingV2, {version: "v2"});