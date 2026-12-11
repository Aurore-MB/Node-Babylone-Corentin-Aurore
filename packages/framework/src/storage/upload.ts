import { randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { HttpError } from "../errors.ts";
import { readBody } from "../middleware/body-parser.ts";
import type { Context } from "../types.ts";
import { safePath } from "./safe-path.ts";

export const FILE_TYPES = [
    { mimeType: "image/png", extension: ".png", signature: /^89504e47/ },
    { mimeType: "image/jpeg", extension: ".jpg", signature: /^ffd8ff/ },
    { mimeType: "image/gif", extension: ".gif", signature: /^47494638/ },
    { mimeType: "image/webp", extension: ".webp", signature: /^52494646.{8}57454250/ },
    { mimeType: "application/pdf", extension: ".pdf", signature: /^25504446/ }
];

export interface UploadedFile {
    readonly field: string;
    readonly mimeType: string;
    readonly extension: string;
    readonly data: Buffer;
}

export interface Upload {
    readonly fields: Record<string, string>;
    readonly files: UploadedFile[];
}

function invalidBody(): HttpError {
    return new HttpError(400, "INVALID_MULTIPART", "Invalid multipart body");
}

function splitBuffer(data: Buffer, separator: string): Buffer[] {
    const pieces: Buffer[] = [];
    let start = 0;
    let index = data.indexOf(separator);
    while (index !== -1) {
        pieces.push(data.subarray(start, index));
        start = index + separator.length;
        index = data.indexOf(separator, start);
    }
    pieces.push(data.subarray(start));
    return pieces;
}

function checkFile(field: string, data: Buffer, allowedMimeTypes: readonly string[]): UploadedFile {
    const firstBytes = data.toString("hex", 0, 12);
    const type = FILE_TYPES.find((fileType) => fileType.signature.test(firstBytes));
    if (type === undefined || !allowedMimeTypes.includes(type.mimeType)) {
        throw new HttpError(415, "UNSUPPORTED_MEDIA_TYPE", "File type not allowed");
    }
    return { field, mimeType: type.mimeType, extension: type.extension, data };
}

export async function parseUpload(ctx: Context): Promise<Upload> {
    const boundary = /^multipart\/form-data;.*boundary="?([^";]+)"?/i.exec(String(ctx.headers["content-type"]))?.[1];
    if (boundary === undefined) {
        throw new HttpError(415, "UNSUPPORTED_MEDIA_TYPE", "Content-Type must be multipart/form-data");
    }

    const body = await readBody(ctx.rawReq, ctx.config.maxUploadSize);
    const pieces = splitBuffer(Buffer.concat([Buffer.from("\r\n"), body]), `\r\n--${boundary}`);
    if (pieces[pieces.length - 1].toString("utf8", 0, 2) !== "--") {
        throw invalidBody();
    }

    const fields: Record<string, string> = {};
    const files: UploadedFile[] = [];
    for (const part of pieces.slice(1, -1)) {
        const headerEnd = part.indexOf("\r\n\r\n");
        const header = part.toString("utf8", 0, headerEnd);
        const content = part.subarray(headerEnd + 4);
        const name = /\bname="([^"]*)"/i.exec(header)?.[1];
        if (headerEnd === -1 || name === undefined) {
            throw invalidBody();
        }
        if (/\bfilename="[^"]/i.test(header)) {
            files.push(checkFile(name, content, ctx.config.allowedMimeTypes));
        } else {
            fields[name] = content.toString("utf8");
        }
    }
    return { fields, files };
}

export async function saveFile(directory: string, file: UploadedFile): Promise<string> {
    const name = `${randomUUID()}${file.extension}`;
    const path = safePath(directory, name);
    await mkdir(directory, { recursive: true });
    try {
        await writeFile(path, file.data);
    } catch (error: unknown) {
        await rm(path, { force: true });
        throw error;
    }
    return name;
}

export async function deleteFile(directory: string, name: string): Promise<void> {
    await rm(safePath(directory, name), { force: true });
}
