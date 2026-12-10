import { describe, it, expect } from "vitest";
import { number } from "../../src/validation/number.ts";
import { ValidationError } from "../../src/validation/validation-error.ts";

describe("NumberSchema", () => {

    it.each([0, 25, -10, 3.14])(
        "should accept a finite number: %s",
        (value) => {
            expect(number().parse(value)).toBe(value);
        }
    );

    it.each([
        "25",
        true,
        null,
        undefined,
        {},
        [],
        NaN,
        Infinity,
        -Infinity
    ])(
        "should reject an invalid number: %s",
        (value) => {
            expect(() => number().parse(value))
                .toThrow(ValidationError);
        }
    );

    it("should accept the minimum value", () => {
        expect(number().min(5).parse(5)).toBe(5);
    });

    it("should reject a value below the minimum", () => {
        expect(number().min(5).safeParse(4)).toEqual({
            success: false,
            errors: [{
                field: "body",
                message: "Minimum value is 5",
                code: "TOO_SMALL"
            }]
        });
    });

    it("should accept the maximum value", () => {
        expect(number().max(10).parse(10)).toBe(10);
    });

    it("should reject a value above the maximum", () => {
        expect(number().max(10).safeParse(11)).toEqual({
            success: false,
            errors: [{
                field: "body",
                message: "Maximum value is 10",
                code: "TOO_BIG"
            }]
        });
    });

    it.each([NaN, Infinity, -Infinity])(
        "should reject an invalid minimum: %s",
        (value) => {
            expect(() => number().min(value))
                .toThrow(RangeError);
        }
    );

    it.each([NaN, Infinity, -Infinity])(
        "should reject an invalid maximum: %s",
        (value) => {
            expect(() => number().max(value))
                .toThrow(RangeError);
        }
    );

    it("should accept integers", () => {
        expect(number().integer().parse(5)).toBe(5);
    });

    it("should reject decimals when expecting integers", () => {
        expect(number().integer().safeParse(2.5)).toEqual({
            success: false,
            errors: [{
                field: "body",
                message: "Expected an integer",
                code: "NOT_INTEGER"
            }]
        });
    });

    it("should accept non-integer decimals", () => {
        expect(number().decimal().parse(3.14)).toBe(3.14);
    });

    it("should reject integers when expecting decimals", () => {
        expect(number().decimal().safeParse(5)).toEqual({
            success: false,
            errors: [{
                field: "body",
                message: "Expected a non-integer decimal",
                code: "NOT_DECIMAL"
            }]
        });
    });

    it("should accept positive numbers", () => {
        expect(number().positive().parse(5)).toBe(5);
    });

    it.each([0, -5])(
        "should reject a non-positive value: %s",
        (value) => {
            expect(() => number().positive().parse(value))
                .toThrow(ValidationError);
        }
    );

    it("should accept negative numbers", () => {
        expect(number().negative().parse(-5)).toBe(-5);
    });

    it.each([0, 5])(
        "should reject a non-negative value: %s",
        (value) => {
            expect(() => number().negative().parse(value))
                .toThrow(ValidationError);
        }
    );

    it("should accept zero with min(0)", () => {
        expect(number().min(0).parse(0)).toBe(0);
    });

    it("should combine multiple constraints", () => {
        const schema = number()
            .integer()
            .positive()
            .min(1)
            .max(100);

        expect(schema.parse(10)).toBe(10);
    });

    it("should collect multiple validation errors", () => {
        const schema = number()
            .integer()
            .positive()
            .min(1);

        expect(schema.safeParse(-2.5)).toEqual({
            success: false,
            errors: [
                {
                    field: "body",
                    message: "Minimum value is 1",
                    code: "TOO_SMALL"
                },
                {
                    field: "body",
                    message: "Expected an integer",
                    code: "NOT_INTEGER"
                },
                {
                    field: "body",
                    message: "Expected a positive number",
                    code: "NOT_POSITIVE"
                }
            ]
        });
    });

    it("should preserve the original schema", () => {
        const original = number();
        const modified = original.min(10);

        expect(original.parse(5)).toBe(5);
        expect(() => modified.parse(5))
            .toThrow(ValidationError);
    });

    it("should support optional numbers", () => {
        expect(number().optional().parse(undefined))
            .toBeUndefined();
    });

    it("should support default numbers", () => {
        expect(number().default(10).parse(undefined))
            .toBe(10);
    });

    it("should validate default numbers", () => {
        expect(() => number().min(10).default(5).parse(undefined))
            .toThrow(ValidationError);
    });

    it("should allow decimal to replace integer", () => {
        expect(number().integer().decimal().parse(2.5))
            .toBe(2.5);
    });

    it("should allow integer to replace decimal", () => {
        expect(number().decimal().integer().parse(2))
            .toBe(2);
    });

    it("should allow negative to replace positive", () => {
        expect(number().positive().negative().parse(-5))
            .toBe(-5);
    });

    it("should allow positive to replace negative", () => {
        expect(number().negative().positive().parse(5))
            .toBe(5);
    });
});