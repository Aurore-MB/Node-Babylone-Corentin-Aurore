import type { ConditionBuilder } from "./conditions.ts";
import { ExecutableQuery } from "./executable-query.ts";
import { quoteQualifiedIdentifier } from "./identifier.ts";
import { ParameterBuilder } from "./parameters.ts";
import { compileReturning } from "./returning.ts";
import type { CompiledQuery, QueryConnection } from "./types.ts";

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
