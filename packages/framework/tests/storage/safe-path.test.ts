import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { safePath } from "../../src/storage/safe-path.ts";

describe("safePath", () => {
    it("should return the path of a file inside the directory", () => {
        expect(safePath("/data/uploads", "photo.png")).toBe(resolve("/data/uploads/photo.png"));
        expect(safePath("/data/uploads", "avatars/photo.png")).toBe(resolve("/data/uploads/avatars/photo.png"));
        expect(safePath("uploads", "photo.png")).toBe(resolve("uploads/photo.png"));
    });

    it.each(["../secret.txt", "../../etc/passwd", "avatars/../../secret.txt", "/etc/passwd", "../uploads-private/photo.png", "", ".", "photo.png\0.txt"])("should refuse the forged path %j", (name) => {
        expect(() => safePath("/data/uploads", name)).toThrow(expect.objectContaining({ status: 403, code: "FORBIDDEN" }));
    });
});
