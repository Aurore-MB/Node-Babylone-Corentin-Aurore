import pg from "pg";
import { QueryBuilder } from "./query-builder.ts";
import { runTransaction } from "./transaction.ts";
import type { TransactionContext } from "./transaction.ts";
import type { DatabaseOptions } from "./types.ts";

export class DatabaseClient {
    private readonly pool: pg.Pool;

    constructor(options: DatabaseOptions) {
        this.pool = new pg.Pool({
            connectionString: options.connectionString,
            max: options.max ?? 10,
            idleTimeoutMillis: options.idleTimeoutMillis ?? 30000,
            connectionTimeoutMillis: options.connectionTimeoutMillis ?? 5000
        });
        this.pool.on("error", () => {
            console.error("Unexpected PostgreSQL pool error");
        });
    }

    table(tableName: string): QueryBuilder {
        return new QueryBuilder(tableName, this.pool);
    }

    transaction<TResult>(callback: (transaction: TransactionContext) => Promise<TResult>): Promise<TResult> {
        return runTransaction(this.pool, callback);
    }

    async connect(): Promise<void> {
        await this.pool.query("SELECT 1");
    }

    async close(): Promise<void> {
        await this.pool.end();
    }
}
