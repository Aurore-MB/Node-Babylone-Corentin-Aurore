import { resolve, sep } from "node:path";
import { HttpError } from "../errors.ts";

export function safePath(directory: string, name: string): string {
    const root = resolve(directory);
    const path = resolve(root, name);
    if (name.includes("\0") || !path.startsWith(root + sep)) {
        throw new HttpError(403, "FORBIDDEN", "Access to this file is forbidden");
    }
    return path;
}
