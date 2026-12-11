import { ExecutableQuery } from "./executable-query.ts";
import { quoteIdentifier, quoteQualifiedIdentifier } from "./identifier.ts";
import { ParameterBuilder } from "./parameters.ts";
import { compileReturning } from "./returning.ts";
import type { CompiledQuery, InsertRow, QueryConnection } from "./types.ts";

export class InsertBuilder extends ExecutableQuery {
    private readonly tableName: string;
    private readonly rows: InsertRow[];
    private readonly returningColumns: readonly string[] | undefined;

    constructor(tableName: string, input: InsertRow | InsertRow[], connection: QueryConnection, returningColumns?: readonly string[]) {
        super(connection);
        this.tableName = tableName;
        this.rows = Array.isArray(input) ? input : [input];
        this.returningColumns = returningColumns;
    }

    returning(...columns: string[]): InsertBuilder {
        return new InsertBuilder(this.tableName, this.rows, this.connection, columns);
    }

    toSQL(): CompiledQuery {
        if (this.rows.length === 0) {
            throw new RangeError("At least one insert row is required");
        }
        const columns = Object.keys(this.rows[0]);
        if (columns.length === 0) {
            throw new RangeError("Insert row cannot be empty");
        }

        const parameters = new ParameterBuilder();
        const tuples = this.rows.map((row) => {
            if (Object.keys(row).length !== columns.length || !columns.every((column) => Object.hasOwn(row, column))) {
                throw new Error("Insert rows must contain the same columns");
            }
            return `(${columns.map((column) => parameters.add(row[column])).join(", ")})`;
        });

        const table = quoteQualifiedIdentifier(this.tableName);
        const columnList = columns.map(quoteIdentifier).join(", ");
        const returning = compileReturning(this.returningColumns);
        return {
            text: `INSERT INTO ${table} (${columnList}) VALUES ${tuples.join(", ")}${returning}`,
            values: parameters.values
        };
    }
}
