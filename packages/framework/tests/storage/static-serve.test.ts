import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { serveFile } from "../../src/storage/static-serve.ts";

async function readStream(body: unknown): Promise<Buffer> {
    if (!(body instanceof Readable)) {
        throw new Error("Expected a stream");
    }
    return Buffer.concat(await body.toArray());
}

describe("serveFile", () => {
    let directory: string;
    let uploads: string;

    beforeEach(async () => {
        directory = await mkdtemp(join(tmpdir(), "storage-serve-"));
        uploads = join(directory, "uploads");
        await mkdir(join(uploads, "avatars"), { recursive: true });
        await writeFile(join(directory, "secret.txt"), "secret");
    });

    afterEach(async () => {
        await rm(directory, { recursive: true, force: true });
    });

    it("should serve a file as a stream with its type and its size", async () => {
        await writeFile(join(uploads, "photo.png"), "fake png content");

        const response = await serveFile(uploads, "photo.png");

        expect(response.status).toBe(200);
        expect(response.headers).toEqual({ "content-type": "image/png", "content-length": "16" });
        expect((await readStream(response.body)).toString()).toBe("fake png content");
    });

    it("should serve a file in a sub-directory and ignore the case of the extension", async () => {
        await writeFile(join(uploads, "avatars", "PHOTO.JPG"), "fake jpeg");

        const response = await serveFile(uploads, "avatars/PHOTO.JPG");

        expect(response.headers["content-type"]).toBe("image/jpeg");
        expect((await readStream(response.body)).toString()).toBe("fake jpeg");
    });

    it("should serve an unknown extension as raw bytes", async () => {
        await writeFile(join(uploads, "notes.txt"), "hello");

        const response = await serveFile(uploads, "notes.txt");

        expect(response.headers["content-type"]).toBe("application/octet-stream");
        expect((await readStream(response.body)).toString()).toBe("hello");
    });

    it("should answer 404 for a missing file or a directory", async () => {
        await expect(serveFile(uploads, "missing.png")).rejects.toMatchObject({ status: 404, code: "NOT_FOUND" });
        await expect(serveFile(uploads, "avatars")).rejects.toMatchObject({ status: 404, code: "NOT_FOUND" });
    });

    it.each(["../secret.txt", "avatars/../../secret.txt", "", "photo.png\0"])("should refuse the forged path %j", async (name) => {
        await expect(serveFile(uploads, name)).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });
    });
});
