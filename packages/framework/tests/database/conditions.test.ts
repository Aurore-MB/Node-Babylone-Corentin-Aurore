import { describe, expect, it } from "vitest";
import { ConditionBuilder } from "../../src/database/conditions.ts";
import { ParameterBuilder } from "../../src/database/parameters.ts";
import type { ComparisonOperator } from "../../src/database/types.ts";

const operators: ComparisonOperator[] = ["=", "!=", ">", "<", ">=", "<=", "LIKE", "ILIKE"];

function compile(conditions: ConditionBuilder) {
    const parameters = new ParameterBuilder();
    return { text: conditions.toSQL(parameters), values: parameters.values };
}

describe("ConditionBuilder", () => {
    it("should start empty", () => {
        const conditions = new ConditionBuilder();

        expect(conditions.isEmpty()).toBe(true);
        expect(compile(conditions)).toEqual({ text: "", values: [] });
    });

    it("should compare with = by default", () => {
        const conditions = new ConditionBuilder().where("visibility", "public");

        expect(conditions.isEmpty()).toBe(false);
        expect(compile(conditions)).toEqual({ text: '"visibility" = $1', values: ["public"] });
    });

    it.each(operators)("should accept the operator %s", (operator) => {
        const conditions = new ConditionBuilder().where("distance", operator, 10);

        expect(compile(conditions)).toEqual({ text: `"distance" ${operator} $1`, values: [10] });
    });

    it("should chain conditions with AND and OR", () => {
        const conditions = new ConditionBuilder().where("visibility", "public").where("distance", ">", 10).orWhere("user_id", 7);

        expect(compile(conditions)).toEqual({ text: '"visibility" = $1 AND "distance" > $2 OR "user_id" = $3', values: ["public", 10, 7] });
    });

    it("should accept a qualified column", () => {
        expect(compile(new ConditionBuilder().where("journeys.id", 1)).text).toBe('"journeys"."id" = $1');
    });

    it("should compile null as IS NULL and IS NOT NULL", () => {
        const conditions = new ConditionBuilder().where("deleted_at", null).orWhere("description", "!=", null);

        expect(compile(conditions)).toEqual({ text: '"deleted_at" IS NULL OR "description" IS NOT NULL', values: [] });
    });

    it("should reject another operator with null", () => {
        expect(() => new ConditionBuilder().where("distance", ">", null)).toThrow("Invalid comparison with null");
    });

    it("should reject an unknown operator", () => {
        const operator = JSON.parse('"= 1 OR 1 ="');

        expect(() => new ConditionBuilder().where("id", operator, 1)).toThrow("Invalid SQL comparison operator");
    });

    it("should reject an invalid column", () => {
        expect(() => new ConditionBuilder().where("id = 1 OR 1", 1)).toThrow("Invalid SQL identifier");
        expect(() => new ConditionBuilder().orWhere("id; DROP TABLE users", 1)).toThrow("Invalid SQL identifier");
    });

    it("should keep a dangerous value as a parameter", () => {
        const value = "'; DROP TABLE users; --";

        expect(compile(new ConditionBuilder().where("title", value))).toEqual({ text: '"title" = $1', values: [value] });
    });

    it("should wrap a group in parentheses", () => {
        const conditions = new ConditionBuilder()
            .where("visibility", "public")
            .whereGroup((group) => group.where("distance", "<", 5).orWhere("distance", ">", 50));

        expect(compile(conditions)).toEqual({ text: '"visibility" = $1 AND ("distance" < $2 OR "distance" > $3)', values: ["public", 5, 50] });
    });

    it("should connect a group with OR", () => {
        const conditions = new ConditionBuilder()
            .where("visibility", "public")
            .orWhereGroup((group) => group.where("user_id", 7).where("visibility", "private"));

        expect(compile(conditions)).toEqual({ text: '"visibility" = $1 OR ("user_id" = $2 AND "visibility" = $3)', values: ["public", 7, "private"] });
    });

    it("should accept a group first and nested groups", () => {
        const conditions = new ConditionBuilder()
            .whereGroup((group) => group.where("a", 1).orWhereGroup((nested) => nested.where("b", 2).where("c", 3)))
            .where("d", 4);

        expect(compile(conditions)).toEqual({ text: '("a" = $1 OR ("b" = $2 AND "c" = $3)) AND "d" = $4', values: [1, 2, 3, 4] });
    });

    it("should reject an empty group", () => {
        expect(() => new ConditionBuilder().whereGroup((group) => group)).toThrow("Condition group cannot be empty");
        expect(() => new ConditionBuilder().orWhereGroup((group) => group)).toThrow("Condition group cannot be empty");
    });

    it("should not modify the original builder", () => {
        const base = new ConditionBuilder().where("visibility", "public");
        base.where("distance", ">", 10);
        base.whereGroup((group) => group.where("id", 1));

        expect(compile(base)).toEqual({ text: '"visibility" = $1', values: ["public"] });
    });
});
