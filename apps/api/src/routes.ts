import { Router } from "@node-project/framework";
import type { Controller } from "@node-project/framework";


const healthRoute: Controller = () => {
    return {status: 200, body: {status: "ok"}, headers: {}, format: "json"}
}


// on crée la route GET /health en donnant la fonction correspondante en tant que Controller.
// Cette route n'a pas de version (notemment pour ne pas avoir à changer le healthcheck de Docker)
Router.get("/health", healthRoute, {version: false});




// ROUTES DE TEST A RETIRER PLUS TARD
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