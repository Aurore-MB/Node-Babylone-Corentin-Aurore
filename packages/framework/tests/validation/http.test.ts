import http from "node:http";
import { beforeEach, describe, expect, expectTypeOf, it } from "vitest";
import { errorHandler, HttpError, Router, Schema, v, ValidationError } from "@node-project/framework";
import type { InferSchema } from "@node-project/framework";
import { createRequestHandler } from "../../src/kernel.ts";
import { fakeDb, makeTestConfig } from "../helpers/fake-context.ts";

describe("Validation public API", () => {
    it("should expose all validators", () => {
        expect(Object.keys(v)).toEqual(["string", "number", "boolean", "enumeration", "array", "object"]);
        expect(Object.values(v).every((validator) => typeof validator === "function")).toBe(true);
    });

    it("should protect the public validation object", () => {
        expect(Object.isFrozen(v)).toBe(true);
    });

    it("should expose the base Schema class", () => {
        expect(v.string()).toBeInstanceOf(Schema);
    });

    it("should validate a complete journey", () => {
        const schema = v.object({
            title: v.string().min(3).max(100),
            summary: v.string().max(500),
            visibility: v.enumeration(["public", "private"]).default("private"),
            tags: v.array(v.string()).optional()
        });
        const result = schema.parse({ title: "Voyage à Paris", summary: "Mes vacances", tags: ["France", "Paris"], authorId: 999 });

        expect(result).toEqual({ title: "Voyage à Paris", summary: "Mes vacances", visibility: "private", tags: ["France", "Paris"] });
    });

    it("should validate nested journey steps", () => {
        const schema = v.object({ title: v.string(), steps: v.array(v.object({ title: v.string(), position: v.number().integer().positive() })) });
        const journey = { title: "Mon voyage", steps: [{ title: "Paris", position: 1 }] };

        expect(schema.parse(journey)).toEqual(journey);
    });

    it("should expose the validation error", () => {
        expect(() => v.string().parse(123)).toThrow(ValidationError);
        expect(() => v.string().parse(123)).toThrow(HttpError);
    });

    it("should return HTTP 422 validation details", () => {
        const schema = v.object({ title: v.string(), position: v.number() });

        expect(() => schema.parse({ title: 123, position: "first" })).toThrow(expect.objectContaining({
            status: 422,
            code: "VALIDATION_ERROR",
            details: [
                { field: "body.title", message: "Expected a string", code: "INVALID_TYPE" },
                { field: "body.position", message: "Expected a finite number", code: "INVALID_TYPE" }
            ]
        }));
    });

    it("should infer precise output types", () => {
        const schema = v.object({
            title: v.string(),
            position: v.number(),
            visibility: v.enumeration(["public", "private"]),
            active: v.boolean(),
            tags: v.array(v.string()).optional()
        });
        const result: InferSchema<typeof schema> = schema.parse({ title: "Paris", position: 1, visibility: "public", active: true });

        expectTypeOf(result.title).toEqualTypeOf<string>();
        expectTypeOf(result.position).toEqualTypeOf<number>();
        expectTypeOf(result.visibility).toEqualTypeOf<"public" | "private">();
        expectTypeOf(result.active).toEqualTypeOf<boolean>();
        expectTypeOf(result.tags).toEqualTypeOf<string[] | undefined>();
        expect(result.title).toBe("Paris");
    });
});

const journeySchema = v.object({
    title: v.string().min(3),
    position: v.number().integer().positive(),
    visibility: v.enumeration(["public", "private"]).default("private")
});

async function sendRequest(input: unknown) {
    Router.post("/validation-test", (ctx) => ({ status: 201, body: journeySchema.parse(ctx.body), headers: {}, format: "json" }));

    const setBody = async (ctx: { body: unknown }, next: () => Promise<void>) => {
        ctx.body = input;
        await next();
    };
    const server = http.createServer(createRequestHandler(makeTestConfig(), fakeDb, [errorHandler(), setBody]));
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    const port = typeof address === "object" && address !== null ? address.port : 0;

    const response = await fetch(`http://127.0.0.1:${port}/v1/validation-test`, { method: "POST" });
    const body: unknown = await response.json();
    await new Promise<void>((resolve) => server.close(() => resolve()));

    return { status: response.status, contentType: response.headers.get("content-type"), body };
}

describe("Validation HTTP integration", () => {
    beforeEach(() => {
        Router.clear();
    });

    it("should return HTTP 201 for valid data", async () => {
        const response = await sendRequest({ title: "Voyage à Paris", position: 1 });

        expect(response.status).toBe(201);
        expect(response.body).toEqual({ title: "Voyage à Paris", position: 1, visibility: "private" });
    });

    it("should return HTTP 422 for invalid data", async () => {
        const response = await sendRequest({ title: 123, position: -1 });

        expect(response.status).toBe(422);
        expect(response.contentType).toContain("application/json");
        expect(response.body).toEqual({
            error: {
                status: 422,
                message: "Validation failed",
                code: "VALIDATION_ERROR",
                details: [
                    { field: "body.title", message: "Expected a string", code: "INVALID_TYPE" },
                    { field: "body.position", message: "Expected a positive number", code: "NOT_POSITIVE" }
                ]
            }
        });
    });

    it("should remove unauthorized fields from HTTP responses", async () => {
        const response = await sendRequest({ title: "Voyage à Paris", position: 1, role: "admin", authorId: 999, id: 50 });

        expect(response.status).toBe(201);
        expect(response.body).toEqual({ title: "Voyage à Paris", position: 1, visibility: "private" });
    });

    it("should reject missing request data", async () => {
        const response = await sendRequest(undefined);

        expect(response.status).toBe(422);
        expect(response.body).toEqual({
            error: { status: 422, message: "Validation failed", code: "VALIDATION_ERROR", details: [{ field: "body", message: "Expected an object", code: "INVALID_TYPE" }] }
        });
    });
});
