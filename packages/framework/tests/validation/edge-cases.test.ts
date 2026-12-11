import { describe, expect, it } from "vitest";
import { v, ValidationError } from "@node-project/framework";

describe("Validation edge cases", () => {
    it("should preserve whitespace in strings", () => {
        expect(v.string().parse("   ")).toBe("   ");
    });

    it("should reject null for optional strings", () => {
        expect(() => v.string().optional().parse(null)).toThrow(ValidationError);
    });

    it("should reject null instead of using a default", () => {
        expect(() => v.string().default("Paris").parse(null)).toThrow(ValidationError);
    });

    it("should preserve empty strings instead of defaults", () => {
        expect(v.string().default("Paris").parse("")).toBe("");
    });

    it("should preserve zero instead of defaults", () => {
        expect(v.number().default(10).parse(0)).toBe(0);
    });

    it("should preserve empty arrays instead of defaults", () => {
        expect(v.array(v.string()).default(["Paris"]).parse([])).toEqual([]);
    });

    it("should create independent default arrays", () => {
        const schema = v.array(v.string()).default(["Paris"]);
        schema.parse(undefined).push("Rome");

        expect(schema.parse(undefined)).toEqual(["Paris"]);
    });

    it("should create independent default objects", () => {
        const schema = v.object({ title: v.string() }).default({ title: "Paris" });
        schema.parse(undefined).title = "Rome";

        expect(schema.parse(undefined).title).toBe("Paris");
    });

    it("should remove all fields for an empty object schema", () => {
        expect(v.object({}).parse({ title: "Paris", role: "admin", id: 999 })).toEqual({});
    });

    it("should reject null in nested optional objects", () => {
        const schema = v.object({ address: v.object({ city: v.string() }).optional() });

        expect(() => schema.parse({ address: null })).toThrow(ValidationError);
    });

    it("should validate nested default fields", () => {
        const schema = v.object({ settings: v.object({ active: v.boolean().default(true) }) });

        expect(schema.parse({ settings: {} })).toEqual({ settings: { active: true } });
    });

    it("should remain reusable after a validation failure", () => {
        const schema = v.object({ title: v.string() });

        expect(() => schema.parse({ title: 123 })).toThrow(ValidationError);
        expect(schema.parse({ title: "Paris" })).toEqual({ title: "Paris" });
    });

    it("should not accumulate errors between validations", () => {
        const schema = v.string().min(3);
        const first = schema.safeParse("a");
        const second = schema.safeParse("b");

        expect(first).toEqual(second);
        expect(second).toEqual({ success: false, errors: [{ field: "body", message: "Minimum length is 3", code: "TOO_SHORT" }] });
    });
});
