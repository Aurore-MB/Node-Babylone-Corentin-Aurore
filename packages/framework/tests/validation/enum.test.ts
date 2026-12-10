import { describe, it, expect, expectTypeOf } from "vitest";
import { enumeration } from "../../src/validation/enum.ts";
import { ValidationError } from "../../src/validation/validation-error.ts";

describe("EnumSchema", () => {

    it("should accept the first allowed value", () => {
        const schema = enumeration(["public", "private"]);

        expect(schema.parse("public")).toBe("public");
    });

    it("should accept the last allowed value", () => {
        const schema = enumeration(["public", "private"]);

        expect(schema.parse("private")).toBe("private");
    });

    it.each([
        "unknown",
        "PUBLIC",
        "",
        123,
        true,
        null,
        undefined,
        {},
        []
    ])(
        "should reject a disallowed value: %s",
        (value) => {
            const schema = enumeration([
                "public",
                "private"
            ]);

            expect(() => schema.parse(value))
                .toThrow(ValidationError);
        }
    );

    it("should return detailed validation errors", () => {
        const schema = enumeration(["public", "private"]);

        expect(schema.safeParse("unknown")).toEqual({
            success: false,
            errors: [{
                field: "body",
                message: "Expected one of: public, private",
                code: "INVALID_ENUM_VALUE"
            }]
        });
    });

    it("should preserve the field name", () => {
        const schema = enumeration(["public", "private"]);

        expect(
            schema.validate("unknown", "visibility")
        ).toEqual({
            success: false,
            errors: [{
                field: "visibility",
                message: "Expected one of: public, private",
                code: "INVALID_ENUM_VALUE"
            }]
        });
    });

    it("should accept numeric enumeration values", () => {
        const schema = enumeration([1, 2, 3]);

        expect(schema.parse(2)).toBe(2);
    });

    it("should reject a numeric string", () => {
        const schema = enumeration([1, 2, 3]);

        expect(() => schema.parse("2"))
            .toThrow(ValidationError);
    });

    it("should accept boolean enumeration values", () => {
        const schema = enumeration([true, false]);

        expect(schema.parse(true)).toBe(true);
        expect(schema.parse(false)).toBe(false);
    });

    it("should accept mixed enumeration values", () => {
        const schema = enumeration(["public", 1, true]);

        expect(schema.parse("public")).toBe("public");
        expect(schema.parse(1)).toBe(1);
        expect(schema.parse(true)).toBe(true);
    });

    it("should reject an empty enumeration", () => {
        expect(() => enumeration([]))
            .toThrow(RangeError);
    });

    it("should copy the original values", () => {
        const values = ["public", "private"];
        const schema = enumeration(values);

        values.push("unknown");

        expect(() => schema.parse("unknown"))
            .toThrow(ValidationError);
    });

    it("should support optional enumerations", () => {
        const schema = enumeration(["public", "private"])
            .optional();

        expect(schema.parse(undefined))
            .toBeUndefined();
    });

    it("should support default enumeration values", () => {
        const schema = enumeration(["public", "private"])
            .default("private");

        expect(schema.parse(undefined))
            .toBe("private");
    });

    it("should preserve a provided value", () => {
        const schema = enumeration(["public", "private"])
            .default("private");

        expect(schema.parse("public"))
            .toBe("public");
    });

    it("should infer the exact output type", () => {
        const schema = enumeration(["public", "private"]);

        const result = schema.parse("public");

        expectTypeOf(result)
            .toEqualTypeOf<"public" | "private">();
    });
});