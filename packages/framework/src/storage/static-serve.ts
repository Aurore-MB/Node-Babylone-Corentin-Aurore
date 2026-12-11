import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { extname } from "node:path";
import { HttpError } from "../errors.ts";
import type { Response } from "../types.ts";
import { safePath } from "./safe-path.ts";
import { FILE_TYPES } from "./upload.ts";

export async function serveFile(directory: string, name: string): Promise<Response> {
    const path = safePath(directory, name);
    const info = await stat(path).catch(() => undefined);
    if (info === undefined || !info.isFile()) {
        throw new HttpError(404, "NOT_FOUND", "File not found");
    }
    const type = FILE_TYPES.find((fileType) => fileType.extension === extname(path).toLowerCase());
    const headers = { "content-type": type?.mimeType ?? "application/octet-stream", "content-length": String(info.size) };
    return { status: 200, body: createReadStream(path), headers, format: "binary" };
}
