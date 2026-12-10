import {describe, it,expect,expectTypeOf} from "vitest";

import { v, Schema, ValidationError, HttpError} from "@node-project/framework";

import type { InferSchema } from "@node-project/framework";

describe("Validation public API", () => {

    it("should expose all validators", () => {
        expect(typeof v.string).toBe("function");
        expect(typeof v.number).toBe("function");
        expect(typeof v.boolean).toBe("function");
        expect(typeof v.enumeration).toBe("function");
        expect(typeof v.array).toBe("function");
        expect(typeof v.object).toBe("function");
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
            visibility: v.enumeration([
                "public",
                "private"
            ]).default("private"),

            tags: v.array(v.string()).optional()
        });

        const result = schema.parse({
            title: "Voyage à Paris",
            summary: "Mes vacances",
            tags: ["France", "Paris"],
            authorId: 999
        });

        expect(result).toEqual({
            title: "Voyage à Paris",
            summary: "Mes vacances",
            visibility: "private",
            tags: ["France", "Paris"]
        });
    });

    it("should validate nested journey steps", () => {
        const schema = v.object({
            title: v.string(),

            steps: v.array(
                v.object({
                    title: v.string(),
                    position: v.number()
                        .integer()
                        .positive()
                })
            )
        });

        expect(schema.parse({
            title: "Mon voyage",
            steps: [{
                title: "Paris",
                position: 1
            }]
        })).toEqual({
            title: "Mon voyage",
            steps: [{
                title: "Paris",
                position: 1
            }]
        });
    });

    it("should expose the validation error", () => {
        expect(() => v.string().parse(123))
            .toThrow(ValidationError);

        expect(() => v.string().parse(123))
            .toThrow(HttpError);
    });

    it("should return HTTP 422 validation details", () => {
        const schema = v.object({
            title: v.string(),
            position: v.number()
        });

        expect(() => schema.parse({
            title: 123,
            position: "first"
        })).toThrow(
            expect.objectContaining({
                status: 422,
                code: "VALIDATION_ERROR",
                details: [
                    {
                        field: "body.title",
                        message: "Expected a string",
                        code: "INVALID_TYPE"
                    },
                    {
                        field: "body.position",
                        message: "Expected a finite number",
                        code: "INVALID_TYPE"
                    }
                ]
            })
        );
    });

    it("should infer precise output types", () => {
        const schema = v.object({
            title: v.string(),
            position: v.number(),
            visibility: v.enumeration([
                "public",
                "private"
            ]),
            active: v.boolean(),
            tags: v.array(v.string()).optional()
        });

        type Output = InferSchema<typeof schema>;

        const result: Output = schema.parse({
            title: "Paris",
            position: 1,
            visibility: "public",
            active: true
        });

        expectTypeOf(result.title)
            .toEqualTypeOf<string>();

        expectTypeOf(result.position)
            .toEqualTypeOf<number>();

        expectTypeOf(result.visibility)
            .toEqualTypeOf<"public" | "private">();

        expectTypeOf(result.active)
            .toEqualTypeOf<boolean>();

        expectTypeOf(result.tags)
            .toEqualTypeOf<string[] | undefined>();

        expect(result.title).toBe("Paris");
    });
});