import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { IncomingMessage } from "node:http";
import { Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deleteFile, parseUpload, saveFile } from "../../src/storage/upload.ts";
import { makeFakeCtx, makeTestConfig } from "../helpers/fake-context.ts";

const disk = vi.hoisted(() => ({ full: false }));

vi.mock("node:fs/promises", async (importOriginal) => {
    const fs = await importOriginal<typeof import("node:fs/promises")>();
    return {
        ...fs,
        writeFile: async (path: string, data: Buffer) => {
            await fs.writeFile(path, disk.full ? data.subarray(0, 4) : data);
            if (disk.full) {
                throw new Error("disk full");
            }
        }
    };
});

const PNG = Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), Buffer.from("fake png content")]);
const JPEG = Buffer.concat([Buffer.from("ffd8ffe0", "hex"), Buffer.from("fake jpeg content")]);
const GIF = Buffer.from("GIF89a fake gif content");
const WEBP = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBPVP8 fake webp content")]);
const PDF = Buffer.from("%PDF-1.7 fake pdf content");
const ALL_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp", "application/pdf"];
const UUID_NAME = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.png$/;

function rawContext(body: Buffer | string, contentType: string, config = makeTestConfig()) {
    const rawReq = new IncomingMessage(new Socket());
    rawReq.push(body);
    rawReq.push(null);
    return makeFakeCtx({ rawReq, headers: { "content-type": contentType }, config });
}

async function formContext(form: FormData, config = makeTestConfig()) {
    const request = new Request("http://localhost", { method: "POST", body: form });
    return rawContext(Buffer.from(await request.arrayBuffer()), String(request.headers.get("content-type")), config);
}

function formWithFile(content: Buffer, type: string = "image/png", fileName: string = "photo.png"): FormData {
    const form = new FormData();
    form.append("avatar", new Blob([new Uint8Array(content)], { type }), fileName);
    return form;
}

describe("parseUpload", () => {
    it("should read the text fields and the files", async () => {
        const form = formWithFile(PNG);
        form.append("title", "Voyage à Paris");

        const upload = await parseUpload(await formContext(form));

        expect(upload.fields).toEqual({ title: "Voyage à Paris" });
        expect(upload.files).toEqual([{ field: "avatar", mimeType: "image/png", extension: ".png", data: PNG }]);
    });

    it.each([
        ["image/png", ".png", PNG],
        ["image/jpeg", ".jpg", JPEG],
        ["image/gif", ".gif", GIF],
        ["image/webp", ".webp", WEBP],
        ["application/pdf", ".pdf", PDF]
    ])("should recognise a %s file from its first bytes", async (mimeType, extension, content) => {
        const upload = await parseUpload(await formContext(formWithFile(content), makeTestConfig({ allowedMimeTypes: ALL_TYPES })));

        expect(upload.files[0]).toMatchObject({ mimeType, extension });
    });

    it("should not trust the type and the name sent by the client", async () => {
        const accepted = await parseUpload(await formContext(formWithFile(PNG, "text/plain", "notes.txt")));
        const refused = parseUpload(await formContext(formWithFile(Buffer.from("<script>alert(1)</script>"), "image/png", "photo.png")));

        expect(accepted.files[0]).toMatchObject({ mimeType: "image/png", extension: ".png" });
        await expect(refused).rejects.toMatchObject({ status: 415, code: "UNSUPPORTED_MEDIA_TYPE" });
    });

    it("should refuse a file type that is not allowed", async () => {
        const upload = parseUpload(await formContext(formWithFile(JPEG, "image/jpeg", "photo.jpg")));

        await expect(upload).rejects.toMatchObject({ status: 415, code: "UNSUPPORTED_MEDIA_TYPE", message: "File type not allowed" });
    });

    it("should refuse a body larger than maxUploadSize", async () => {
        const tooLarge = Buffer.concat([PNG, Buffer.alloc(2000)]);
        const upload = parseUpload(await formContext(formWithFile(tooLarge), makeTestConfig({ maxUploadSize: 1024 })));

        await expect(upload).rejects.toMatchObject({ status: 413, code: "PAYLOAD_TOO_LARGE" });
    });

    it("should refuse a request that is not multipart/form-data", async () => {
        await expect(parseUpload(rawContext("{}", "application/json"))).rejects.toMatchObject({ status: 415, code: "UNSUPPORTED_MEDIA_TYPE" });
        await expect(parseUpload(rawContext("data", "multipart/form-data"))).rejects.toMatchObject({ status: 415 });
        await expect(parseUpload(makeFakeCtx({ headers: {} }))).rejects.toMatchObject({ status: 415 });
    });

    it("should accept a quoted boundary, a preamble and an empty file input", async () => {
        const body = [
            "preamble",
            "--my boundary",
            'Content-Disposition: form-data; name="title"',
            "",
            "Rome",
            "--my boundary",
            'Content-Disposition: form-data; name="avatar"; filename=""',
            "Content-Type: application/octet-stream",
            "",
            "",
            "--my boundary--",
            ""
        ].join("\r\n");

        const upload = await parseUpload(rawContext(body, 'multipart/form-data; boundary="my boundary"'));

        expect(upload).toEqual({ fields: { title: "Rome", avatar: "" }, files: [] });
    });

    it("should accept an empty form", async () => {
        expect(await parseUpload(rawContext("--abc--\r\n", "multipart/form-data; boundary=abc"))).toEqual({ fields: {}, files: [] });
    });

    it.each([
        ["no closing boundary", '--abc\r\nContent-Disposition: form-data; name="title"\r\n\r\nRome'],
        ["no boundary at all", "title=Rome"],
        ["a part without headers end", '--abc\r\nContent-Disposition: form-data; name="title"\r\n--abc--\r\n'],
        ["a part without name", "--abc\r\nContent-Disposition: form-data\r\n\r\nRome\r\n--abc--\r\n"]
    ])("should refuse a body with %s", async (_case, body) => {
        await expect(parseUpload(rawContext(body, "multipart/form-data; boundary=abc"))).rejects.toMatchObject({ status: 400, code: "INVALID_MULTIPART" });
    });
});

