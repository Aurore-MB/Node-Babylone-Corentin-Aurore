import { describe, expect, expectTypeOf, it } from "vitest";
import { ValidationError } from "../../src/validation/schema.ts";
import { array, boolean, enumeration, number, string } from "../../src/validation/validators.ts";

describe("StringSchema", () => {
    it("should accept a string", () => {
        expect(string().parse("Paris")).toBe("Paris");
    });

    it("should accept an empty string without constraints", () => {
        expect(string().parse("")).toBe("");
    });

    it.each([123, true, null, undefined, {}, []])("should reject a non-string value: %s", (value) => {
        expect(() => string().parse(value)).toThrow(ValidationError);
    });

    it("should accept the minimum length", () => {
        expect(string().min(3).parse("abc")).toBe("abc");
    });

    it("should reject a string below minimum length", () => {
        expect(string().min(3).safeParse("ab")).toEqual({ success: false, errors: [{ field: "body", message: "Minimum length is 3", code: "TOO_SHORT" }] });
    });

    it("should accept the maximum length", () => {
        expect(string().max(3).parse("abc")).toBe("abc");
    });

    it("should reject a string above maximum length", () => {
        expect(string().max(3).safeParse("abcd")).toEqual({ success: false, errors: [{ field: "body", message: "Maximum length is 3", code: "TOO_LONG" }] });
    });

    it("should accept zero as a length limit", () => {
        expect(string().min(0).max(0).parse("")).toBe("");
    });

    it.each([-1, 2.5, NaN, Infinity])("should reject an invalid minimum: %s", (length) => {
        expect(() => string().min(length)).toThrow(RangeError);
    });

    it.each([-1, 2.5, NaN, Infinity])("should reject an invalid maximum: %s", (length) => {
        expect(() => string().max(length)).toThrow(RangeError);
    });

    it("should accept a matching pattern", () => {
        expect(string().regex(/^[A-Z]+$/).parse("PARIS")).toBe("PARIS");
    });

    it("should reject an invalid pattern", () => {
        expect(string().regex(/^[A-Z]+$/).safeParse("Paris")).toEqual({ success: false, errors: [{ field: "body", message: "Invalid string format", code: "INVALID_FORMAT" }] });
    });

    it("should support repeated regex validation", () => {
        const schema = string().regex(/^[A-Z]+$/g);

        expect(schema.parse("PARIS")).toBe("PARIS");
        expect(schema.parse("PARIS")).toBe("PARIS");
    });

    it("should combine multiple constraints", () => {
        expect(string().min(3).max(10).regex(/^[A-Z]+$/).parse("PARIS")).toBe("PARIS");
    });

    it("should collect multiple validation errors", () => {
        expect(string().min(5).regex(/^[A-Z]+$/).safeParse("ab")).toEqual({
            success: false,
            errors: [
                { field: "body", message: "Minimum length is 5", code: "TOO_SHORT" },
                { field: "body", message: "Invalid string format", code: "INVALID_FORMAT" }
            ]
        });
    });

    it("should preserve the original schema", () => {
        const original = string();
        const modified = original.min(5);

        expect(original.parse("abc")).toBe("abc");
        expect(() => modified.parse("abc")).toThrow(ValidationError);
    });

    it("should support optional strings", () => {
        expect(string().optional().parse(undefined)).toBeUndefined();
    });

    it("should support default strings", () => {
        expect(string().default("Paris").parse(undefined)).toBe("Paris");
    });
});

