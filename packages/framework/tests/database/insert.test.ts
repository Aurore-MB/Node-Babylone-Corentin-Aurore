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
