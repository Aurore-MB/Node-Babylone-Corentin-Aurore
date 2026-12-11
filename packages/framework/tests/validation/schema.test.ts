import { describe, expect, it } from "vitest";
import { HttpError } from "../../src/errors.ts";
import { failure, Schema, success, ValidationError } from "../../src/validation/schema.ts";
import type { ValidationResult } from "../../src/validation/schema.ts";

class TestStringSchema extends Schema<string> {
    validate(value: unknown, field: string): ValidationResult<string> {
        if (typeof value !== "string") {
            return failure([{ field, message: "Expected a string", code: "INVALID_TYPE" }]);
        }
        return success(value);
    }
}

describe("Schema", () => {
    const schema = new TestStringSchema();

    it("should parse valid data", () => {
        expect(schema.parse("Paris")).toBe("Paris");
    });

    it("should throw ValidationError for invalid data", () => {
        expect(() => schema.parse(123)).toThrow(ValidationError);
    });

    it("should safely parse valid data", () => {
        expect(schema.safeParse("Paris")).toEqual({ success: true, data: "Paris" });
    });

    it("should safely return validation errors", () => {
        expect(schema.safeParse(123)).toEqual({ success: false, errors: [{ field: "body", message: "Expected a string", code: "INVALID_TYPE" }] });
    });

    it("should accept an undefined optional value", () => {
        expect(schema.optional().parse(undefined)).toBeUndefined();
    });

    it("should accept a valid optional value", () => {
        expect(schema.optional().parse("Paris")).toBe("Paris");
    });

    it("should reject an invalid optional value", () => {
        expect(() => schema.optional().parse(123)).toThrow(ValidationError);
    });

    it("should use a default value", () => {
        expect(schema.default("Paris").parse(undefined)).toBe("Paris");
    });

    it("should keep a provided value", () => {
        expect(schema.default("Paris").parse("Londres")).toBe("Londres");
    });

    it("should reject invalid provided data", () => {
        expect(() => schema.default("Paris").parse(123)).toThrow(ValidationError);
    });
});

describe("ValidationError", () => {
    it("should create a validation error with status 422", () => {
        const errors = [{ field: "title", message: "Expected a string", code: "INVALID_TYPE" }];
        const error = new ValidationError(errors);

        expect(error.status).toBe(422);
        expect(error.code).toBe("VALIDATION_ERROR");
        expect(error.message).toBe("Validation failed");
        expect(error.name).toBe("ValidationError");
        expect(error.details).toEqual(errors);
    });

    it("should be an instance of HttpError", () => {
        const error = new ValidationError([]);

        expect(error).toBeInstanceOf(HttpError);
        expect(error).toBeInstanceOf(Error);
    });
});
