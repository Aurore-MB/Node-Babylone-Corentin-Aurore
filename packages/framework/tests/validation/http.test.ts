import {describe, it, expect, beforeEach, afterEach} from "vitest";

import http from "node:http";

import { v, Router, errorHandler } from "@node-project/framework";

import { createRequestHandler } from "../../src/kernel.ts";

import { fakeDb, makeTestConfig } from "../helpers/fake-context.ts";

const journeySchema = v.object({
    title: v.string().min(3),
    position: v.number().integer().positive(),

    visibility: v.enumeration([
        "public",
        "private"
    ]).default("private")
});

async function sendRequest(input: unknown) {

    Router.post("/validation-test", (ctx) => {

        const data = journeySchema.parse(ctx.body);

        return {
            status: 201,
            body: data,
            headers: {},
            format: "json"
        };
    });

    const server = http.createServer(
        createRequestHandler(makeTestConfig(), fakeDb, [
            errorHandler(),

            async (ctx, next) => {
                ctx.body = input;
                await next();
            }
        ])
    );

    try {
        await new Promise<void>((resolve, reject) => {
            server.once("error", reject);
            server.listen(0, "127.0.0.1", resolve);
        });

        const address = server.address();

        if (address === null || typeof address === "string") {
            throw new Error("Invalid server address");
        }

        const response = await fetch(
            `http://127.0.0.1:${address.port}/v1/validation-test`,
            {
                method: "POST"
            }
        );

        const body: unknown = await response.json();

        return {
            status: response.status,
            contentType: response.headers.get("content-type"),
            body
        };

    } finally {
        await new Promise<void>((resolve, reject) => {
            server.close((error) => {
                if (error) {
                    reject(error);
                } else {
                    resolve();
                }
            });
        });
    }
}

describe("Validation HTTP integration", () => {

    beforeEach(() => {
        Router.clear();
    });

    afterEach(() => {
        Router.clear();
    });

    it("should return HTTP 201 for valid data", async () => {

        const response = await sendRequest({
            title: "Voyage à Paris",
            position: 1
        });

        expect(response.status).toBe(201);

        expect(response.body).toEqual({
            title: "Voyage à Paris",
            position: 1,
            visibility: "private"
        });
    });

    it("should return HTTP 422 for invalid data", async () => {

        const response = await sendRequest({
            title: 123,
            position: -1
        });

        expect(response.status).toBe(422);

        expect(response.contentType)
            .toContain("application/json");

        expect(response.body).toEqual({
            error: {
                status: 422,
                message: "Validation failed",
                code: "VALIDATION_ERROR",
                details: [
                    {
                        field: "body.title",
                        message: "Expected a string",
                        code: "INVALID_TYPE"
                    },
                    {
                        field: "body.position",
                        message: "Expected a positive number",
                        code: "NOT_POSITIVE"
                    }
                ]
            }
        });
    });

    it("should remove unauthorized fields from HTTP responses", async () => {

        const response = await sendRequest({
            title: "Voyage à Paris",
            position: 1,
            role: "admin",
            authorId: 999,
            id: 50
        });

        expect(response.status).toBe(201);

        expect(response.body).toEqual({
            title: "Voyage à Paris",
            position: 1,
            visibility: "private"
        });
    });

    it("should reject missing request data", async () => {

        const response = await sendRequest(undefined);

        expect(response.status).toBe(422);

        expect(response.body).toEqual({
            error: {
                status: 422,
                message: "Validation failed",
                code: "VALIDATION_ERROR",
                details: [{
                    field: "body",
                    message: "Expected an object",
                    code: "INVALID_TYPE"
                }]
            }
        });
    });
});