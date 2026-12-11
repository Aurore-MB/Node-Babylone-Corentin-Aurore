import { describe, expect, it } from "vitest";
import { quoteColumn, quoteIdentifier, quoteQualifiedIdentifier } from "../../src/database/identifier.ts";

describe("quoteIdentifier", () => {
    it("should quote a valid identifier", () => {
        expect(quoteIdentifier("journeys")).toBe('"journeys"');
        expect(quoteIdentifier("_user_id2")).toBe('"_user_id2"');
    });

    it("should accept an identifier of 63 characters", () => {
        const identifier = "a".repeat(63);
        expect(quoteIdentifier(identifier)).toBe(`"${identifier}"`);
    });

    it.each(["", "1table", "user name", "users;", 'users"', "users--", "été", "a".repeat(64)])("should reject %j", (identifier) => {
        expect(() => quoteIdentifier(identifier)).toThrow("Invalid SQL identifier");
    });
});

describe("quoteQualifiedIdentifier", () => {
    it("should quote each part of a qualified identifier", () => {
        expect(quoteQualifiedIdentifier("title")).toBe('"title"');
        expect(quoteQualifiedIdentifier("public.journeys")).toBe('"public"."journeys"');
    });

    it.each(["public.", ".journeys", "public..journeys", "journeys.*", "journeys; DROP TABLE users"])("should reject %j", (identifier) => {
        expect(() => quoteQualifiedIdentifier(identifier)).toThrow("Invalid SQL identifier");
    });
});

describe("quoteColumn", () => {
    it("should keep the star", () => {
        expect(quoteColumn("*")).toBe("*");
    });

    it("should quote a column", () => {
        expect(quoteColumn("journeys.title")).toBe('"journeys"."title"');
    });

    it("should reject an invalid column", () => {
        expect(() => quoteColumn("title, password")).toThrow("Invalid SQL identifier");
    });
});
