import { describe, expect, it } from "vitest";
import { QueryBuilder } from "../../src/database/query-builder.ts";
import { fakeConnection, table } from "../helpers/fake-database.ts";

const FRENCH_SEARCH = `to_tsvector('pg_catalog.french', COALESCE("title", '') || ' ' || COALESCE("description", '')) @@ plainto_tsquery('pg_catalog.french', $1)`;

describe("QueryBuilder - select", () => {
    it("should select every column by default", () => {
        expect(table().toSQL()).toEqual({ text: 'SELECT * FROM "journeys"', values: [] });
    });

    it("should accept a qualified table", () => {
        expect(table("public.journeys").toSQL().text).toBe('SELECT * FROM "public"."journeys"');
    });

    it("should reject an invalid table", () => {
        expect(() => table("journeys; DROP TABLE users")).toThrow("Invalid SQL identifier");
        expect(() => table("")).toThrow("Invalid SQL identifier");
    });

    it("should select the given columns", () => {
        expect(table().select("id", "journeys.title").toSQL().text).toBe('SELECT "id", "journeys"."title" FROM "journeys"');
        expect(table().select("*").toSQL().text).toBe('SELECT * FROM "journeys"');
    });

    it("should replace the previous selection", () => {
        expect(table().select("id").select("title").toSQL().text).toBe('SELECT "title" FROM "journeys"');
    });

    it("should reject an empty or invalid selection", () => {
        expect(() => table().select()).toThrow(RangeError);
        expect(() => table().select()).toThrow("At least one column is required");
        expect(() => table().select("id, password")).toThrow("Invalid SQL identifier");
    });

    it("should select a column with an alias", () => {
        expect(table().select("id").selectAs("journeys.title", "name").toSQL().text).toBe('SELECT "id", "journeys"."title" AS "name" FROM "journeys"');
    });

    it("should reject an invalid alias", () => {
        expect(() => table().selectAs("title", "name; --")).toThrow("Invalid SQL identifier");
        expect(() => table().selectAs("title", "t.name")).toThrow("Invalid SQL identifier");
    });
});

describe("QueryBuilder - aggregates", () => {
    it("should count every row by default", () => {
        expect(table().count().toSQL().text).toBe('SELECT COUNT(*) AS "count" FROM "journeys"');
    });

    it("should count a column with an alias", () => {
        expect(table().count("steps.id", "total").toSQL().text).toBe('SELECT COUNT("steps"."id") AS "total" FROM "journeys"');
    });

    it("should compute sum, avg, min and max with default aliases", () => {
        const query = table("steps").sum("distance").avg("distance").min("distance").max("distance");

        expect(query.toSQL().text).toBe('SELECT SUM("distance") AS "sum", AVG("distance") AS "avg", MIN("distance") AS "min", MAX("distance") AS "max" FROM "steps"');
    });

    it("should compute sum, avg, min and max with custom aliases", () => {
        const query = table("steps").sum("distance", "total").avg("distance", "average").min("distance", "shortest").max("distance", "longest");

        expect(query.toSQL().text).toBe('SELECT SUM("distance") AS "total", AVG("distance") AS "average", MIN("distance") AS "shortest", MAX("distance") AS "longest" FROM "steps"');
    });

    it("should reject an invalid column or alias", () => {
        expect(() => table().count("id) FROM users; --")).toThrow("Invalid SQL identifier");
        expect(() => table().sum("*")).toThrow("Invalid SQL identifier");
        expect(() => table().avg("distance", "a b")).toThrow("Invalid SQL identifier");
    });

    it("should group the rows", () => {
        const query = table("steps").select("journey_id").count("*", "steps_count").groupBy("journey_id");

        expect(query.toSQL().text).toBe('SELECT "journey_id", COUNT(*) AS "steps_count" FROM "steps" GROUP BY "journey_id"');
    });

    it("should add the columns of several groupBy calls", () => {
        expect(table().groupBy("user_id", "visibility").groupBy("journeys.title").toSQL().text).toBe('SELECT * FROM "journeys" GROUP BY "user_id", "visibility", "journeys"."title"');
    });

    it("should reject an empty or invalid grouping", () => {
        expect(() => table().groupBy()).toThrow(RangeError);
        expect(() => table().groupBy()).toThrow("At least one GROUP BY column is required");
        expect(() => table().groupBy("user_id; --")).toThrow("Invalid SQL identifier");
    });
});

