import { describe, expect, expectTypeOf, it } from "vitest";
import { enumeration } from "../../src/validation/enum.ts";
import { ValidationError } from "../../src/validation/validation-error.ts";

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
