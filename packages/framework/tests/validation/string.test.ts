import { describe, it, expect } from "vitest";
import { string } from "../../src/validation/string.ts";
import { ValidationError } from "../../src/validation/validation-error.ts";

describe("StringSchema", () => {

    it("should accept a string", () => {
        expect(string().parse("Paris")).toBe("Paris");
    });

    it("should accept an empty string without constraints", () => {
        expect(string().parse("")).toBe("");
    });

    it.each([123, true, null, undefined, {}, []])(
        "should reject a non-string value: %s",
        (value) => {
            expect(() => string().parse(value)).toThrow(ValidationError);
        }
    );

    it("should accept the minimum length", () => {
        expect(string().min(3).parse("abc")).toBe("abc");
    });

    it("should reject a string below minimum length", () => {
        expect(string().min(3).safeParse("ab")).toEqual({
            success: false,
            errors: [{
                field: "body",
                message: "Minimum length is 3",
                code: "TOO_SHORT"
            }]
        });
    });

    it("should accept the maximum length", () => {
        expect(string().max(3).parse("abc")).toBe("abc");
    });

    it("should reject a string above maximum length", () => {
        expect(string().max(3).safeParse("abcd")).toEqual({
            success: false,
            errors: [{
                field: "body",
                message: "Maximum length is 3",
                code: "TOO_LONG"
            }]
        });
    });

    it("should accept zero as a length limit", () => {
        expect(string().min(0).max(0).parse("")).toBe("");
    });

    it.each([-1, 2.5, NaN, Infinity])(
        "should reject an invalid minimum: %s",
        (length) => {
            expect(() => string().min(length)).toThrow(RangeError);
        }
    );

    it.each([-1, 2.5, NaN, Infinity])(
        "should reject an invalid maximum: %s",
        (length) => {
            expect(() => string().max(length)).toThrow(RangeError);
        }
    );

    it("should accept a matching pattern", () => {
        expect(string().regex(/^[A-Z]+$/).parse("PARIS")).toBe("PARIS");
    });

    it("should reject an invalid pattern", () => {
        expect(string().regex(/^[A-Z]+$/).safeParse("Paris"))
            .toEqual({
                success: false,
                errors: [{
                    field: "body",
                    message: "Invalid string format",
                    code: "INVALID_FORMAT"
                }]
            });
    });

    it("should support repeated regex validation", () => {
        const schema = string().regex(/^[A-Z]+$/g);

        expect(schema.parse("PARIS")).toBe("PARIS");
        expect(schema.parse("PARIS")).toBe("PARIS");
    });

    it("should combine multiple constraints", () => {
        const schema = string()
            .min(3)
            .max(10)
            .regex(/^[A-Z]+$/);

        expect(schema.parse("PARIS")).toBe("PARIS");
    });

    it("should collect multiple validation errors", () => {
        const schema = string()
            .min(5)
            .regex(/^[A-Z]+$/);

        expect(schema.safeParse("ab")).toEqual({
            success: false,
            errors: [
                {
                    field: "body",
                    message: "Minimum length is 5",
                    code: "TOO_SHORT"
                },
                {
                    field: "body",
                    message: "Invalid string format",
                    code: "INVALID_FORMAT"
                }
            ]
        });
    });

    it("should preserve the original schema", () => {
        const original = string();
        const modified = original.min(5);

        expect(original.parse("abc")).toBe("abc");
        expect(() => modified.parse("abc"))
            .toThrow(ValidationError);
    });

    it("should support optional strings", () => {
        expect(string().optional().parse(undefined))
            .toBeUndefined();
    });

    it("should support default strings", () => {
        expect(string().default("Paris").parse(undefined))
            .toBe("Paris");
    });
});