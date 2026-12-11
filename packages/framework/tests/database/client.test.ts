import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DatabaseClient, runTransaction } from "../../src/database/client.ts";

const pool = vi.hoisted(() => ({ created: vi.fn(), query: vi.fn(), connect: vi.fn(), end: vi.fn(), on: vi.fn() }));

vi.mock("pg", () => ({
    default: {
        Pool: class {
            query = pool.query;
            connect = pool.connect;
            end = pool.end;
            on = pool.on;

            constructor(options: unknown) {
                pool.created(options);
            }
        }
    }
}));

const connectionString = "postgres://localhost/test";

beforeEach(() => {
    vi.resetAllMocks();
    pool.query.mockResolvedValue({ rows: [{ id: 1 }], rowCount: 1, command: "SELECT" });
});

afterEach(() => {
    vi.restoreAllMocks();
});

describe("DatabaseClient", () => {
    it("should create a pool with default options", () => {
        new DatabaseClient({ connectionString });

        expect(pool.created).toHaveBeenCalledExactlyOnceWith({ connectionString, max: 10, idleTimeoutMillis: 30000, connectionTimeoutMillis: 5000 });
    });

    it("should create a pool with custom options", () => {
        new DatabaseClient({ connectionString, max: 2, idleTimeoutMillis: 100, connectionTimeoutMillis: 200 });

        expect(pool.created).toHaveBeenCalledExactlyOnceWith({ connectionString, max: 2, idleTimeoutMillis: 100, connectionTimeoutMillis: 200 });
    });

    it("should log a pool error without its details", () => {
        const log = vi.spyOn(console, "error").mockImplementation(() => {});
        new DatabaseClient({ connectionString });
        const [event, listener] = pool.on.mock.calls[0];

        listener(new Error("password authentication failed"));

        expect(event).toBe("error");
        expect(log).toHaveBeenCalledExactlyOnceWith("Unexpected PostgreSQL pool error");
    });

    it("should check the connection with connect", async () => {
        await new DatabaseClient({ connectionString }).connect();

        expect(pool.query).toHaveBeenCalledExactlyOnceWith("SELECT 1");
    });

    it("should fail to connect when the database is unreachable", async () => {
        pool.query.mockRejectedValue(new Error("connection refused"));

        await expect(new DatabaseClient({ connectionString }).connect()).rejects.toThrow("connection refused");
    });

    it("should run the queries of a table on the pool", async () => {
        const rows = await new DatabaseClient({ connectionString }).table("journeys").where("id", 1).get();

        expect(pool.query).toHaveBeenCalledExactlyOnceWith('SELECT * FROM "journeys" WHERE "id" = $1', [1]);
        expect(rows).toEqual([{ id: 1 }]);
    });

    it("should reject an invalid table", () => {
        expect(() => new DatabaseClient({ connectionString }).table("journeys; --")).toThrow("Invalid SQL identifier");
    });

    it("should run a transaction on one connection of the pool", async () => {
        const connection = { query: vi.fn().mockResolvedValue({ rows: [], rowCount: 0, command: "" }), release: vi.fn() };
        pool.connect.mockResolvedValue(connection);

        const result = await new DatabaseClient({ connectionString }).transaction(async (transaction) => {
            await transaction.table("journeys").where("id", 1).delete().execute();
            return "done";
        });

        expect(result).toBe("done");
        expect(connection.query.mock.calls).toEqual([["BEGIN", []], ['DELETE FROM "journeys" WHERE "id" = $1', [1]], ["COMMIT", []]]);
        expect(connection.release).toHaveBeenCalledOnce();
        expect(pool.query).not.toHaveBeenCalled();
    });

    it("should close the pool", async () => {
        await new DatabaseClient({ connectionString }).close();

        expect(pool.end).toHaveBeenCalledOnce();
    });
});

function fakePool(failingQuery?: string) {
    const client = {
        query: vi.fn(async (text: string) => {
            if (text === failingQuery) {
                throw new Error(`${text} failed`);
            }
            return { rows: [{ id: 1 }], rowCount: 1, command: text };
        }),
        release: vi.fn()
    };
    return { client, connect: vi.fn().mockResolvedValue(client) };
}

