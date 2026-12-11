import { describe, expect, expectTypeOf, it } from "vitest";
import { ValidationError } from "../../src/validation/schema.ts";
import { array, boolean, enumeration, number, object, string } from "../../src/validation/validators.ts";

describe("ArraySchema", () => {
    it("should accept an array of strings", () => {
        expect(array(string()).parse(["Paris", "Rome"])).toEqual(["Paris", "Rome"]);
    });

    it("should accept an array of numbers", () => {
        expect(array(number()).parse([1, 2, 3])).toEqual([1, 2, 3]);
    });

    it("should accept an array of booleans", () => {
        expect(array(boolean()).parse([true, false])).toEqual([true, false]);
    });

    it("should accept an empty array", () => {
        expect(array(string()).parse([])).toEqual([]);
    });

    it.each(["Paris", 123, true, null, undefined, {}])("should reject a non-array value: %s", (value) => {
        expect(() => array(string()).parse(value)).toThrow(ValidationError);
    });

    it("should return an invalid array error", () => {
        expect(array(string()).safeParse("Paris")).toEqual({ success: false, errors: [{ field: "body", message: "Expected an array", code: "INVALID_TYPE" }] });
    });

    it("should accept the minimum array length", () => {
        expect(array(number()).min(2).parse([1, 2])).toEqual([1, 2]);
    });

    it("should reject an array below minimum length", () => {
        expect(array(number()).min(2).safeParse([1])).toEqual({ success: false, errors: [{ field: "body", message: "Minimum array length is 2", code: "TOO_SHORT" }] });
    });

    it("should accept the maximum array length", () => {
        expect(array(number()).max(2).parse([1, 2])).toEqual([1, 2]);
    });

    it("should reject an array above maximum length", () => {
        expect(array(number()).max(2).safeParse([1, 2, 3])).toEqual({ success: false, errors: [{ field: "body", message: "Maximum array length is 2", code: "TOO_LONG" }] });
    });

    it("should accept zero as a length limit", () => {
        expect(array(string()).min(0).max(0).parse([])).toEqual([]);
    });

    it.each([-1, 2.5, NaN, Infinity])("should reject an invalid minimum: %s", (length) => {
        expect(() => array(string()).min(length)).toThrow(RangeError);
    });

    it.each([-1, 2.5, NaN, Infinity])("should reject an invalid maximum: %s", (length) => {
        expect(() => array(string()).max(length)).toThrow(RangeError);
    });

    it("should reject an invalid item", () => {
        expect(array(string()).safeParse(["Paris", 123])).toEqual({ success: false, errors: [{ field: "body[1]", message: "Expected a string", code: "INVALID_TYPE" }] });
    });

    it("should collect errors from multiple items", () => {
        expect(array(string()).safeParse([123, false])).toEqual({
            success: false,
            errors: [
                { field: "body[0]", message: "Expected a string", code: "INVALID_TYPE" },
                { field: "body[1]", message: "Expected a string", code: "INVALID_TYPE" }
            ]
        });
    });

    it("should validate item constraints", () => {
        expect(() => array(number().integer().positive()).parse([1, -2, 3.5])).toThrow(ValidationError);
    });

    it("should collect length and item errors", () => {
        expect(array(string()).min(2).safeParse([123])).toEqual({
            success: false,
            errors: [
                { field: "body", message: "Minimum array length is 2", code: "TOO_SHORT" },
                { field: "body[0]", message: "Expected a string", code: "INVALID_TYPE" }
            ]
        });
    });

    it("should preserve the custom field name", () => {
        expect(array(string()).validate([123], "tags")).toEqual({ success: false, errors: [{ field: "tags[0]", message: "Expected a string", code: "INVALID_TYPE" }] });
    });

    it("should accept nested arrays", () => {
        expect(array(array(number())).parse([[1, 2], [3, 4]])).toEqual([[1, 2], [3, 4]]);
    });

    it("should report nested array errors", () => {
        expect(array(array(number())).safeParse([[1, 2], [3, "Rome"]])).toEqual({ success: false, errors: [{ field: "body[1][1]", message: "Expected a finite number", code: "INVALID_TYPE" }] });
    });

    it("should support enumeration items", () => {
        expect(array(enumeration(["public", "private"])).parse(["public", "private"])).toEqual(["public", "private"]);
    });

    it("should preserve the original schema", () => {
        const original = array(string());
        const modified = original.min(2);

        expect(original.parse(["Paris"])).toEqual(["Paris"]);
        expect(() => modified.parse(["Paris"])).toThrow(ValidationError);
    });

    it("should return a new array", () => {
        const input = ["Paris", "Rome"];
        const result = array(string()).parse(input);

        expect(result).toEqual(input);
        expect(result).not.toBe(input);
    });

    it("should support optional arrays", () => {
        expect(array(string()).optional().parse(undefined)).toBeUndefined();
    });

    it("should support default arrays", () => {
        expect(array(string()).default([]).parse(undefined)).toEqual([]);
    });

    it("should validate default array items", () => {
        expect(() => array(string().min(3)).default(["a"]).parse(undefined)).toThrow(ValidationError);
    });

    it("should validate sparse array items", () => {
        expect(array(string()).safeParse(new Array<unknown>(1))).toEqual({ success: false, errors: [{ field: "body[0]", message: "Expected a string", code: "INVALID_TYPE" }] });
    });

    it("should infer array types", () => {
        expectTypeOf(array(string()).parse(["Paris"])).toEqualTypeOf<string[]>();
        expectTypeOf(array(number()).parse([1, 2])).toEqualTypeOf<number[]>();
        expectTypeOf(array(array(number())).parse([[1]])).toEqualTypeOf<number[][]>();
        expectTypeOf(array(enumeration(["public", "private"])).parse(["public"])).toEqualTypeOf<("public" | "private")[]>();
    });
});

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

