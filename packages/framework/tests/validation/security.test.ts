import { describe, it, expect } from "vitest";

import { object } from "../../src/validation/object.ts";
import { string } from "../../src/validation/string.ts";
import { number } from "../../src/validation/number.ts";
import { boolean } from "../../src/validation/boolean.ts";
import { array } from "../../src/validation/array.ts";
import { enumeration } from "../../src/validation/enum.ts";
import { ValidationError} from "../../src/validation/validation-error.ts";

describe("Validation security", () => {

    it("should remove unauthorized fields from registration", () => {
        const schema = object({
            email: string().min(3),
            password: string().min(8)
        });

        const result = schema.parse({
            email: "user@example.com",
            password: "password123",
            role: "admin",
            id: 999,
            isAdmin: true
        });

        expect(result).toEqual({
            email: "user@example.com",
            password: "password123"
        });
    });

    it("should remove unauthorized journey fields", () => {
        const schema = object({
            title: string(),
            summary: string(),
            visibility: enumeration([
                "public",
                "private"
            ])
        });

        const result = schema.parse({
            title: "Paris",
            summary: "My journey",
            visibility: "public",
            authorId: 999,
            id: 50
        });

        expect(result).toEqual({
            title: "Paris",
            summary: "My journey",
            visibility: "public"
        });
    });

    it("should clean nested objects", () => {
        const schema = object({
            address: object({
                city: string(),
                country: string()
            })
        });

        const result = schema.parse({
            address: {
                city: "Paris",
                country: "France",
                role: "admin"
            }
        });

        expect(result).toEqual({
            address: {
                city: "Paris",
                country: "France"
            }
        });
    });

    it("should clean every object inside an array", () => {
        const schema = object({
            steps: array(
                object({
                    title: string(),
                    position: number().integer().positive()
                })
            )
        });

        const result = schema.parse({
            steps: [
                {
                    title: "Paris",
                    position: 1,
                    authorId: 999
                },
                {
                    title: "Rome",
                    position: 2,
                    isAdmin: true
                }
            ]
        });

        expect(result).toEqual({
            steps: [
                {
                    title: "Paris",
                    position: 1
                },
                {
                    title: "Rome",
                    position: 2
                }
            ]
        });
    });

    it("should ignore undeclared special properties", () => {
        const input: unknown = JSON.parse(
            '{"title":"Paris","__proto__":{"isAdmin":true},' +
            '"constructor":{"prototype":{"isAdmin":true}}}'
        );

        const result = object({
            title: string()
        }).parse(input);

        expect(result).toEqual({
            title: "Paris"
        });

        expect(
            Object.hasOwn(result, "__proto__")
        ).toBe(false);

        expect(
            Object.hasOwn(result, "constructor")
        ).toBe(false);

        expect(
            Object.getPrototypeOf(result)
        ).toBe(Object.prototype);
    });

    it("should reject automatic type coercion", () => {
        const schema = object({
            position: number(),
            active: boolean()
        });

        expect(() => schema.parse({
            position: "1",
            active: "true"
        })).toThrow(ValidationError);
    });

    it("should not return partially validated data", () => {
        const schema = object({
            title: string(),
            position: number().positive()
        });

        const result = schema.safeParse({
            title: "Paris",
            position: -1
        });

        expect(result.success).toBe(false);
        expect(result).not.toHaveProperty("data");
    });

    it("should create independent validated objects", () => {
        const schema = object({
            steps: array(
                object({
                    title: string()
                })
            )
        });

        const input = {
            steps: [{ title: "Paris" }]
        };

        const result = schema.parse(input);

        expect(result).not.toBe(input);
        expect(result.steps).not.toBe(input.steps);
        expect(result.steps[0]).not.toBe(input.steps[0]);
    });

    it("should collect errors across multiple levels", () => {
        const schema = object({
            title: string(),
            steps: array(
                object({
                    position: number().positive()
                })
            )
        });

        expect(schema.safeParse({
            title: 123,
            steps: [
                { position: -1 },
                { position: -2 }
            ]
        })).toEqual({
            success: false,
            errors: [
                {
                    field: "body.title",
                    message: "Expected a string",
                    code: "INVALID_TYPE"
                },
                {
                    field: "body.steps[0].position",
                    message: "Expected a positive number",
                    code: "NOT_POSITIVE"
                },
                {
                    field: "body.steps[1].position",
                    message: "Expected a positive number",
                    code: "NOT_POSITIVE"
                }
            ]
        });
    });

    it("should return a validation error with status 422", () => {
        const schema = object({
            title: string()
        });

        expect(() => schema.parse({
            title: 123
        })).toThrow(
            expect.objectContaining({
                status: 422,
                code: "VALIDATION_ERROR"
            })
        );
    });
});