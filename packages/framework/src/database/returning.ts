import { quoteColumn } from "./identifier.ts";

export function compileReturning(columns: readonly string[] | undefined): string {
    if (columns === undefined) {
        return "";
    }
    if (columns.length === 0) {
        throw new RangeError("At least one RETURNING column is required");
    }
    return ` RETURNING ${columns.map(quoteColumn).join(", ")}`;
}
