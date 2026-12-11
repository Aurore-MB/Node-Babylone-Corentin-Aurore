import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DatabaseClient } from "../../src/database/client.ts";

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


