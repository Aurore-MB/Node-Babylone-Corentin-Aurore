import type { ConditionBuilder } from "./conditions.ts";
import { ExecutableQuery } from "./executable-query.ts";
import { quoteIdentifier, quoteQualifiedIdentifier } from "./identifier.ts";
import { ParameterBuilder } from "./parameters.ts";
import { compileReturning } from "./returning.ts";
import type { CompiledQuery, QueryConnection, UpdateData } from "./types.ts";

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
