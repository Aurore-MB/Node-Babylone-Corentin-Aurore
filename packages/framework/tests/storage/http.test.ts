import { randomBytes } from "node:crypto";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { bodyParser, compression, errorHandler, parseUpload, Router, saveFile, serveFile } from "@node-project/framework";
import { createRequestHandler } from "../../src/kernel.ts";
import { fakeDb, makeTestConfig } from "../helpers/fake-context.ts";

const PNG = Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), Buffer.from("fake png content")]);

describe("Storage HTTP integration", () => {
    let directory: string;
    let uploads: string;
    let server: http.Server;
    let url: string;

    beforeEach(async () => {
        directory = await mkdtemp(join(tmpdir(), "storage-http-"));
        uploads = join(directory, "uploads");
        await writeFile(join(directory, "secret.txt"), "secret");

        Router.clear();
        Router.post("/files", async (ctx) => {
            const upload = await parseUpload(ctx);
            const names = await Promise.all(upload.files.map((file) => saveFile(ctx.config.uploadDir, file)));
            return { status: 201, body: { title: upload.fields.title, names }, headers: {}, format: "json" };
        });
        Router.get("/files/{path*}", (ctx) => serveFile(ctx.config.uploadDir, ctx.params.path));

        const config = makeTestConfig({ uploadDir: uploads, maxUploadSize: 2048 });
        server = http.createServer(createRequestHandler(config, fakeDb, [errorHandler({ log: () => {} }), compression(), bodyParser()]));
        await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
        const address = server.address();
        url = `http://127.0.0.1:${typeof address === "object" && address !== null ? address.port : 0}/v1/files`;
    });

    afterEach(async () => {
        const closed = new Promise<void>((resolve) => server.close(() => resolve()));
        server.closeAllConnections();
        await closed;
        await rm(directory, { recursive: true, force: true });
    });

    function sendFile(content: Buffer, fileName: string = "photo.png") {
        const form = new FormData();
        form.append("title", "Mon avatar");
        form.append("avatar", new Blob([new Uint8Array(content)], { type: "image/png" }), fileName);
        return fetch(url, { method: "POST", body: form });
    }

    it("should upload a file then serve it back", async () => {
        const uploaded = await sendFile(PNG, "../../evil.png");
        const created: unknown = await uploaded.json();
        const [name] = await readdir(uploads);
        const served = await fetch(`${url}/${name}`);

        expect(uploaded.status).toBe(201);
        expect(created).toEqual({ title: "Mon avatar", names: [name] });
        expect(served.status).toBe(200);
        expect(served.headers.get("content-type")).toBe("image/png");
        expect(served.headers.get("content-length")).toBe(String(PNG.length));
        expect(Buffer.from(await served.arrayBuffer())).toEqual(PNG);
    });

    it("should serve a large file without changing it", async () => {
        const large = randomBytes(3 * 1024 * 1024);
        await mkdir(uploads);
        await writeFile(join(uploads, "large.bin"), large);

        const served = await fetch(`${url}/large.bin`);

        expect(served.headers.get("content-length")).toBe(String(large.length));
        expect(Buffer.from(await served.arrayBuffer()).equals(large)).toBe(true);
    });

    it("should refuse a forged path and answer 404 for a missing file", async () => {
        const forged = await fetch(`${url}/..%2F..%2Fsecret.txt`);
        const missing = await fetch(`${url}/missing.png`);

        expect(forged.status).toBe(403);
        expect(await forged.json()).toEqual({ error: { status: 403, message: "Access to this file is forbidden", code: "FORBIDDEN" } });
        expect(missing.status).toBe(404);
        expect(await missing.json()).toEqual({ error: { status: 404, message: "File not found", code: "NOT_FOUND" } });
    });

    it("should refuse a file that is too large or of a forbidden type", async () => {
        const tooLarge = await sendFile(Buffer.concat([PNG, Buffer.alloc(4096)]));
        const wrongType = await sendFile(Buffer.from("<script>alert(1)</script>"));

        expect(tooLarge.status).toBe(413);
        expect(await tooLarge.json()).toEqual({ error: { status: 413, message: "Request body too large", code: "PAYLOAD_TOO_LARGE" } });
        expect(wrongType.status).toBe(415);
        expect(await wrongType.json()).toEqual({ error: { status: 415, message: "File type not allowed", code: "UNSUPPORTED_MEDIA_TYPE" } });
    });
});
