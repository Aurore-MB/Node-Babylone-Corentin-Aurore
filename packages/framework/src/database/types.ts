export interface DatabaseOptions {
    readonly connectionString: string;
    readonly max?: number;
    readonly idleTimeoutMillis?: number;
    readonly connectionTimeoutMillis?: number;
}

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
