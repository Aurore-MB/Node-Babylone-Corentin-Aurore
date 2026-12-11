import { describe, expect, it } from "vitest";
import { fakeConnection, table } from "../helpers/fake-database.ts";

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
