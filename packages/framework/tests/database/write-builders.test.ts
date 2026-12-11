import { describe, expect, it } from "vitest";
import { fakeConnection, table } from "../helpers/fake-database.ts";

describe("InsertBuilder", () => {
    it("should insert one row", () => {
        const query = table().insert({ title: "Paris", visibility: "public" });

        expect(query.toSQL()).toEqual({ text: 'INSERT INTO "journeys" ("title", "visibility") VALUES ($1, $2)', values: ["Paris", "public"] });
    });

    it("should insert several rows", () => {
        const query = table().insert([{ title: "Paris", distance: 10 }, { title: "Tokyo", distance: 20 }]);

        expect(query.toSQL()).toEqual({ text: 'INSERT INTO "journeys" ("title", "distance") VALUES ($1, $2), ($3, $4)', values: ["Paris", 10, "Tokyo", 20] });
    });

    it("should accept a qualified table", () => {
        expect(table("public.journeys").insert({ title: "Paris" }).toSQL().text).toBe('INSERT INTO "public"."journeys" ("title") VALUES ($1)');
    });

    it("should bind null, boolean and date values", () => {
        const date = new Date("2026-01-01T00:00:00.000Z");
        const query = table().insert({ description: null, published: true, created_at: date });

        expect(query.toSQL().values).toEqual([null, true, date]);
    });

    it("should keep a dangerous value as a parameter", () => {
        const title = "'); DROP TABLE journeys; --";
        const query = table().insert({ title });

        expect(query.toSQL()).toEqual({ text: 'INSERT INTO "journeys" ("title") VALUES ($1)', values: [title] });
    });

    it("should add RETURNING", () => {
        expect(table().insert({ title: "Paris" }).returning("id", "title").toSQL().text).toBe('INSERT INTO "journeys" ("title") VALUES ($1) RETURNING "id", "title"');
        expect(table().insert({ title: "Paris" }).returning("*").toSQL().text).toBe('INSERT INTO "journeys" ("title") VALUES ($1) RETURNING *');
    });

    it("should not modify the original builder with returning", () => {
        const query = table().insert({ title: "Paris" });
        query.returning("id");

        expect(query.toSQL().text).toBe('INSERT INTO "journeys" ("title") VALUES ($1)');
    });

    it("should reject an empty RETURNING", () => {
        expect(() => table().insert({ title: "Paris" }).returning().toSQL()).toThrow("At least one RETURNING column is required");
    });

    it("should reject an empty list of rows", () => {
        expect(() => table().insert([]).toSQL()).toThrow(RangeError);
        expect(() => table().insert([]).toSQL()).toThrow("At least one insert row is required");
    });

    it("should reject an empty row", () => {
        expect(() => table().insert({}).toSQL()).toThrow(RangeError);
        expect(() => table().insert({}).toSQL()).toThrow("Insert row cannot be empty");
    });

    it("should reject rows with different columns", () => {
        expect(() => table().insert([{ title: "Paris" }, { name: "Tokyo" }]).toSQL()).toThrow("Insert rows must contain the same columns");
        expect(() => table().insert([{ title: "Paris" }, { title: "Tokyo", distance: 20 }]).toSQL()).toThrow("Insert rows must contain the same columns");
    });

    it("should reject an invalid column", () => {
        expect(() => table().insert({ "title) VALUES ('x'); --": "Paris" }).toSQL()).toThrow("Invalid SQL identifier");
    });

    it("should execute the query on the connection", async () => {
        const connection = fakeConnection([{ id: 1 }], "INSERT");
        const result = await table("journeys", connection).insert({ title: "Paris" }).returning("id").execute();

        expect(connection.query).toHaveBeenCalledWith('INSERT INTO "journeys" ("title") VALUES ($1) RETURNING "id"', ["Paris"]);
        expect(result).toEqual({ rows: [{ id: 1 }], rowCount: 1, command: "INSERT" });
    });

    it("should return the rows with get and the first row with first", async () => {
        const connection = fakeConnection([{ id: 1 }, { id: 2 }], "INSERT");
        const query = table("journeys", connection).insert([{ title: "Paris" }, { title: "Tokyo" }]).returning("id");

        expect(await query.get()).toEqual([{ id: 1 }, { id: 2 }]);
        expect(await query.first()).toEqual({ id: 1 });
    });

    it("should return undefined with first when there is no row", async () => {
        expect(await table().insert({ title: "Paris" }).first()).toBeUndefined();
    });
});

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

describe("DeleteBuilder", () => {
    it("should delete the rows matching the condition", () => {
        const query = table().where("id", 1).delete();

        expect(query.toSQL()).toEqual({ text: 'DELETE FROM "journeys" WHERE "id" = $1', values: [1] });
    });

    it("should accept a qualified table and several conditions", () => {
        const query = table("public.journeys").where("user_id", 7).orWhere("visibility", "draft").delete();

        expect(query.toSQL()).toEqual({ text: 'DELETE FROM "public"."journeys" WHERE "user_id" = $1 OR "visibility" = $2', values: [7, "draft"] });
    });

    it("should refuse to delete without condition", () => {
        expect(() => table().delete()).toThrow("DELETE requires at least one WHERE condition");
    });

    it("should keep a dangerous value as a parameter", () => {
        const title = "x' OR '1' = '1";
        const query = table().where("title", title).delete();

        expect(query.toSQL()).toEqual({ text: 'DELETE FROM "journeys" WHERE "title" = $1', values: [title] });
    });

    it("should add RETURNING without modifying the original builder", () => {
        const query = table().where("id", 1).delete();

        expect(query.returning("id").toSQL().text).toBe('DELETE FROM "journeys" WHERE "id" = $1 RETURNING "id"');
        expect(query.toSQL().text).toBe('DELETE FROM "journeys" WHERE "id" = $1');
    });

    it("should reject an empty or invalid RETURNING", () => {
        expect(() => table().where("id", 1).delete().returning().toSQL()).toThrow("At least one RETURNING column is required");
        expect(() => table().where("id", 1).delete().returning("id; --").toSQL()).toThrow("Invalid SQL identifier");
    });

    it("should execute the query on the connection", async () => {
        const connection = fakeConnection([], "DELETE");
        const result = await table("journeys", connection).where("id", 1).delete().execute();

        expect(connection.query).toHaveBeenCalledWith('DELETE FROM "journeys" WHERE "id" = $1', [1]);
        expect(result).toEqual({ rows: [], rowCount: 0, command: "DELETE" });
    });
});
