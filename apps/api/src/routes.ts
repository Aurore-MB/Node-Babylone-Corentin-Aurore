import { Router } from "@node-project/framework";
import type { Controller } from "@node-project/framework";
import { addStep, moveStep } from "./steps.ts";
import { addComment, deleteComment, listComments } from "./comments.ts";
import { listJourneys, showJourney } from "./journeys.ts";

const healthRoute: Controller = () => {
    return {status: 200, body: {status: "ok"}, headers: {}, format: "json"}
}

Router.get("/health", healthRoute, {version: false});

Router.get("/journeys", listJourneys, {name: "journeys.list"});
Router.get("/journeys/{journeyId}", showJourney, {name: "journeys.show"});
Router.group({version: "v2"}, () => {
    Router.get("/journeys", listJourneys, {name: "journeys.list"});
    Router.get("/journeys/{journeyId}", showJourney, {name: "journeys.show"});
});

Router.post("/journeys/{journeyId}/steps", addStep, {name: "steps.add"});
Router.patch("/journeys/{journeyId}/steps/{stepId}/position", moveStep, {name: "steps.move"});

Router.post("/journeys/{journeyId}/comments", addComment, {name: "comments.add"});
Router.get("/journeys/{journeyId}/comments", listComments, {name: "comments.list"});
Router.delete("/journeys/{journeyId}/comments/{commentId}", deleteComment, {name: "comments.delete"});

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