describe("QueryBuilder - joins", () => {
    it("should build an inner join", () => {
        expect(table().innerJoin("steps", "steps.journey_id", "journeys.id").toSQL().text).toBe('SELECT * FROM "journeys" INNER JOIN "steps" ON "steps"."journey_id" = "journeys"."id"');
    });

    it("should build the outer joins", () => {
        expect(table().leftJoin("steps", "steps.journey_id", "journeys.id").toSQL().text).toContain('LEFT JOIN "steps" ON');
        expect(table().rightJoin("steps", "steps.journey_id", "journeys.id").toSQL().text).toContain('RIGHT JOIN "steps" ON');
        expect(table().fullJoin("steps", "steps.journey_id", "journeys.id").toSQL().text).toContain('FULL OUTER JOIN "steps" ON');
    });

    it("should keep several joins in order", () => {
        const query = table().innerJoin("users", "users.id", "journeys.user_id").leftJoin("public.steps", "steps.journey_id", "journeys.id");

        expect(query.toSQL().text).toBe('SELECT * FROM "journeys" INNER JOIN "users" ON "users"."id" = "journeys"."user_id" LEFT JOIN "public"."steps" ON "steps"."journey_id" = "journeys"."id"');
    });

    it("should reject an invalid table or column", () => {
        expect(() => table().innerJoin("steps; --", "steps.journey_id", "journeys.id")).toThrow("Invalid SQL identifier");
        expect(() => table().leftJoin("steps", "1 = 1 OR steps.id", "journeys.id")).toThrow("Invalid SQL identifier");
        expect(() => table().rightJoin("steps", "steps.journey_id", "journeys.id OR 1 = 1")).toThrow("Invalid SQL identifier");
    });
});

describe("QueryBuilder - conditions", () => {
    it("should filter with where and orWhere", () => {
        const query = table().where("visibility", "public").where("distance", ">=", 10).orWhere("user_id", 7);

        expect(query.toSQL()).toEqual({ text: 'SELECT * FROM "journeys" WHERE "visibility" = $1 AND "distance" >= $2 OR "user_id" = $3', values: ["public", 10, 7] });
    });

    it("should filter with groups", () => {
        const query = table()
            .whereGroup((group) => group.where("visibility", "public").orWhere("user_id", 7))
            .orWhereGroup((group) => group.where("deleted_at", null));

        expect(query.toSQL()).toEqual({ text: 'SELECT * FROM "journeys" WHERE ("visibility" = $1 OR "user_id" = $2) OR ("deleted_at" IS NULL)', values: ["public", 7] });
    });

    it("should keep a dangerous value as a parameter", () => {
        const value = "1 OR 1 = 1; DROP TABLE journeys; --";

        expect(table().where("title", value).toSQL()).toEqual({ text: 'SELECT * FROM "journeys" WHERE "title" = $1', values: [value] });
    });

    it("should reject an invalid column or operator", () => {
        const operator = JSON.parse('"; DROP TABLE journeys; --"');

        expect(() => table().where("title = '' OR 1", 1)).toThrow("Invalid SQL identifier");
        expect(() => table().orWhere("id", operator, 1)).toThrow("Invalid SQL comparison operator");
    });
});

