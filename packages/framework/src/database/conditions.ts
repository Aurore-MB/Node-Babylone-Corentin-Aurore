import { quoteQualifiedIdentifier } from "./identifier.ts";
import type { ParameterBuilder } from "./parameters.ts";
import type { ComparisonOperator, ConditionArguments, SqlValue } from "./types.ts";

const OPERATORS: readonly string[] = ["=", "!=", ">", "<", ">=", "<=", "LIKE", "ILIKE"];

type Connector = "AND" | "OR";

interface Comparison {
    readonly connector: Connector;
    readonly column: string;
    readonly operator: ComparisonOperator;
    readonly value: SqlValue;
}

interface Group {
    readonly connector: Connector;
    readonly group: ConditionBuilder;
}

export type GroupCallback = (group: ConditionBuilder) => ConditionBuilder;

export class ConditionBuilder {
    private conditions: readonly (Comparison | Group)[] = [];

    where(column: string, ...args: ConditionArguments): ConditionBuilder {
        return this.addComparison("AND", column, args);
    }

    orWhere(column: string, ...args: ConditionArguments): ConditionBuilder {
        return this.addComparison("OR", column, args);
    }

    whereGroup(callback: GroupCallback): ConditionBuilder {
        return this.addGroup("AND", callback);
    }

    orWhereGroup(callback: GroupCallback): ConditionBuilder {
        return this.addGroup("OR", callback);
    }

    isEmpty(): boolean {
        return this.conditions.length === 0;
    }

    toSQL(parameters: ParameterBuilder): string {
        return this.conditions.map((condition, index) => {
            const sql = "group" in condition
                ? `(${condition.group.toSQL(parameters)})`
                : compileComparison(condition, parameters);
            return index === 0 ? sql : `${condition.connector} ${sql}`;
        }).join(" ");
    }

    private addComparison(connector: Connector, column: string, args: ConditionArguments): ConditionBuilder {
        const operator = args.length === 1 ? "=" : args[0];
        const value = args.length === 1 ? args[0] : args[1];
        if (!OPERATORS.includes(operator)) {
            throw new Error("Invalid SQL comparison operator");
        }
        if (value === null && operator !== "=" && operator !== "!=") {
            throw new Error("Invalid comparison with null");
        }
        return this.add({ connector, column: quoteQualifiedIdentifier(column), operator, value });
    }

    private addGroup(connector: Connector, callback: GroupCallback): ConditionBuilder {
        const group = callback(new ConditionBuilder());
        if (group.isEmpty()) {
            throw new Error("Condition group cannot be empty");
        }
        return this.add({ connector, group });
    }

    private add(condition: Comparison | Group): ConditionBuilder {
        const copy = new ConditionBuilder();
        copy.conditions = [...this.conditions, condition];
        return copy;
    }
}

function compileComparison({ column, operator, value }: Comparison, parameters: ParameterBuilder): string {
    if (value === null) {
        return operator === "=" ? `${column} IS NULL` : `${column} IS NOT NULL`;
    }
    return `${column} ${operator} ${parameters.add(value)}`;
}