describe("ObjectSchema - security", () => {
    it("should remove unauthorized fields from registration", () => {
        const schema = object({ email: string().min(3), password: string().min(8) });
        const result = schema.parse({ email: "user@example.com", password: "password123", role: "admin", id: 999, isAdmin: true });

        expect(result).toEqual({ email: "user@example.com", password: "password123" });
    });

    it("should clean every object inside an array", () => {
        const schema = object({ steps: array(object({ title: string(), position: number().integer().positive() })) });
        const result = schema.parse({ steps: [{ title: "Paris", position: 1, authorId: 999 }, { title: "Rome", position: 2, isAdmin: true }] });

        expect(result).toEqual({ steps: [{ title: "Paris", position: 1 }, { title: "Rome", position: 2 }] });
    });

    it("should ignore undeclared special properties", () => {
        const input: unknown = JSON.parse('{"title":"Paris","__proto__":{"isAdmin":true},"constructor":{"prototype":{"isAdmin":true}}}');
        const result = object({ title: string() }).parse(input);

        expect(result).toEqual({ title: "Paris" });
        expect(Object.hasOwn(result, "__proto__")).toBe(false);
        expect(Object.hasOwn(result, "constructor")).toBe(false);
        expect(Object.getPrototypeOf(result)).toBe(Object.prototype);
    });

    it("should reject automatic type coercion", () => {
        const schema = object({ position: number(), active: boolean() });

        expect(() => schema.parse({ position: "1", active: "true" })).toThrow(ValidationError);
    });

    it("should not return partially validated data", () => {
        const schema = object({ title: string(), position: number().positive() });
        const result = schema.safeParse({ title: "Paris", position: -1 });

        expect(result.success).toBe(false);
        expect(result).not.toHaveProperty("data");
    });

    it("should create independent validated objects", () => {
        const input = { steps: [{ title: "Paris" }] };
        const result = object({ steps: array(object({ title: string() })) }).parse(input);

        expect(result).not.toBe(input);
        expect(result.steps).not.toBe(input.steps);
        expect(result.steps[0]).not.toBe(input.steps[0]);
    });

    it("should collect errors across multiple levels", () => {
        const schema = object({ title: string(), steps: array(object({ position: number().positive() })) });

        expect(schema.safeParse({ title: 123, steps: [{ position: -1 }, { position: -2 }] })).toEqual({
            success: false,
            errors: [
                { field: "body.title", message: "Expected a string", code: "INVALID_TYPE" },
                { field: "body.steps[0].position", message: "Expected a positive number", code: "NOT_POSITIVE" },
                { field: "body.steps[1].position", message: "Expected a positive number", code: "NOT_POSITIVE" }
            ]
        });
    });

    it("should return a validation error with status 422", () => {
        expect(() => object({ title: string() }).parse({ title: 123 })).toThrow(expect.objectContaining({ status: 422, code: "VALIDATION_ERROR" }));
    });
});

describe("ObjectSchema - edge cases", () => {
    it("should create independent default objects", () => {
        const schema = object({ title: string() }).default({ title: "Paris" });
        schema.parse(undefined).title = "Rome";

        expect(schema.parse(undefined).title).toBe("Paris");
    });

    it("should remove all fields for an empty object schema", () => {
        expect(object({}).parse({ title: "Paris", role: "admin", id: 999 })).toEqual({});
    });

    it("should reject null in nested optional objects", () => {
        const schema = object({ address: object({ city: string() }).optional() });

        expect(() => schema.parse({ address: null })).toThrow(ValidationError);
    });

    it("should validate nested default fields", () => {
        const schema = object({ settings: object({ active: boolean().default(true) }) });

        expect(schema.parse({ settings: {} })).toEqual({ settings: { active: true } });
    });

    it("should remain reusable after a validation failure", () => {
        const schema = object({ title: string() });

        expect(() => schema.parse({ title: 123 })).toThrow(ValidationError);
        expect(schema.parse({ title: "Paris" })).toEqual({ title: "Paris" });
    });
});
