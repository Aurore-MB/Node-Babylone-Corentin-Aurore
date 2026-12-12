import { Router, requireRole } from "@node-project/framework";
import type { Controller } from "@node-project/framework";
import { addStep, moveStep } from "./steps.ts";
import { addComment, deleteComment, listComments } from "./comments.ts";
import { createJourney, updateJourney, deleteJourney, listJourneys, showJourney } from "./journeys.ts";
import { login, register, showProfile, updateProfile } from "./auth.ts";
import { listUsers, showAvatar } from "./users.ts";
import { showMetrics } from "./metrics.ts";
import { showStepPhoto, showCover } from "./images.ts";

const healthRoute: Controller = () => {
    return {status: 200, body: {status: "ok"}, headers: {}, format: "json"}
}

Router.get("/health", healthRoute, {version: false});
Router.get("/metrics", showMetrics, {version: false});

Router.group({prefix: "/auth", name: "auth."}, () => {
    Router.post("/register", register, {name: "register"});
    Router.post("/login", login, {name: "login"});
    Router.get("/me", showProfile, {name: "me"});
    Router.patch("/me", updateProfile, {name: "me.update"});
});

Router.get("/users/{userId}/avatar", showAvatar, {name: "users.avatar"});

// 401 si anonyme, 403 si connecté sans le rôle admin
Router.group({prefix: "/admin", name: "admin.", middlewares: [requireRole("admin")]}, () => {
    Router.get("/users", listUsers, {name: "users.list"});
});

Router.get("/journeys", listJourneys, {name: "journeys.list"});
Router.get("/journeys/{journeyId}", showJourney, {name: "journeys.show"});
Router.group({version: "v2"}, () => {
    Router.get("/journeys", listJourneys, {name: "journeys.list"});
    Router.get("/journeys/{journeyId}", showJourney, {name: "journeys.show"});
});

Router.post("/journeys", createJourney, {name: "journeys.create"});
Router.patch("/journeys/{journeyId}", updateJourney, {name: "journeys.update"});
Router.delete("/journeys/{journeyId}", deleteJourney, {name: "journeys.delete"});
Router.get("/journeys/{journeyId}/cover", showCover, {name: "journeys.cover"});
Router.get("/journeys/{journeyId}/steps/{stepId}/photo", showStepPhoto, {name: "steps.photo"});

Router.post("/journeys/{journeyId}/steps", addStep).name("steps.add");
Router.patch("/journeys/{journeyId}/steps/{stepId}/position", moveStep).name("steps.move");

Router.post("/journeys/{journeyId}/comments", addComment, {name: "comments.add"});
Router.get("/journeys/{journeyId}/comments", listComments, {name: "comments.list"});
Router.delete("/journeys/{journeyId}/comments/{commentId}", deleteComment, {name: "comments.delete"});

