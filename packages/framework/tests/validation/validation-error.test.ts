import { describe, it, expect } from "vitest";
import { HttpError } from "../../src/errors.ts";
import { ValidationError } from "../../src/validation/validation-error.ts";

describe("ValidationError", () => {
    it("should create a validation error with status 422", () => {
        const errors = [
            {
                field: "title",
                message: "Expected a string",
                code: "INVALID_TYPE"
            }
        ];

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