function queries(pool: ReturnType<typeof fakePool>): string[] {
    return pool.client.query.mock.calls.map(([text]) => text);
}

describe("runTransaction", () => {
    it("should commit and return the result of the callback", async () => {
        const pool = fakePool();

        const result = await runTransaction(pool, async (transaction) => {
            await transaction.table("journeys").insert({ title: "Paris" }).execute();
            return transaction.table("journeys").where("id", 1).first();
        });

        expect(result).toEqual({ id: 1 });
        expect(queries(pool)).toEqual(["BEGIN", 'INSERT INTO "journeys" ("title") VALUES ($1)', 'SELECT * FROM "journeys" WHERE "id" = $1 LIMIT $2', "COMMIT"]);
        expect(pool.client.query).toHaveBeenCalledWith('INSERT INTO "journeys" ("title") VALUES ($1)', ["Paris"]);
        expect(pool.connect).toHaveBeenCalledOnce();
        expect(pool.client.release).toHaveBeenCalledExactlyOnceWith(false);
    });

    it("should roll back and rethrow when the callback fails", async () => {
        const pool = fakePool();
        const error = new Error("business error");

        await expect(runTransaction(pool, async (transaction) => {
            await transaction.table("journeys").where("id", 1).delete().execute();
            throw error;
        })).rejects.toBe(error);

        expect(queries(pool)).toEqual(["BEGIN", 'DELETE FROM "journeys" WHERE "id" = $1', "ROLLBACK"]);
        expect(pool.client.release).toHaveBeenCalledExactlyOnceWith(false);
    });

    it("should roll back when a query fails", async () => {
        const pool = fakePool('SELECT * FROM "journeys"');

        await expect(runTransaction(pool, (transaction) => transaction.table("journeys").get())).rejects.toThrow('SELECT * FROM "journeys" failed');

        expect(queries(pool)).toEqual(["BEGIN", 'SELECT * FROM "journeys"', "ROLLBACK"]);
    });

    it("should roll back when the commit fails", async () => {
        const pool = fakePool("COMMIT");

        await expect(runTransaction(pool, async () => "done")).rejects.toThrow("COMMIT failed");

        expect(queries(pool)).toEqual(["BEGIN", "COMMIT", "ROLLBACK"]);
        expect(pool.client.release).toHaveBeenCalledExactlyOnceWith(false);
    });

    it("should not run the callback when BEGIN fails", async () => {
        const pool = fakePool("BEGIN");
        const callback = vi.fn();

        await expect(runTransaction(pool, callback)).rejects.toThrow("BEGIN failed");

        expect(callback).not.toHaveBeenCalled();
        expect(pool.client.release).toHaveBeenCalledOnce();
    });

    it("should destroy the connection and keep the first error when the rollback fails", async () => {
        const pool = fakePool("ROLLBACK");
        const error = new Error("business error");

        await expect(runTransaction(pool, async () => { throw error; })).rejects.toBe(error);

        expect(pool.client.release).toHaveBeenCalledExactlyOnceWith(true);
    });

    it("should fail when no connection is available", async () => {
        const pool = fakePool();
        pool.connect.mockRejectedValue(new Error("pool exhausted"));

        await expect(runTransaction(pool, async () => "done")).rejects.toThrow("pool exhausted");

        expect(pool.client.query).not.toHaveBeenCalled();
    });

    it("should refuse a query after the end of the transaction", async () => {
        const pool = fakePool();

        const builder = await runTransaction(pool, async (transaction) => transaction.table("journeys"));

        await expect(builder.get()).rejects.toThrow("Transaction is no longer active");
        expect(queries(pool)).toEqual(["BEGIN", "COMMIT"]);
    });

    it("should reject an invalid table", async () => {
        const pool = fakePool();

        await expect(runTransaction(pool, async (transaction) => transaction.table("journeys; --"))).rejects.toThrow("Invalid SQL identifier");

        expect(queries(pool)).toEqual(["BEGIN", "ROLLBACK"]);
    });
});
