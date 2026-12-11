import type { CompiledQuery, DatabaseRow, QueryConnection, QueryExecutionResult } from "./types.ts";

export abstract class ExecutableQuery {
    protected readonly connection: QueryConnection;

    constructor(connection: QueryConnection) {
        this.connection = connection;
    }

    abstract toSQL(): CompiledQuery;

    async execute<TRow = DatabaseRow>(): Promise<QueryExecutionResult<TRow>> {
        const { text, values } = this.toSQL();
        const result = await this.connection.query<TRow>(text, values);
        return { rows: result.rows, rowCount: result.rowCount, command: result.command };
    }

    async get<TRow = DatabaseRow>(): Promise<TRow[]> {
        const result = await this.execute<TRow>();
        return result.rows;
    }

    async first<TRow = DatabaseRow>(): Promise<TRow | undefined> {
        const rows = await this.get<TRow>();
        return rows[0];
    }
}
