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
const schema = `api_test_${randomUUID().replaceAll("-", "")}`;
const port = 8791;
const owner = randomUUID();
const journey = randomUUID();
const otherJourney = randomUUID();
const privateJourney = randomUUID();
const reader = randomUUID();
const stranger = randomUUID();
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

async function call(method: string, path: string, user?: string, body?: unknown) {
    const headers: Record<string, string> = {};
    if (user !== undefined) {
        headers["x-test-user"] = user;
    }
    if (body !== undefined) {
        headers["content-type"] = "application/json";
    }
    const response = await fetch(`http://127.0.0.1:${port}/v1/journeys/${path}`, { method, headers, body: JSON.stringify(body) });
    return { status: response.status, body: JSON.parse(await response.text()) };
}

describe.skipIf(connectionString === "")("Steps and comments", () => {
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
        await setup.query("CREATE TABLE users (id UUID PRIMARY KEY)");
        await setup.query("CREATE TABLE journeys (id UUID PRIMARY KEY, author_id UUID NOT NULL REFERENCES users(id), visibility TEXT NOT NULL DEFAULT 'public', updated_at TIMESTAMPTZ NOT NULL DEFAULT now())");
        await setup.query(await readFile(new URL("../sql/steps.sql", import.meta.url), "utf8"));
        await setup.query(await readFile(new URL("../sql/comments.sql", import.meta.url), "utf8"));
        await setup.query("INSERT INTO users (id) VALUES ($1), ($2), ($3)", [owner, reader, stranger]);
        await setup.query("INSERT INTO journeys (id, author_id) VALUES ($1, $3), ($2, $3)", [journey, otherJourney, owner]);
        await setup.query("INSERT INTO journeys (id, author_id, visibility) VALUES ($1, $2, 'private')", [privateJourney, owner]);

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

    it("stores a comment as plain text and escapes it when displayed", async () => {
        const content = `<script>alert("x")</script> & 'co'`;
        const created = await call("POST", `${journey}/comments`, reader, { content, author_id: owner });
        const stored = await setup.query("SELECT content, author_id FROM comments WHERE id = $1", [created.body.comment.id]);
        const listed = await call("GET", `${journey}/comments`);
        expect(created.status).toBe(201);
        expect(created.body.comment.content).toBe("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;co&#39;");
        expect(stored.rows[0]).toEqual({ content, author_id: reader });
        expect(listed.body.comments[0].content).toBe(created.body.comment.content);
    });

    it("lists comments from oldest to newest with a bounded page size", async () => {
        for (let index = 0; index < 4; index++) {
            await setup.query("INSERT INTO comments (id, journey_id, author_id, content, created_at) VALUES ($1, $2, $3, $4, '2030-01-01')", [randomUUID(), journey, owner, `Same date ${index}`]);
        }
        const expected = await setup.query("SELECT id FROM comments WHERE journey_id = $1 ORDER BY created_at, id", [journey]);
        const firstPage = await call("GET", `${journey}/comments?limit=3`);
        const secondPage = await call("GET", `${journey}/comments?limit=3&offset=3`);
        const hugePage = await call("GET", `${journey}/comments?limit=100000`);
        const ids = [...firstPage.body.comments, ...secondPage.body.comments].map((comment) => comment.id);
        expect(ids).toEqual(expected.rows.map((row) => row.id));
        expect(firstPage.body).toMatchObject({ total: 5, limit: 3, offset: 0 });
        expect(secondPage.body.comments).toHaveLength(2);
        expect(hugePage.body).toMatchObject({ total: 5, limit: 50 });
    });

    it("soft deletes a comment and hides it from the lists", async () => {
        const mine = await call("POST", `${journey}/comments`, reader, { content: "Mine" });
        const other = await call("POST", `${journey}/comments`, reader, { content: "Other" });
        expect((await call("DELETE", `${journey}/comments/${mine.body.comment.id}`, stranger)).status).toBe(403);
        expect((await call("DELETE", `${journey}/comments/${mine.body.comment.id}`, reader)).status).toBe(200);
        expect((await call("DELETE", `${journey}/comments/${other.body.comment.id}`, owner)).status).toBe(200);
        expect((await call("DELETE", `${journey}/comments/${mine.body.comment.id}`, reader)).status).toBe(404);
        const stored = await setup.query("SELECT count(*) AS total, count(deleted_at) AS deleted FROM comments WHERE journey_id = $1", [journey]);
        const listed = await call("GET", `${journey}/comments`);
        expect(stored.rows[0]).toEqual({ total: "7", deleted: "2" });
        expect(listed.body.total).toBe(5);
        expect(listed.body.comments.map((comment: { content: string }) => comment.content)).not.toContain("Mine");
    });

    it("protects private journeys and rejects invalid comments", async () => {
        expect((await call("POST", `${privateJourney}/comments`, owner, { content: "Private note" })).status).toBe(201);
        expect((await call("GET", `${privateJourney}/comments`, owner)).body.total).toBe(1);
        expect((await call("GET", `${privateJourney}/comments`, stranger)).status).toBe(404);
        expect((await call("GET", `${privateJourney}/comments`)).status).toBe(404);
        expect((await call("POST", `${privateJourney}/comments`, stranger, { content: "Hello" })).status).toBe(404);
        expect((await call("POST", `${journey}/comments`, undefined, { content: "Hello" })).status).toBe(401);
        expect((await call("POST", `${randomUUID()}/comments`, reader, { content: "Hello" })).status).toBe(404);
        expect((await call("POST", `${journey}/comments`, reader, { content: "   " })).status).toBe(422);
        expect((await call("POST", `${journey}/comments`, reader, { content: 42 })).status).toBe(422);
        expect((await call("GET", `not-an-id/comments`)).status).toBe(422);
        expect((await call("GET", `${journey}/comments?limit=0`)).status).toBe(422);
        expect((await call("GET", `${journey}/comments?offset=abc`)).status).toBe(422);
        expect((await call("DELETE", `${journey}/comments/${randomUUID()}`, owner)).status).toBe(404);
    });
});