describe("QueryBuilder - full-text search", () => {
    it("should search in french by default", () => {
        const query = table().whereFullText(["title", "description"], "voyage montagne");

        expect(query.toSQL()).toEqual({ text: `SELECT * FROM "journeys" WHERE ${FRENCH_SEARCH}`, values: ["voyage montagne"] });
    });

    it("should search in another language", () => {
        const query = table().whereFullText(["journeys.title"], "mountain", "english");

        expect(query.toSQL().text).toBe(`SELECT * FROM "journeys" WHERE to_tsvector('pg_catalog.english', COALESCE("journeys"."title", '')) @@ plainto_tsquery('pg_catalog.english', $1)`);
    });

    it("should combine the search with the conditions", () => {
        const query = table().where("visibility", "public").orWhere("user_id", 7).whereFullText(["title"], "paris", "simple").whereFullText(["description"], "alpes");

        expect(query.toSQL()).toEqual({
            text: `SELECT * FROM "journeys" WHERE ("visibility" = $1 OR "user_id" = $2) AND to_tsvector('pg_catalog.simple', COALESCE("title", '')) @@ plainto_tsquery('pg_catalog.simple', $3) AND to_tsvector('pg_catalog.french', COALESCE("description", '')) @@ plainto_tsquery('pg_catalog.french', $4)`,
            values: ["public", 7, "paris", "alpes"]
        });
    });

    it("should keep a dangerous search as a parameter", () => {
        const search = "'); DROP TABLE journeys; --";

        expect(table().whereFullText(["title", "description"], search).toSQL()).toEqual({ text: `SELECT * FROM "journeys" WHERE ${FRENCH_SEARCH}`, values: [search] });
    });

    it("should reject an empty list of columns, an invalid column or an unknown language", () => {
        const language = JSON.parse(`"french'); DROP TABLE journeys; --"`);

        expect(() => table().whereFullText([], "paris")).toThrow(RangeError);
        expect(() => table().whereFullText([], "paris")).toThrow("At least one full-text column is required");
        expect(() => table().whereFullText(["title || password"], "paris")).toThrow("Invalid SQL identifier");
        expect(() => table().whereFullText(["title"], "paris", language)).toThrow("Invalid full-text search language");
    });
});

describe("QueryBuilder - order and pagination", () => {
    it("should sort ascending by default", () => {
        expect(table().orderBy("title").toSQL().text).toBe('SELECT * FROM "journeys" ORDER BY "title" ASC');
    });

    it("should sort by several columns", () => {
        expect(table().orderBy("journeys.created_at", "desc").orderBy("id", "asc").toSQL().text).toBe('SELECT * FROM "journeys" ORDER BY "journeys"."created_at" DESC, "id" ASC');
    });

    it("should reject an invalid sort column or direction", () => {
        const direction = JSON.parse('"desc; DROP TABLE journeys"');

        expect(() => table().orderBy("title; --")).toThrow("Invalid SQL identifier");
        expect(() => table().orderBy("title", direction)).toThrow("Invalid SQL sort direction");
    });

    it("should bind limit and offset as parameters", () => {
        expect(table().limit(10).offset(20).toSQL()).toEqual({ text: 'SELECT * FROM "journeys" LIMIT $1 OFFSET $2', values: [10, 20] });
        expect(table().limit(0).toSQL()).toEqual({ text: 'SELECT * FROM "journeys" LIMIT $1', values: [0] });
        expect(table().offset(0).toSQL()).toEqual({ text: 'SELECT * FROM "journeys" OFFSET $1', values: [0] });
    });

    it.each([-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])("should reject %s as limit or offset", (value) => {
        expect(() => table().limit(value)).toThrow(RangeError);
        expect(() => table().limit(value)).toThrow("LIMIT must be an integer greater than or equal to 0");
        expect(() => table().offset(value)).toThrow("OFFSET must be an integer greater than or equal to 0");
    });

    it("should paginate", () => {
        expect(table().paginate(1).toSQL().values).toEqual([10, 0]);
        expect(table().paginate(3, 20).toSQL()).toEqual({ text: 'SELECT * FROM "journeys" LIMIT $1 OFFSET $2', values: [20, 40] });
    });

    it("should reject an invalid page or page size", () => {
        expect(() => table().paginate(0)).toThrow("Page must be an integer greater than or equal to 1");
        expect(() => table().paginate(1.5)).toThrow(RangeError);
        expect(() => table().paginate(1, 0)).toThrow("Page size must be an integer greater than or equal to 1");
    });
});