describe("saveFile and deleteFile", () => {
    let directory: string;

    beforeEach(async () => {
        disk.full = false;
        directory = await mkdtemp(join(tmpdir(), "storage-upload-"));
    });

    afterEach(async () => {
        await rm(directory, { recursive: true, force: true });
    });

    it("should save the file under a generated name and create the directory", async () => {
        const uploads = join(directory, "uploads");
        const name = await saveFile(uploads, { field: "avatar", mimeType: "image/png", extension: ".png", data: PNG });

        expect(name).toMatch(UUID_NAME);
        expect(await readFile(join(uploads, name))).toEqual(PNG);
    });

    it("should never use the file name sent by the client", async () => {
        const upload = await parseUpload(await formContext(formWithFile(PNG, "image/png", "../../evil.png")));
        const first = await saveFile(directory, upload.files[0]);
        const second = await saveFile(directory, upload.files[0]);

        expect(first).toMatch(UUID_NAME);
        expect(second).not.toBe(first);
        expect((await readdir(directory)).sort()).toEqual([first, second].sort());
    });

    it("should remove the incomplete file when the writing fails", async () => {
        disk.full = true;

        await expect(saveFile(directory, { field: "avatar", mimeType: "image/png", extension: ".png", data: PNG })).rejects.toThrow("disk full");
        expect(await readdir(directory)).toEqual([]);
    });

    it("should delete a saved file and ignore a missing one", async () => {
        const name = await saveFile(directory, { field: "avatar", mimeType: "image/png", extension: ".png", data: PNG });

        await deleteFile(directory, name);
        await deleteFile(directory, name);

        expect(await readdir(directory)).toEqual([]);
    });

    it("should refuse to delete a file outside the directory", async () => {
        const uploads = join(directory, "uploads");
        await writeFile(join(directory, "secret.txt"), Buffer.from("secret"));

        await expect(deleteFile(uploads, "../secret.txt")).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });
        expect(await readdir(directory)).toEqual(["secret.txt"]);
    });
});
