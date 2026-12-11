import { vi } from "vitest";
import { QueryBuilder } from "../../src/database/query-builder.ts";
import type { DatabaseRow } from "../../src/database/types.ts";

export function fakeConnection(rows: DatabaseRow[] = [], command: string = "SELECT") {
    return { query: vi.fn().mockResolvedValue({ rows, rowCount: rows.length, command }) };
}

export function table(tableName: string = "journeys", connection = fakeConnection()): QueryBuilder {
    return new QueryBuilder(tableName, connection);
}
