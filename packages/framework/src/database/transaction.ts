import { QueryBuilder } from "./query-builder.ts";
import type { QueryConnection } from "./types.ts";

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
