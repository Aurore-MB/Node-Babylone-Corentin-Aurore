import pg from "pg";
import { QueryBuilder } from "./query-builder.ts";
import type { QueryConnection } from "./sql.ts";

export interface DatabaseOptions {
    readonly connectionString: string;
    readonly max?: number;
    readonly idleTimeoutMillis?: number;
    readonly connectionTimeoutMillis?: number;
}

export interface TransactionContext {
    table(tableName: string): QueryBuilder;
}

export interface TransactionConnection extends QueryConnection {
    release(destroy?: boolean): void;
}

export interface TransactionPool {
    connect(): Promise<TransactionConnection>;
}

export async function runTransaction<TResult>(
    pool: TransactionPool,
    callback: (transaction: TransactionContext) => Promise<TResult>
): Promise<TResult> {
    const client = await pool.connect();
    let active = true;
    let broken = false;

    const connection: QueryConnection = {
        query: async (text, values) => {
            if (!active) {
                throw new Error("Transaction is no longer active");
            }
            return client.query(text, values);
        }
    };

    try {
        await client.query("BEGIN", []);
        const result = await callback({ table: (tableName) => new QueryBuilder(tableName, connection) });
        await client.query("COMMIT", []);
        return result;
    } catch (error: unknown) {
        await client.query("ROLLBACK", []).catch(() => {
            broken = true;
        });
        throw error;
    } finally {
        active = false;
        client.release(broken);
    }
}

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
