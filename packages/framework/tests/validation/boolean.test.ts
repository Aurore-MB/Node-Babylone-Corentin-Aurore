import { describe, it, expect } from "vitest";
import { boolean } from "../../src/validation/boolean.ts";
import { ValidationError } from "../../src/validation/validation-error.ts";

describe("BooleanSchema", () => {

    it("should accept true", () => {
        expect(boolean().parse(true)).toBe(true);
    });

    it("should accept false", () => {
        expect(boolean().parse(false)).toBe(false);
    });

    it.each([
        "true",
        "false",
        1,
        0,
        null,
        undefined,
        {},
        []
    ])(
        "should reject a non-boolean value: %s",
        (value) => {
            expect(() => boolean().parse(value))
                .toThrow(ValidationError);
        }
    );

    it("should return detailed validation errors", () => {
        expect(boolean().safeParse("true")).toEqual({
            success: false,
            errors: [{
                field: "body",
                message: "Expected a boolean",
                code: "INVALID_TYPE"
            }]
        });
    });

    it("should preserve the field name", () => {
        expect(
            boolean().validate("true", "commentsEnabled")
        ).toEqual({
            success: false,
            errors: [{
                field: "commentsEnabled",
                message: "Expected a boolean",
                code: "INVALID_TYPE"
            }]
        });
    });

    it("should support optional booleans", () => {
        expect(boolean().optional().parse(undefined))
            .toBeUndefined();
    });

    it("should support a default true value", () => {
        expect(boolean().default(true).parse(undefined))
            .toBe(true);
    });

    it("should support a default false value", () => {
        expect(boolean().default(false).parse(undefined))
            .toBe(false);
    });

    it("should preserve false instead of using the default", () => {
        expect(boolean().default(true).parse(false))
            .toBe(false);
    });

    it("should preserve true instead of using the default", () => {
        expect(boolean().default(false).parse(true))
            .toBe(true);
    });
});