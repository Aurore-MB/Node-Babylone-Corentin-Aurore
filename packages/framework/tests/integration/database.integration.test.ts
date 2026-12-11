import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DatabaseClient } from "../../src/database/client.ts";

const connectionString = process.env.TEST_DATABASE_URL ?? "";
const schema = `qb_test_${randomUUID().replaceAll("-", "")}`;
const journeys = `${schema}.journeys`;
const steps = `${schema}.steps`;

interface Journey {
    id: number;
    title: string;
    description: string | null;
    visibility: string;
}

describe.skipIf(connectionString === "")("PostgreSQL integration", () => {
    let db: DatabaseClient;
    let setup: pg.Pool;

    beforeAll(async () => {
        setup = new pg.Pool({ connectionString });
        db = new DatabaseClient({ connectionString });
        await setup.query(`CREATE SCHEMA "${schema}"`);
        await setup.query(`CREATE TABLE "${schema}"."journeys" (
            id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
            title TEXT NOT NULL,
            description TEXT,
            visibility TEXT NOT NULL DEFAULT 'public'
        )`);
        await setup.query(`CREATE TABLE "${schema}"."steps" (
            id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
            journey_id INTEGER NOT NULL REFERENCES "${schema}"."journeys"(id) ON DELETE CASCADE,
            title TEXT NOT NULL,
            distance INTEGER NOT NULL CHECK (distance >= 0)
        )`);
    });

    afterAll(async () => {
        await db.close();
        await setup.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
        await setup.end();
    });

    async function createJourney(title: string, description: string | null = null): Promise<Journey> {
        const journey = await db.table(journeys).insert({ title, description }).returning("*").first<Journey>();
        if (journey === undefined) {
            throw new Error("Journey creation failed");
        }
        return journey;
    }

    async function createSteps(journeyId: number, distances: number[]): Promise<void> {
        const rows = distances.map((distance) => ({ journey_id: journeyId, title: `Step ${distance}`, distance }));
        await db.table(steps).insert(rows).execute();
    }

    it("should connect to PostgreSQL", async () => {
        await expect(db.connect()).resolves.toBeUndefined();
    });

    it("should execute INSERT and SELECT", async () => {
        const journey = await createJourney("Voyage à Paris");

        const found = await db.table(journeys).where("id", journey.id).first<Journey>();

        expect(found).toEqual({ id: journey.id, title: "Voyage à Paris", description: null, visibility: "public" });
    });

    it("should execute UPDATE", async () => {
        const journey = await createJourney("Voyage à Tokyo");

        const updated = await db.table(journeys).where("id", journey.id).update({ title: "Voyage à Kyoto", visibility: "private" }).returning("*").first<Journey>();

        expect(updated).toEqual({ id: journey.id, title: "Voyage à Kyoto", description: null, visibility: "private" });
    });

    it("should execute DELETE", async () => {
        const journey = await createJourney("Voyage à supprimer");

        const result = await db.table(journeys).where("id", journey.id).delete().execute();

        expect(result.rowCount).toBe(1);
        expect(await db.table(journeys).where("id", journey.id).first()).toBeUndefined();
    });

    it("should execute INNER JOIN", async () => {
        const journey = await createJourney("Voyage avec étapes");
        await createSteps(journey.id, [10, 20]);

        const rows = await db.table(journeys)
            .select(`${journeys}.title`)
            .selectAs(`${steps}.distance`, "distance")
            .innerJoin(steps, `${steps}.journey_id`, `${journeys}.id`)
            .where(`${journeys}.id`, journey.id)
            .orderBy(`${steps}.distance`)
            .get();

        expect(rows).toEqual([{ title: "Voyage avec étapes", distance: 10 }, { title: "Voyage avec étapes", distance: 20 }]);
    });

    it("should execute LEFT JOIN", async () => {
        const journey = await createJourney("Voyage sans étape");

        const rows = await db.table(journeys)
            .select(`${journeys}.title`)
            .selectAs(`${steps}.distance`, "distance")
            .leftJoin(steps, `${steps}.journey_id`, `${journeys}.id`)
            .where(`${journeys}.id`, journey.id)
            .get();

        expect(rows).toEqual([{ title: "Voyage sans étape", distance: null }]);
    });

    it("should execute COUNT, SUM, AVG, MIN and MAX", async () => {
        const journey = await createJourney("Voyage chiffré");
        await createSteps(journey.id, [10, 20, 60]);

        const row = await db.table(steps).where("journey_id", journey.id).count().sum("distance").avg("distance").min("distance").max("distance").first();

        expect(Number(row?.count)).toBe(3);
        expect(Number(row?.sum)).toBe(90);
        expect(Number(row?.avg)).toBe(30);
        expect(row?.min).toBe(10);
        expect(row?.max).toBe(60);
    });

    it("should execute GROUP BY", async () => {
        const first = await createJourney("Premier groupe");
        const second = await createJourney("Second groupe");
        await createSteps(first.id, [10, 20]);
        await createSteps(second.id, [5]);

        const rows = await db.table(steps)
            .select("journey_id")
            .sum("distance", "total")
            .whereGroup((group) => group.where("journey_id", first.id).orWhere("journey_id", second.id))
            .groupBy("journey_id")
            .orderBy("journey_id")
            .get();

        expect(rows.map((row) => [row.journey_id, Number(row.total)])).toEqual([[first.id, 30], [second.id, 5]]);
    });

    it("should execute pagination", async () => {
        const visibility = `page_${randomUUID()}`;
        await db.table(journeys).insert([{ title: "A", visibility }, { title: "B", visibility }, { title: "C", visibility }]).execute();
        const list = db.table(journeys).where("visibility", visibility);

        const page = await list.select("title").orderBy("title").paginate(2, 2).get();
        const total = await list.count().first();

        expect(page).toEqual([{ title: "C" }]);
        expect(Number(total?.count)).toBe(3);
    });

    it("should execute full-text search", async () => {
        const journey = await createJourney("Voyage dans les Alpes", "Découverte des montagnes");
        const list = db.table(journeys).where("id", journey.id);

        expect(await list.whereFullText(["title", "description"], "voyage montagne").first<Journey>()).toEqual(journey);
        expect(await list.whereFullText(["title", "description"], "plage").first()).toBeUndefined();
    });

    it("should search when a column is null", async () => {
        const journey = await createJourney("Découverte de Paris");

        const found = await db.table(journeys).where("id", journey.id).whereFullText(["title", "description"], "Paris", "simple").first<Journey>();

        expect(found).toEqual(journey);
    });

    it("should commit a transaction", async () => {
        const journeyId = await db.transaction(async (transaction) => {
            const journey = await transaction.table(journeys).insert({ title: "Voyage validé" }).returning("id").first<{ id: number }>();
            if (journey === undefined) {
                throw new Error("Journey creation failed");
            }
            await transaction.table(steps).insert({ journey_id: journey.id, title: "Départ", distance: 12 }).execute();
            return journey.id;
        });

        expect(await db.table(journeys).where("id", journeyId).get()).toHaveLength(1);
        expect(await db.table(steps).where("journey_id", journeyId).get()).toHaveLength(1);
    });

    it("should roll back a failed transaction", async () => {
        const title = `Voyage annulé ${randomUUID()}`;

        await expect(db.transaction(async (transaction) => {
            const journey = await transaction.table(journeys).insert({ title }).returning("id").first<{ id: number }>();
            await transaction.table(steps).insert({ journey_id: journey?.id ?? 0, title: "Distance invalide", distance: -1 }).execute();
        })).rejects.toThrow("violates check constraint");

        expect(await db.table(journeys).where("title", title).get()).toEqual([]);
    });

    it("should reject a query after the end of the transaction", async () => {
        const builder = await db.transaction(async (transaction) => transaction.table(journeys));

        await expect(builder.get()).rejects.toThrow("Transaction is no longer active");
    });

    it("should store special characters safely", async () => {
        const title = "L'été à Paris'); DROP TABLE journeys; --";
        const journey = await createJourney(title);

        const found = await db.table(journeys).where("id", journey.id).where("title", title).first<Journey>();

        expect(found?.title).toBe(title);
    });

    it("should reject an invalid table", () => {
        expect(() => db.table("invalid table;")).toThrow("Invalid SQL identifier");
    });
});