describe("QueryBuilder - complete query", () => {
    it("should write the clauses in the SQL order and number the parameters", () => {
        const query = table()
            .select("journeys.visibility")
            .count("steps.id", "steps_count")
            .leftJoin("steps", "steps.journey_id", "journeys.id")
            .where("journeys.user_id", 7)
            .whereFullText(["journeys.title"], "paris")
            .groupBy("journeys.visibility")
            .orderBy("journeys.visibility", "desc")
            .paginate(2, 5);

        expect(query.toSQL()).toEqual({
            text: `SELECT "journeys"."visibility", COUNT("steps"."id") AS "steps_count" FROM "journeys" LEFT JOIN "steps" ON "steps"."journey_id" = "journeys"."id" WHERE ("journeys"."user_id" = $1) AND to_tsvector('pg_catalog.french', COALESCE("journeys"."title", '')) @@ plainto_tsquery('pg_catalog.french', $2) GROUP BY "journeys"."visibility" ORDER BY "journeys"."visibility" DESC LIMIT $3 OFFSET $4`,
            values: [7, "paris", 5, 5]
        });
    });

    it("should not modify the original builder", () => {
        const base = table().where("visibility", "public");
        const page = base.orderBy("id").paginate(1, 10);
        const total = base.count();

        expect(base.toSQL()).toEqual({ text: 'SELECT * FROM "journeys" WHERE "visibility" = $1', values: ["public"] });
        expect(page.toSQL()).toEqual({ text: 'SELECT * FROM "journeys" WHERE "visibility" = $1 ORDER BY "id" ASC LIMIT $2 OFFSET $3', values: ["public", 10, 0] });
        expect(total.toSQL()).toEqual({ text: 'SELECT COUNT(*) AS "count" FROM "journeys" WHERE "visibility" = $1', values: ["public"] });
    });
});

describe("QueryBuilder - writes", () => {
    const selections: [string, QueryBuilder][] = [
        ["select", table().select("id")],
        ["count", table().count()],
        ["join", table().innerJoin("steps", "steps.journey_id", "journeys.id")],
        ["full-text search", table().whereFullText(["title"], "paris")],
        ["groupBy", table().groupBy("id")],
        ["orderBy", table().orderBy("id")],
        ["limit", table().limit(1)],
        ["offset", table().offset(1)]
    ];

    it.each(selections)("should refuse to write after %s", (_name, query) => {
        expect(() => query.insert({ title: "Paris" })).toThrow("INSERT cannot be combined with SELECT clauses");
        expect(() => query.where("id", 1).update({ title: "Paris" })).toThrow("UPDATE cannot be combined with SELECT clauses");
        expect(() => query.where("id", 1).delete()).toThrow("DELETE cannot be combined with SELECT clauses");
    });

    it("should refuse to insert with a condition", () => {
        expect(() => table().where("id", 1).insert({ title: "Paris" })).toThrow("INSERT cannot be combined with WHERE conditions");
    });
});

describe("QueryBuilder - execution", () => {
    it("should execute the query on the connection", async () => {
        const connection = fakeConnection([{ id: 1 }, { id: 2 }]);
        const result = await table("journeys", connection).where("visibility", "public").execute();

        expect(connection.query).toHaveBeenCalledWith('SELECT * FROM "journeys" WHERE "visibility" = $1', ["public"]);
        expect(result).toEqual({ rows: [{ id: 1 }, { id: 2 }], rowCount: 2, command: "SELECT" });
    });

    it("should return the rows with get", async () => {
        const connection = fakeConnection([{ id: 1 }, { id: 2 }]);

        expect(await table("journeys", connection).get()).toEqual([{ id: 1 }, { id: 2 }]);
    });

    it("should limit the query to one row with first", async () => {
        const connection = fakeConnection([{ id: 1 }]);
        const row = await table("journeys", connection).where("id", 1).first();

        expect(connection.query).toHaveBeenCalledWith('SELECT * FROM "journeys" WHERE "id" = $1 LIMIT $2', [1, 1]);
        expect(row).toEqual({ id: 1 });
    });

    it("should return undefined with first when there is no row", async () => {
        expect(await table().first()).toBeUndefined();
    });

    it("should let the connection error go up", async () => {
        const connection = fakeConnection();
        connection.query.mockRejectedValue(new Error("connection lost"));

        await expect(table("journeys", connection).get()).rejects.toThrow("connection lost");
    });
});
