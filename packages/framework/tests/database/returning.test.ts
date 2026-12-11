import { describe, expect, it } from "vitest";
import { compileReturning } from "../../src/database/returning.ts";

describe("compileReturning", () => {
    it("should return nothing without columns", () => {
        expect(compileReturning(undefined)).toBe("");
    });

    it("should quote the returned columns", () => {
        expect(compileReturning(["id", "title"])).toBe(' RETURNING "id", "title"');
    });

    it("should accept the star", () => {
        expect(compileReturning(["*"])).toBe(" RETURNING *");
    });

    it("should reject an empty list", () => {
        expect(() => compileReturning([])).toThrow(RangeError);
        expect(() => compileReturning([])).toThrow("At least one RETURNING column is required");
    });

    it("should reject an invalid column", () => {
        expect(() => compileReturning(["id; DROP TABLE users"])).toThrow("Invalid SQL identifier");
    });
});
