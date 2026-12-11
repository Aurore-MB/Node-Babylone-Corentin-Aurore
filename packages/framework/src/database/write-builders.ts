import { compileReturning, ExecutableQuery, ParameterBuilder, quoteIdentifier, quoteQualifiedIdentifier } from "./sql.ts";
import type { CompiledQuery, ConditionBuilder, InsertRow, QueryConnection, UpdateData } from "./sql.ts";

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

export class UpdateBuilder extends ExecutableQuery {
    private readonly tableName: string;
    private readonly data: UpdateData;
    private readonly conditions: ConditionBuilder;
    private readonly returningColumns: readonly string[] | undefined;

    constructor(tableName: string, data: UpdateData, conditions: ConditionBuilder, connection: QueryConnection, returningColumns?: readonly string[]) {
        super(connection);
        if (conditions.isEmpty()) {
            throw new Error("UPDATE requires at least one WHERE condition");
        }
        this.tableName = tableName;
        this.data = data;
        this.conditions = conditions;
        this.returningColumns = returningColumns;
    }

    returning(...columns: string[]): UpdateBuilder {
        return new UpdateBuilder(this.tableName, this.data, this.conditions, this.connection, columns);
    }

    toSQL(): CompiledQuery {
        const columns = Object.keys(this.data);
        if (columns.length === 0) {
            throw new RangeError("Update data cannot be empty");
        }

        const parameters = new ParameterBuilder();
        const table = quoteQualifiedIdentifier(this.tableName);
        const assignments = columns.map((column) => `${quoteIdentifier(column)} = ${parameters.add(this.data[column])}`);
        const where = this.conditions.toSQL(parameters);
        const returning = compileReturning(this.returningColumns);
        return {
            text: `UPDATE ${table} SET ${assignments.join(", ")} WHERE ${where}${returning}`,
            values: parameters.values
        };
    }
}

export class DeleteBuilder extends ExecutableQuery {
    private readonly tableName: string;
    private readonly conditions: ConditionBuilder;
    private readonly returningColumns: readonly string[] | undefined;

    constructor(tableName: string, conditions: ConditionBuilder, connection: QueryConnection, returningColumns?: readonly string[]) {
        super(connection);
        if (conditions.isEmpty()) {
            throw new Error("DELETE requires at least one WHERE condition");
        }
        this.tableName = tableName;
        this.conditions = conditions;
        this.returningColumns = returningColumns;
    }

    returning(...columns: string[]): DeleteBuilder {
        return new DeleteBuilder(this.tableName, this.conditions, this.connection, columns);
    }

    toSQL(): CompiledQuery {
        const parameters = new ParameterBuilder();
        const table = quoteQualifiedIdentifier(this.tableName);
        const where = this.conditions.toSQL(parameters);
        const returning = compileReturning(this.returningColumns);
        return {
            text: `DELETE FROM ${table} WHERE ${where}${returning}`,
            values: parameters.values
        };
    }
}
