import { describe, expect, it } from "vitest";
import { fakeConnection, table } from "../helpers/fake-database.ts";

describe("UpdateBuilder", () => {
    it("should update the rows matching the condition", () => {
        const query = table().where("id", 1).update({ title: "Tokyo", visibility: "private" });

        expect(query.toSQL()).toEqual({ text: 'UPDATE "journeys" SET "title" = $1, "visibility" = $2 WHERE "id" = $3', values: ["Tokyo", "private", 1] });
    });

    it("should accept a qualified table and grouped conditions", () => {
        const query = table("public.journeys")
            .where("user_id", 7)
            .whereGroup((group) => group.where("visibility", "public").orWhere("visibility", "draft"))
            .update({ description: null });

        expect(query.toSQL()).toEqual({
            text: 'UPDATE "public"."journeys" SET "description" = $1 WHERE "user_id" = $2 AND ("visibility" = $3 OR "visibility" = $4)',
            values: [null, 7, "public", "draft"]
        });
    });

    it("should refuse to update without condition", () => {
        expect(() => table().update({ title: "Tokyo" })).toThrow("UPDATE requires at least one WHERE condition");
    });

    it("should reject empty data", () => {
        expect(() => table().where("id", 1).update({}).toSQL()).toThrow(RangeError);
        expect(() => table().where("id", 1).update({}).toSQL()).toThrow("Update data cannot be empty");
    });

    it("should reject an invalid column", () => {
        expect(() => table().where("id", 1).update({ "title = 'x', role": "admin" }).toSQL()).toThrow("Invalid SQL identifier");
    });

    it("should keep a dangerous value as a parameter", () => {
        const title = "x' WHERE 1 = 1; --";
        const query = table().where("id", 1).update({ title });

        expect(query.toSQL()).toEqual({ text: 'UPDATE "journeys" SET "title" = $1 WHERE "id" = $2', values: [title, 1] });
    });

    it("should add RETURNING without modifying the original builder", () => {
        const query = table().where("id", 1).update({ title: "Tokyo" });

        expect(query.returning("id", "title").toSQL().text).toBe('UPDATE "journeys" SET "title" = $1 WHERE "id" = $2 RETURNING "id", "title"');
        expect(query.toSQL().text).toBe('UPDATE "journeys" SET "title" = $1 WHERE "id" = $2');
    });

    it("should reject an empty RETURNING", () => {
        expect(() => table().where("id", 1).update({ title: "Tokyo" }).returning().toSQL()).toThrow("At least one RETURNING column is required");
    });

    it("should execute the query on the connection", async () => {
        const connection = fakeConnection([{ id: 1, title: "Tokyo" }], "UPDATE");
        const row = await table("journeys", connection).where("id", 1).update({ title: "Tokyo" }).returning("*").first();

        expect(connection.query).toHaveBeenCalledWith('UPDATE "journeys" SET "title" = $1 WHERE "id" = $2 RETURNING *', ["Tokyo", 1]);
        expect(row).toEqual({ id: 1, title: "Tokyo" });
    });
});
