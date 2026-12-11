import { describe, expect, expectTypeOf, it } from "vitest";
import { array } from "../../src/validation/array.ts";
import { boolean } from "../../src/validation/boolean.ts";
import { enumeration } from "../../src/validation/enum.ts";
import { number } from "../../src/validation/number.ts";
import { object } from "../../src/validation/object.ts";
import { string } from "../../src/validation/string.ts";
import { ValidationError } from "../../src/validation/validation-error.ts";

describe("ObjectSchema", () => {
    it("should accept a valid object", () => {
        const schema = object({ title: string(), position: number() });

        expect(schema.parse({ title: "Paris", position: 1 })).toEqual({ title: "Paris", position: 1 });
    });

    it("should accept an empty object schema", () => {
        expect(object({}).parse({})).toEqual({});
    });

    it.each(["Paris", 123, true, null, undefined, [], new Date()])("should reject an invalid object: %s", (value) => {
        expect(() => object({}).parse(value)).toThrow(ValidationError);
    });

    it("should reject class instances", () => {
        class Journey {
            title = "Paris";
        }

        expect(() => object({ title: string() }).parse(new Journey())).toThrow(ValidationError);
    });

    it("should accept objects without a prototype", () => {
        const input: unknown = Object.assign(Object.create(null), { title: "Paris" });

        expect(object({ title: string() }).parse(input)).toEqual({ title: "Paris" });
    });

    it("should return a detailed object error", () => {
        expect(object({}).safeParse(null)).toEqual({ success: false, errors: [{ field: "body", message: "Expected an object", code: "INVALID_TYPE" }] });
    });

    it("should reject missing required fields", () => {
        expect(object({ title: string() }).safeParse({})).toEqual({ success: false, errors: [{ field: "body.title", message: "Expected a string", code: "INVALID_TYPE" }] });
    });

    it("should accept optional fields", () => {
        const schema = object({ title: string(), summary: string().optional() });

        expect(schema.parse({ title: "Paris" })).toEqual({ title: "Paris" });
    });

    it("should omit absent optional properties", () => {
        const result = object({ summary: string().optional() }).parse({});

        expect(Object.hasOwn(result, "summary")).toBe(false);
    });

    it("should preserve provided optional fields", () => {
        expect(object({ summary: string().optional() }).parse({ summary: "My journey" })).toEqual({ summary: "My journey" });
    });

    it("should reject invalid optional fields", () => {
        expect(() => object({ summary: string().optional() }).parse({ summary: 123 })).toThrow(ValidationError);
    });

    it("should provide default values", () => {
        const schema = object({ visibility: enumeration(["public", "private"]).default("private") });

        expect(schema.parse({})).toEqual({ visibility: "private" });
    });

    it("should preserve false and zero", () => {
        const schema = object({ active: boolean().default(true), position: number().default(1) });

        expect(schema.parse({ active: false, position: 0 })).toEqual({ active: false, position: 0 });
    });

    it("should validate default values", () => {
        expect(() => object({ title: string().min(3).default("a") }).parse({})).toThrow(ValidationError);
    });

    it("should remove unknown fields", () => {
        expect(object({ title: string() }).parse({ title: "Paris", role: "admin", id: 999 })).toEqual({ title: "Paris" });
    });

    it("should not modify the original object", () => {
        const input = { title: "Paris", role: "admin" };
        const result = object({ title: string() }).parse(input);

        expect(result).not.toBe(input);
        expect(input).toEqual({ title: "Paris", role: "admin" });
    });

    it("should collect errors from multiple fields", () => {
        const schema = object({ title: string(), position: number() });

        expect(schema.safeParse({ title: 123, position: "first" })).toEqual({
            success: false,
            errors: [
                { field: "body.title", message: "Expected a string", code: "INVALID_TYPE" },
                { field: "body.position", message: "Expected a finite number", code: "INVALID_TYPE" }
            ]
        });
    });

    it("should accept nested objects", () => {
        const schema = object({ address: object({ city: string(), country: string() }) });

        expect(schema.parse({ address: { city: "Paris", country: "France" } })).toEqual({ address: { city: "Paris", country: "France" } });
    });

    it("should remove unknown nested fields", () => {
        const schema = object({ address: object({ city: string() }) });

        expect(schema.parse({ address: { city: "Paris", unknown: "remove me" } })).toEqual({ address: { city: "Paris" } });
    });

    it("should report nested object errors", () => {
        const schema = object({ address: object({ city: string() }) });

        expect(schema.safeParse({ address: { city: 123 } })).toEqual({ success: false, errors: [{ field: "body.address.city", message: "Expected a string", code: "INVALID_TYPE" }] });
    });

    it("should support arrays of objects", () => {
        const schema = object({ steps: array(object({ title: string(), position: number() })) });

        expect(schema.parse({ steps: [{ title: "Paris", position: 1 }] })).toEqual({ steps: [{ title: "Paris", position: 1 }] });
    });

    it("should report errors inside arrays of objects", () => {
        const schema = object({ steps: array(object({ position: number().positive() })) });

        expect(schema.safeParse({ steps: [{ position: -1 }] })).toEqual({ success: false, errors: [{ field: "body.steps[0].position", message: "Expected a positive number", code: "NOT_POSITIVE" }] });
    });

    it("should preserve a custom field path", () => {
        expect(object({ title: string() }).validate({ title: 123 }, "journey")).toEqual({ success: false, errors: [{ field: "journey.title", message: "Expected a string", code: "INVALID_TYPE" }] });
    });

    it("should copy the original schema shape", () => {
        const shape = { title: string() };
        const schema = object(shape);
        shape.title = string().min(10);

        expect(schema.parse({ title: "Paris" })).toEqual({ title: "Paris" });
    });

    it("should not copy undeclared prototype keys", () => {
        const input: unknown = JSON.parse('{"title":"Paris","__proto__":{"admin":true}}');
        const result = object({ title: string() }).parse(input);

        expect(result).toEqual({ title: "Paris" });
        expect(Object.hasOwn(result, "__proto__")).toBe(false);
        expect(Object.getPrototypeOf(result)).toBe(Object.prototype);
    });

    it("should safely handle a declared prototype key", () => {
        const input: unknown = JSON.parse('{"__proto__":"Paris"}');
        const result = object({ ["__proto__"]: string() }).parse(input);

        expect(Object.hasOwn(result, "__proto__")).toBe(true);
        expect(result["__proto__"]).toBe("Paris");
        expect(Object.getPrototypeOf(result)).toBe(Object.prototype);
    });

    it("should ignore inherited object properties", () => {
        const result = object({ toString: string().optional() }).parse({});

        expect(Object.hasOwn(result, "toString")).toBe(false);
    });

    it("should support optional objects", () => {
        expect(object({ title: string() }).optional().parse(undefined)).toBeUndefined();
    });

    it("should support default objects", () => {
        expect(object({ title: string() }).default({ title: "Paris" }).parse(undefined)).toEqual({ title: "Paris" });
    });

    it("should infer field types", () => {
        const schema = object({
            title: string(),
            position: number(),
            summary: string().optional(),
            visibility: enumeration(["public", "private"]).default("private"),
            address: object({ city: string() })
        });
        const result = schema.parse({ title: "Paris", position: 1, address: { city: "Paris" } });

        expectTypeOf(result.title).toEqualTypeOf<string>();
        expectTypeOf(result.position).toEqualTypeOf<number>();
        expectTypeOf(result.summary).toEqualTypeOf<string | undefined>();
        expectTypeOf(result.visibility).toEqualTypeOf<"public" | "private">();
        expectTypeOf(result.address.city).toEqualTypeOf<string>();
    });
});
