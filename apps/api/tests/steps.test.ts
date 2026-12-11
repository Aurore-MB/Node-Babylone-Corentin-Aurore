import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bodyParser, createKernel, errorHandler } from "@node-project/framework";
import type { MiddlewareFn } from "@node-project/framework";
import { config } from "../src/config.ts";
import "../src/routes.ts";

const connectionString = process.env.TEST_DATABASE_URL ?? "";
const schema = `steps_test_${randomUUID().replaceAll("-", "")}`;
const port = 8791;
const owner = randomUUID();
const journey = randomUUID();
const otherJourney = randomUUID();
const png = Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), Buffer.from("fake png content")]);

const fakeAuth: MiddlewareFn = async (ctx, next) => {
    const userId = ctx.headers["x-test-user"];
    if (typeof userId === "string") {
        ctx.user = { id: userId, role: "user" };
    }
    await next();
};

async function addStep(journeyId: string, title: string, position: string, options: { user?: string; date?: string; photo?: Buffer } = {}): Promise<number> {
    const form = new FormData();
    form.append("title", title);
    form.append("description", "Une belle journée");
    form.append("position", position);
    form.append("date", options.date ?? "2026-07-14");
    form.append("photo", new Blob([new Uint8Array(options.photo ?? png)]), "../../photo.png");
    const response = await fetch(`http://127.0.0.1:${port}/v1/journeys/${journeyId}/steps`, { method: "POST", headers: { "x-test-user": options.user ?? owner }, body: form });
    return response.status;
}

async function moveStep(journeyId: string, stepId: string, position: number, user = owner): Promise<number> {
    const headers = { "x-test-user": user, "content-type": "application/json" };
    const response = await fetch(`http://127.0.0.1:${port}/v1/journeys/${journeyId}/steps/${stepId}/position`, { method: "PATCH", headers, body: JSON.stringify({ position }) });
    return response.status;
}

describe.skipIf(connectionString === "")("Steps", () => {
    const setup = new pg.Client({ connectionString });
    let uploadDir: string;
    let kernel: ReturnType<typeof createKernel>;

    async function titles(journeyId = journey): Promise<string> {
        const result = await setup.query("SELECT title, position FROM steps WHERE journey_id = $1 ORDER BY position", [journeyId]);
        return result.rows.map((row) => `${row.position}:${row.title}`).join(" ");
    }

    async function stepId(title: string): Promise<string> {
        const result = await setup.query("SELECT id FROM steps WHERE title = $1", [title]);
        return result.rows[0].id;
    }

    beforeAll(async () => {
        await setup.connect();
        await setup.query(`CREATE SCHEMA "${schema}"`);
        await setup.query(`SET search_path TO "${schema}"`);
        await setup.query("CREATE TABLE journeys (id UUID PRIMARY KEY, author_id UUID NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now())");
        await setup.query(await readFile(new URL("../sql/steps.sql", import.meta.url), "utf8"));
        await setup.query("INSERT INTO journeys (id, author_id) VALUES ($1, $3), ($2, $3)", [journey, otherJourney, owner]);

        uploadDir = await mkdtemp(join(tmpdir(), "steps-"));
        const databaseUrl = `${connectionString}?options=-c%20search_path%3D${schema}`;
        kernel = createKernel({ ...config, port, databaseUrl, uploadDir, jwtSecret: randomUUID(), loggerEnabled: false }, { middlewares: [errorHandler({ log: () => {} }), fakeAuth, bodyParser()] });
        await kernel.start();
    });

    afterAll(async () => {
        await kernel.stop();
        await setup.query(`DROP SCHEMA "${schema}" CASCADE`);
        await setup.end();
        await rm(uploadDir, { recursive: true, force: true });
    });

    it("adds steps at the given position and shifts the others", async () => {
        expect(await addStep(journey, "Paris", "1")).toBe(201);
        expect(await addStep(journey, "Lyon", "2")).toBe(201);
        expect(await addStep(journey, "Nice", "3")).toBe(201);
        expect(await addStep(journey, "Lille", "1")).toBe(201);
        expect(await addStep(otherJourney, "Rome", "1")).toBe(201);
        expect(await titles()).toBe("1:Lille 2:Paris 3:Lyon 4:Nice");
        expect(await readdir(uploadDir)).toHaveLength(5);
    });

    it("moves the fourth step to the second position", async () => {
        expect(await moveStep(journey, await stepId("Nice"), 2)).toBe(200);
        expect(await titles()).toBe("1:Lille 2:Nice 3:Paris 4:Lyon");
        expect(await moveStep(journey, await stepId("Lille"), 4)).toBe(200);
        expect(await titles()).toBe("1:Nice 2:Paris 3:Lyon 4:Lille");
    });

    it("keeps positions consistent when steps are added and moved at the same time", async () => {
        const steps = await setup.query("SELECT id FROM steps WHERE journey_id = $1", [journey]);
        const ids: string[] = steps.rows.map((row) => row.id);
        const moves = [...ids, ...ids].map((id, index) => moveStep(journey, id, (index % 4) + 1));
        const additions = ["Metz", "Brest", "Pau", "Agen"].map((title) => addStep(journey, title, "1"));
        const statuses = await Promise.all([...moves, ...additions]);
        const positions = await setup.query("SELECT position FROM steps WHERE journey_id = $1 ORDER BY position", [journey]);
        expect(statuses).toEqual([...Array(8).fill(200), ...Array(4).fill(201)]);
        expect(positions.rows.map((row) => row.position)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    });

    it("rejects forbidden or invalid requests and keeps no useless file", async () => {
        const before = await titles();
        const stranger = randomUUID();
        const response = await fetch(`http://127.0.0.1:${port}/v1/journeys/${journey}/steps`, { method: "POST" });
        expect(response.status).toBe(401);
        expect(await addStep(journey, "Pirate", "1", { user: stranger })).toBe(403);
        expect(await addStep(randomUUID(), "Nowhere", "1")).toBe(404);
        expect(await addStep("not-an-id", "Bad id", "1")).toBe(422);
        expect(await addStep(journey, "", "1")).toBe(422);
        expect(await addStep(journey, "Bad position", "abc")).toBe(422);
        expect(await addStep(journey, "Too far", "10")).toBe(422);
        expect(await addStep(journey, "Bad date", "1", { date: "2026-02-31" })).toBe(422);
        expect(await addStep(journey, "Bad photo", "1", { photo: Buffer.from("not an image") })).toBe(415);
        expect(await moveStep(journey, await stepId("Nice"), 2, stranger)).toBe(403);
        expect(await moveStep(journey, await stepId("Rome"), 1)).toBe(404);
        expect(await moveStep(journey, randomUUID(), 1)).toBe(404);
        expect(await moveStep(journey, await stepId("Nice"), 9)).toBe(422);
        expect(await moveStep(journey, await stepId("Nice"), 0)).toBe(422);
        expect(await titles()).toBe(before);
        expect(await titles(otherJourney)).toBe("1:Rome");
        expect(await readdir(uploadDir)).toHaveLength(9);
    });
});
