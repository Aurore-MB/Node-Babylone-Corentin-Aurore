export type SqlValue = string | number | boolean | Date | null;
export type DatabaseRow = Record<string, unknown>;
export type InsertRow = Record<string, SqlValue>;
export type UpdateData = Record<string, SqlValue>;

export type ComparisonOperator = "=" | "!=" | ">" | "<" | ">=" | "<=" | "LIKE" | "ILIKE";
export type ConditionArguments = [SqlValue] | [ComparisonOperator, SqlValue];
export type SortDirection = "asc" | "desc";
export type FullTextLanguage = "french" | "english" | "simple";

export interface CompiledQuery {
    readonly text: string;
    readonly values: SqlValue[];
}

export interface QueryExecutionResult<TRow = DatabaseRow> {
    readonly rows: TRow[];
    readonly rowCount: number | null;
    readonly command: string;
}

export interface QueryConnection {
    query<TRow>(text: string, values: SqlValue[]): Promise<QueryExecutionResult<TRow>>;
}

const IDENTIFIER_PATTERN = /^[a-zA-Z_][a-zA-Z0-9_]*$/;
const MAX_IDENTIFIER_LENGTH = 63;

export function quoteIdentifier(identifier: string): string {
    if (identifier.length > MAX_IDENTIFIER_LENGTH || !IDENTIFIER_PATTERN.test(identifier)) {
        throw new Error("Invalid SQL identifier");
    }
    return `"${identifier}"`;
}

export function quoteQualifiedIdentifier(identifier: string): string {
    return identifier.split(".").map(quoteIdentifier).join(".");
}

export function quoteColumn(column: string): string {
    return column === "*" ? "*" : quoteQualifiedIdentifier(column);
}

export class ParameterBuilder {
    readonly values: SqlValue[] = [];

    add(value: SqlValue): string {
        this.values.push(value);
        return `$${this.values.length}`;
    }
}

export function compileReturning(columns: readonly string[] | undefined): string {
    if (columns === undefined) {
        return "";
    }
    if (columns.length === 0) {
        throw new RangeError("At least one RETURNING column is required");
    }
    return ` RETURNING ${columns.map(quoteColumn).join(", ")}`;
}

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

export abstract class ExecutableQuery {
    protected readonly connection: QueryConnection;

    constructor(connection: QueryConnection) {
        this.connection = connection;
    }

    abstract toSQL(): CompiledQuery;

    async execute<TRow = DatabaseRow>(): Promise<QueryExecutionResult<TRow>> {
        const { text, values } = this.toSQL();
        const result = await this.connection.query<TRow>(text, values);
        return { rows: result.rows, rowCount: result.rowCount, command: result.command };
    }

    async get<TRow = DatabaseRow>(): Promise<TRow[]> {
        const result = await this.execute<TRow>();
        return result.rows;
    }

    async first<TRow = DatabaseRow>(): Promise<TRow | undefined> {
        const rows = await this.get<TRow>();
        return rows[0];
    }
}
