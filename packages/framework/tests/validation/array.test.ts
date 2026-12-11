import { describe, expect, expectTypeOf, it } from "vitest";
import { array } from "../../src/validation/array.ts";
import { boolean } from "../../src/validation/boolean.ts";
import { enumeration } from "../../src/validation/enum.ts";
import { number } from "../../src/validation/number.ts";
import { string } from "../../src/validation/string.ts";
import { ValidationError } from "../../src/validation/validation-error.ts";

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