describe("NumberSchema", () => {
    it.each([0, 25, -10, 3.14])("should accept a finite number: %s", (value) => {
        expect(number().parse(value)).toBe(value);
    });

    it.each(["25", true, null, undefined, {}, [], NaN, Infinity, -Infinity])("should reject an invalid number: %s", (value) => {
        expect(() => number().parse(value)).toThrow(ValidationError);
    });

    it("should accept the minimum value", () => {
        expect(number().min(5).parse(5)).toBe(5);
    });

    it("should reject a value below the minimum", () => {
        expect(number().min(5).safeParse(4)).toEqual({ success: false, errors: [{ field: "body", message: "Minimum value is 5", code: "TOO_SMALL" }] });
    });

    it("should accept the maximum value", () => {
        expect(number().max(10).parse(10)).toBe(10);
    });

    it("should reject a value above the maximum", () => {
        expect(number().max(10).safeParse(11)).toEqual({ success: false, errors: [{ field: "body", message: "Maximum value is 10", code: "TOO_BIG" }] });
    });

    it.each([NaN, Infinity, -Infinity])("should reject an invalid minimum: %s", (value) => {
        expect(() => number().min(value)).toThrow(RangeError);
    });

    it.each([NaN, Infinity, -Infinity])("should reject an invalid maximum: %s", (value) => {
        expect(() => number().max(value)).toThrow(RangeError);
    });

    it("should accept integers", () => {
        expect(number().integer().parse(5)).toBe(5);
    });

    it("should reject decimals when expecting integers", () => {
        expect(number().integer().safeParse(2.5)).toEqual({ success: false, errors: [{ field: "body", message: "Expected an integer", code: "NOT_INTEGER" }] });
    });

    it("should accept non-integer decimals", () => {
        expect(number().decimal().parse(3.14)).toBe(3.14);
    });

    it("should reject integers when expecting decimals", () => {
        expect(number().decimal().safeParse(5)).toEqual({ success: false, errors: [{ field: "body", message: "Expected a non-integer decimal", code: "NOT_DECIMAL" }] });
    });

    it("should accept positive numbers", () => {
        expect(number().positive().parse(5)).toBe(5);
    });

    it.each([0, -5])("should reject a non-positive value: %s", (value) => {
        expect(() => number().positive().parse(value)).toThrow(ValidationError);
    });

    it("should accept negative numbers", () => {
        expect(number().negative().parse(-5)).toBe(-5);
    });

    it.each([0, 5])("should reject a non-negative value: %s", (value) => {
        expect(() => number().negative().parse(value)).toThrow(ValidationError);
    });

    it("should accept zero with min(0)", () => {
        expect(number().min(0).parse(0)).toBe(0);
    });

    it("should combine multiple constraints", () => {
        expect(number().integer().positive().min(1).max(100).parse(10)).toBe(10);
    });

    it("should collect multiple validation errors", () => {
        expect(number().integer().positive().min(1).safeParse(-2.5)).toEqual({
            success: false,
            errors: [
                { field: "body", message: "Minimum value is 1", code: "TOO_SMALL" },
                { field: "body", message: "Expected an integer", code: "NOT_INTEGER" },
                { field: "body", message: "Expected a positive number", code: "NOT_POSITIVE" }
            ]
        });
    });

    it("should preserve the original schema", () => {
        const original = number();
        const modified = original.min(10);

        expect(original.parse(5)).toBe(5);
        expect(() => modified.parse(5)).toThrow(ValidationError);
    });

    it("should support optional numbers", () => {
        expect(number().optional().parse(undefined)).toBeUndefined();
    });

    it("should support default numbers", () => {
        expect(number().default(10).parse(undefined)).toBe(10);
    });

    it("should validate default numbers", () => {
        expect(() => number().min(10).default(5).parse(undefined)).toThrow(ValidationError);
    });

    it("should allow decimal to replace integer", () => {
        expect(number().integer().decimal().parse(2.5)).toBe(2.5);
    });

    it("should allow integer to replace decimal", () => {
        expect(number().decimal().integer().parse(2)).toBe(2);
    });

    it("should allow negative to replace positive", () => {
        expect(number().positive().negative().parse(-5)).toBe(-5);
    });

    it("should allow positive to replace negative", () => {
        expect(number().negative().positive().parse(5)).toBe(5);
    });
});

describe("BooleanSchema", () => {
    it("should accept true", () => {
        expect(boolean().parse(true)).toBe(true);
    });

    it("should accept false", () => {
        expect(boolean().parse(false)).toBe(false);
    });

    it.each(["true", "false", 1, 0, null, undefined, {}, []])("should reject a non-boolean value: %s", (value) => {
        expect(() => boolean().parse(value)).toThrow(ValidationError);
    });

    it("should return detailed validation errors", () => {
        expect(boolean().safeParse("true")).toEqual({ success: false, errors: [{ field: "body", message: "Expected a boolean", code: "INVALID_TYPE" }] });
    });

    it("should preserve the field name", () => {
        expect(boolean().validate("true", "commentsEnabled")).toEqual({ success: false, errors: [{ field: "commentsEnabled", message: "Expected a boolean", code: "INVALID_TYPE" }] });
    });

    it("should support optional booleans", () => {
        expect(boolean().optional().parse(undefined)).toBeUndefined();
    });

    it("should support a default true value", () => {
        expect(boolean().default(true).parse(undefined)).toBe(true);
    });

    it("should support a default false value", () => {
        expect(boolean().default(false).parse(undefined)).toBe(false);
    });

    it("should preserve false instead of using the default", () => {
        expect(boolean().default(true).parse(false)).toBe(false);
    });

    it("should preserve true instead of using the default", () => {
        expect(boolean().default(false).parse(true)).toBe(true);
    });
});

