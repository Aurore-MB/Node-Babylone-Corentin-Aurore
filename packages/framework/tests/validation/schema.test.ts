import { describe, it, expect } from "vitest";
import { Schema } from "../../src/validation/schema.ts";
import { ValidationError } from "../../src/validation/validation-error.ts";
import type { ValidationResult } from "../../src/validation/types.ts";

class TestStringSchema extends Schema<string> {
    validate(
        value: unknown,
        field: string
    ): ValidationResult<string> {
        if (typeof value !== "string") {
            return {
                success: false,
                errors: [
                    {
                        field,
                        message: "Expected a string",
                        code: "INVALID_TYPE"
                    }
                ]
            };
        }

        return {
            success: true,
            data: value
        };
    }
}

describe("Schema", () => {
    const schema = new TestStringSchema();

    it("should parse valid data", () => {
        expect(schema.parse("Paris")).toBe("Paris");
    });

    it("should throw ValidationError for invalid data", () => {
        expect(() => schema.parse(123))
            .toThrow(ValidationError);
    });

    it("should safely parse valid data", () => {
        expect(schema.safeParse("Paris")).toEqual({
            success: true,
            data: "Paris"
        });
    });

    it("should safely return validation errors", () => {
        expect(schema.safeParse(123)).toEqual({
            success: false,
            errors: [
                {
                    field: "body",
                    message: "Expected a string",
                    code: "INVALID_TYPE"
                }
            ]
        });
    });

    it("should accept an undefined optional value", () => {
        expect(schema.optional().parse(undefined))
            .toBeUndefined();
    });

    it("should accept a valid optional value", () => {
        expect(schema.optional().parse("Paris"))
            .toBe("Paris");
    });

    it("should reject an invalid optional value", () => {
        expect(() => schema.optional().parse(123))
            .toThrow(ValidationError);
    });

    it("should use a default value", () => {
        expect(schema.default("Paris").parse(undefined))
            .toBe("Paris");
    });

    it("should keep a provided value", () => {
        expect(schema.default("Paris").parse("Londres"))
            .toBe("Londres");
    });

    it("should reject invalid provided data", () => {
        expect(() => schema.default("Paris").parse(123))
            .toThrow(ValidationError);
    });
});