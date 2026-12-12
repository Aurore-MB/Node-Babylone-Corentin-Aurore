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
const readerJourney = randomUUID();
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

async function getJourneys(version: string, path = "", user?: string) {
    const response = await fetch(`http://127.0.0.1:${port}/${version}/journeys${path}`, { headers: user === undefined ? {} : { "x-test-user": user } });
    return { status: response.status, body: JSON.parse(await response.text()) };
}

describe.skipIf(connectionString === "")("Journeys, steps and comments", () => {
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
        await setup.query("CREATE TABLE users (id UUID PRIMARY KEY, email TEXT NOT NULL, password_hash TEXT NOT NULL, display_name TEXT NOT NULL)");
        await setup.query(`CREATE TABLE journeys (
            id UUID PRIMARY KEY,
            author_id UUID NOT NULL REFERENCES users(id),
            title TEXT NOT NULL,
            summary TEXT NOT NULL,
            cover_path TEXT,
            visibility TEXT NOT NULL DEFAULT 'public',
            created_at TIMESTAMPTZ NOT NULL,
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )`);
        for (const file of ["steps.sql", "comments.sql", "journey_stats.sql"]) {
            await setup.query(await readFile(new URL(`../sql/${file}`, import.meta.url), "utf8"));
        }
        await setup.query("INSERT INTO users VALUES ($1, 'a@test.fr', 'hash', 'Aurore'), ($2, 'b@test.fr', 'hash', 'Babylone'), ($3, 'c@test.fr', 'hash', 'Corentin')", [owner, reader, stranger]);
        await setup.query(`INSERT INTO journeys (id, author_id, title, summary, visibility, created_at) VALUES
            ($1, $5, 'Tour de France', 'Un voyage à vélo', 'public', '2026-01-01'),
            ($2, $5, 'Week-end à Rome', 'Pizza et musées', 'public', '2026-02-01'),
            ($3, $5, 'Journal secret', 'Notes privées', 'private', '2026-03-01'),
            ($4, $6, 'Randonnée alpine', 'Montagne et vélo', 'public', '2026-04-01')`, [journey, otherJourney, privateJourney, readerJourney, owner, reader]);
        await setup.query("INSERT INTO journey_tags VALUES ($1, 'velo'), ($1, 'france')", [journey]);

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

    it("lists journeys in a reduced form in V1 and a detailed form in V2", async () => {
        const v1 = await getJourneys("v1");
        const v2 = await getJourneys("v2");
        const titles = v1.body.journeys.map((item: { title: string }) => item.title);
        expect(titles).toEqual(["Randonnée alpine", "Week-end à Rome", "Tour de France"]);
        expect(v1.body).toMatchObject({ total: 3, limit: 20, offset: 0 });
        expect(Object.keys(v1.body.journeys[2]).sort()).toEqual(["created_at", "id", "steps_count", "summary", "title"]);
        expect(v1.body.journeys[2].steps_count).toBe(8);
        expect(Object.keys(v2.body.journeys[2]).sort()).toEqual(["author_id", "author_name", "cover_path", "created_at", "id", "steps_count", "summary", "tags", "title", "updated_at"]);
        expect(v2.body.journeys[2]).toMatchObject({ id: journey, author_id: owner, author_name: "Aurore", tags: ["france", "velo"], steps_count: 8 });
        expect(v2.body.journeys.map((item: { id: string }) => item.id)).toEqual(v1.body.journeys.map((item: { id: string }) => item.id));
    });

    it("filters, searches, sorts and paginates journeys in both versions", async () => {
        for (const version of ["v1", "v2"]) {
            expect((await getJourneys(version, `?author=${reader}`)).body.total).toBe(1);
            expect((await getJourneys(version, "?visibility=private")).body.total).toBe(0);
            expect((await getJourneys(version, "?visibility=private", stranger)).body.total).toBe(0);
            expect((await getJourneys(version, "?visibility=private", owner)).body.journeys[0].title).toBe("Journal secret");
            expect((await getJourneys(version, "", owner)).body.total).toBe(4);
            expect((await getJourneys(version, "?search=vélo")).body.total).toBe(2);
            expect((await getJourneys(version, "?sort=steps")).body.journeys[0].title).toBe("Tour de France");
            expect((await getJourneys(version, "?sort=comments")).body.journeys[0].title).toBe("Tour de France");
            expect((await getJourneys(version, "?limit=1&offset=1")).body).toMatchObject({ total: 3, limit: 1, offset: 1, journeys: [{ title: "Week-end à Rome" }] });
            expect((await getJourneys(version, "?limit=9999")).body.limit).toBe(50);
            expect((await getJourneys(version, "?sort=password_hash")).status).toBe(422);
            expect((await getJourneys(version, "?author=abc")).status).toBe(422);
        }
    });

    it("shows a journey with its steps in V1 and adds full steps and comments in V2", async () => {
        const v1 = await getJourneys("v1", `/${journey}`);
        const v2 = await getJourneys("v2", `/${journey}`);
        expect(Object.keys(v1.body).sort()).toEqual(["journey", "steps"]);
        expect(v1.body.journey).toMatchObject({ title: "Tour de France", author_name: "Aurore", comments_count: 5, visibility: "public" });
        expect(v1.body.steps.map((step: { position: number }) => step.position)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
        expect(Object.keys(v1.body.steps[0]).sort()).toEqual(["id", "position", "title"]);
        expect(v2.body.journey).toEqual(v1.body.journey);
        expect(Object.keys(v2.body.steps[0]).sort()).toEqual(["date", "description", "id", "photo_path", "position", "title"]);
        expect(v2.body.comments).toHaveLength(5);
        expect(v2.body.comments[0].content).toContain("&lt;script&gt;");
        expect(JSON.stringify([v1.body, v2.body])).not.toMatch(/password|email|Mine/);
    });

    it("hides private journeys in both versions", async () => {
        for (const version of ["v1", "v2"]) {
            expect((await getJourneys(version, `/${privateJourney}`, owner)).body.journey.title).toBe("Journal secret");
            expect((await getJourneys(version, `/${privateJourney}`, stranger)).status).toBe(404);
            expect((await getJourneys(version, `/${privateJourney}`)).status).toBe(404);
            expect((await getJourneys(version, `/${randomUUID()}`)).status).toBe(404);
            expect((await getJourneys(version, "/not-an-id")).status).toBe(422);
        }
        expect((await getJourneys("v3")).status).toBe(404);
    });
});