describe("EnumSchema", () => {
    const visibility = enumeration(["public", "private"]);

    it("should accept every allowed value", () => {
        expect(visibility.parse("public")).toBe("public");
        expect(visibility.parse("private")).toBe("private");
    });

    it.each(["unknown", "PUBLIC", "", 123, true, null, undefined, {}, []])("should reject a disallowed value: %s", (value) => {
        expect(() => visibility.parse(value)).toThrow(ValidationError);
    });

    it("should return detailed validation errors", () => {
        expect(visibility.safeParse("unknown")).toEqual({ success: false, errors: [{ field: "body", message: "Expected one of: public, private", code: "INVALID_ENUM_VALUE" }] });
    });

    it("should preserve the field name", () => {
        expect(visibility.validate("unknown", "visibility")).toEqual({ success: false, errors: [{ field: "visibility", message: "Expected one of: public, private", code: "INVALID_ENUM_VALUE" }] });
    });

    it("should accept numeric enumeration values", () => {
        expect(enumeration([1, 2, 3]).parse(2)).toBe(2);
    });

    it("should reject a numeric string", () => {
        expect(() => enumeration([1, 2, 3]).parse("2")).toThrow(ValidationError);
    });

    it("should accept boolean enumeration values", () => {
        expect(enumeration([true, false]).parse(true)).toBe(true);
        expect(enumeration([true, false]).parse(false)).toBe(false);
    });

    it("should accept mixed enumeration values", () => {
        const schema = enumeration(["public", 1, true]);

        expect(schema.parse("public")).toBe("public");
        expect(schema.parse(1)).toBe(1);
        expect(schema.parse(true)).toBe(true);
    });

    it("should reject an empty enumeration", () => {
        expect(() => enumeration([])).toThrow(RangeError);
    });

    it("should copy the original values", () => {
        const values = ["public", "private"];
        const schema = enumeration(values);
        values.push("unknown");

        expect(() => schema.parse("unknown")).toThrow(ValidationError);
    });

    it("should support optional enumerations", () => {
        expect(visibility.optional().parse(undefined)).toBeUndefined();
    });

    it("should support default enumeration values", () => {
        expect(visibility.default("private").parse(undefined)).toBe("private");
    });

    it("should preserve a provided value", () => {
        expect(visibility.default("private").parse("public")).toBe("public");
    });

    it("should infer the exact output type", () => {
        expectTypeOf(visibility.parse("public")).toEqualTypeOf<"public" | "private">();
    });
});

describe("Optional and default values", () => {
    it("should preserve whitespace in strings", () => {
        expect(string().parse("   ")).toBe("   ");
    });

    it("should reject null for optional strings", () => {
        expect(() => string().optional().parse(null)).toThrow(ValidationError);
    });

    it("should reject null instead of using a default", () => {
        expect(() => string().default("Paris").parse(null)).toThrow(ValidationError);
    });

    it("should preserve empty strings instead of defaults", () => {
        expect(string().default("Paris").parse("")).toBe("");
    });

    it("should preserve zero instead of defaults", () => {
        expect(number().default(10).parse(0)).toBe(0);
    });

    it("should preserve empty arrays instead of defaults", () => {
        expect(array(string()).default(["Paris"]).parse([])).toEqual([]);
    });

    it("should create independent default arrays", () => {
        const schema = array(string()).default(["Paris"]);
        schema.parse(undefined).push("Rome");

        expect(schema.parse(undefined)).toEqual(["Paris"]);
    });

    it("should not accumulate errors between validations", () => {
        const schema = string().min(3);
        const first = schema.safeParse("a");
        const second = schema.safeParse("b");

        expect(first).toEqual(second);
        expect(second).toEqual({ success: false, errors: [{ field: "body", message: "Minimum length is 3", code: "TOO_SHORT" }] });
    });
});
