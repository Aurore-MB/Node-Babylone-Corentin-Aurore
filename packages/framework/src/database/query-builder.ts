import { ConditionBuilder } from "./conditions.ts";
import type { GroupCallback } from "./conditions.ts";
import { DeleteBuilder } from "./delete.ts";
import { ExecutableQuery } from "./executable-query.ts";
import { quoteColumn, quoteIdentifier, quoteQualifiedIdentifier } from "./identifier.ts";
import { InsertBuilder } from "./insert.ts";
import { ParameterBuilder } from "./parameters.ts";
import { UpdateBuilder } from "./update.ts";
import type { CompiledQuery, ConditionArguments, DatabaseRow, FullTextLanguage, InsertRow, QueryConnection, SortDirection, UpdateData } from "./types.ts";

const LANGUAGES: readonly string[] = ["french", "english", "simple"];

interface FullTextSearch {
    readonly document: string;
    readonly language: FullTextLanguage;
    readonly search: string;
}

interface QueryState {
    readonly columns: readonly string[];
    readonly expressions: readonly string[];
    readonly joins: readonly string[];
    readonly conditions: ConditionBuilder;
    readonly searches: readonly FullTextSearch[];
    readonly groupBy: readonly string[];
    readonly orderBy: readonly string[];
    readonly limit: number | undefined;
    readonly offset: number | undefined;
}

function requireInteger(value: number, minimum: number, label: string): number {
    if (!Number.isSafeInteger(value) || value < minimum) {
        throw new RangeError(`${label} must be an integer greater than or equal to ${minimum}`);
    }
    return value;
}

export class QueryBuilder extends ExecutableQuery {
    private readonly tableName: string;
    private state: QueryState = {
        columns: [],
        expressions: [],
        joins: [],
        conditions: new ConditionBuilder(),
        searches: [],
        groupBy: [],
        orderBy: [],
        limit: undefined,
        offset: undefined
    };

    constructor(tableName: string, connection: QueryConnection) {
        super(connection);
        quoteQualifiedIdentifier(tableName);
        this.tableName = tableName;
    }

    select(...columns: string[]): QueryBuilder {
        if (columns.length === 0) {
            throw new RangeError("At least one column is required");
        }
        return this.copy({ columns: columns.map(quoteColumn) });
    }

    selectAs(column: string, alias: string): QueryBuilder {
        return this.addExpression(quoteQualifiedIdentifier(column), alias);
    }

    count(column: string = "*", alias: string = "count"): QueryBuilder {
        return this.addExpression(`COUNT(${quoteColumn(column)})`, alias);
    }

    sum(column: string, alias: string = "sum"): QueryBuilder {
        return this.addExpression(`SUM(${quoteQualifiedIdentifier(column)})`, alias);
    }

    avg(column: string, alias: string = "avg"): QueryBuilder {
        return this.addExpression(`AVG(${quoteQualifiedIdentifier(column)})`, alias);
    }

    min(column: string, alias: string = "min"): QueryBuilder {
        return this.addExpression(`MIN(${quoteQualifiedIdentifier(column)})`, alias);
    }

    max(column: string, alias: string = "max"): QueryBuilder {
        return this.addExpression(`MAX(${quoteQualifiedIdentifier(column)})`, alias);
    }

    innerJoin(table: string, leftColumn: string, rightColumn: string): QueryBuilder {
        return this.addJoin("INNER", table, leftColumn, rightColumn);
    }

    leftJoin(table: string, leftColumn: string, rightColumn: string): QueryBuilder {
        return this.addJoin("LEFT", table, leftColumn, rightColumn);
    }

    rightJoin(table: string, leftColumn: string, rightColumn: string): QueryBuilder {
        return this.addJoin("RIGHT", table, leftColumn, rightColumn);
    }

    fullJoin(table: string, leftColumn: string, rightColumn: string): QueryBuilder {
        return this.addJoin("FULL OUTER", table, leftColumn, rightColumn);
    }

    where(column: string, ...args: ConditionArguments): QueryBuilder {
        return this.copy({ conditions: this.state.conditions.where(column, ...args) });
    }

    orWhere(column: string, ...args: ConditionArguments): QueryBuilder {
        return this.copy({ conditions: this.state.conditions.orWhere(column, ...args) });
    }

    whereGroup(callback: GroupCallback): QueryBuilder {
        return this.copy({ conditions: this.state.conditions.whereGroup(callback) });
    }

    orWhereGroup(callback: GroupCallback): QueryBuilder {
        return this.copy({ conditions: this.state.conditions.orWhereGroup(callback) });
    }

    whereFullText(columns: readonly string[], search: string, language: FullTextLanguage = "french"): QueryBuilder {
        if (columns.length === 0) {
            throw new RangeError("At least one full-text column is required");
        }
        if (!LANGUAGES.includes(language)) {
            throw new Error("Invalid full-text search language");
        }
        const document = columns.map((column) => `COALESCE(${quoteQualifiedIdentifier(column)}, '')`).join(" || ' ' || ");
        return this.copy({ searches: [...this.state.searches, { document, language, search }] });
    }

    groupBy(...columns: string[]): QueryBuilder {
        if (columns.length === 0) {
            throw new RangeError("At least one GROUP BY column is required");
        }
        return this.copy({ groupBy: [...this.state.groupBy, ...columns.map(quoteQualifiedIdentifier)] });
    }

    orderBy(column: string, direction: SortDirection = "asc"): QueryBuilder {
        if (direction !== "asc" && direction !== "desc") {
            throw new Error("Invalid SQL sort direction");
        }
        const order = `${quoteQualifiedIdentifier(column)} ${direction === "asc" ? "ASC" : "DESC"}`;
        return this.copy({ orderBy: [...this.state.orderBy, order] });
    }

    limit(value: number): QueryBuilder {
        return this.copy({ limit: requireInteger(value, 0, "LIMIT") });
    }

    offset(value: number): QueryBuilder {
        return this.copy({ offset: requireInteger(value, 0, "OFFSET") });
    }

    paginate(page: number, pageSize: number = 10): QueryBuilder {
        requireInteger(page, 1, "Page");
        requireInteger(pageSize, 1, "Page size");
        return this.limit(pageSize).offset((page - 1) * pageSize);
    }

    insert(input: InsertRow | InsertRow[]): InsertBuilder {
        this.rejectSelectClauses("INSERT");
        if (!this.state.conditions.isEmpty()) {
            throw new Error("INSERT cannot be combined with WHERE conditions");
        }
        return new InsertBuilder(this.tableName, input, this.connection);
    }

    update(data: UpdateData): UpdateBuilder {
        this.rejectSelectClauses("UPDATE");
        return new UpdateBuilder(this.tableName, data, this.state.conditions, this.connection);
    }

    delete(): DeleteBuilder {
        this.rejectSelectClauses("DELETE");
        return new DeleteBuilder(this.tableName, this.state.conditions, this.connection);
    }

    override async first<TRow = DatabaseRow>(): Promise<TRow | undefined> {
        const rows = await this.limit(1).get<TRow>();
        return rows[0];
    }

    toSQL(): CompiledQuery {
        const { columns, expressions, joins, conditions, searches, groupBy, orderBy, limit, offset } = this.state;
        const parameters = new ParameterBuilder();
        const selection = [...columns, ...expressions];

        let text = `SELECT ${selection.length === 0 ? "*" : selection.join(", ")} FROM ${quoteQualifiedIdentifier(this.tableName)}`;
        if (joins.length > 0) {
            text += ` ${joins.join(" ")}`;
        }

        const filters: string[] = [];
        if (!conditions.isEmpty()) {
            const where = conditions.toSQL(parameters);
            filters.push(searches.length === 0 ? where : `(${where})`);
        }
        for (const { document, language, search } of searches) {
            const config = `'pg_catalog.${language}'`;
            filters.push(`to_tsvector(${config}, ${document}) @@ plainto_tsquery(${config}, ${parameters.add(search)})`);
        }
        if (filters.length > 0) {
            text += ` WHERE ${filters.join(" AND ")}`;
        }

        if (groupBy.length > 0) {
            text += ` GROUP BY ${groupBy.join(", ")}`;
        }
        if (orderBy.length > 0) {
            text += ` ORDER BY ${orderBy.join(", ")}`;
        }
        if (limit !== undefined) {
            text += ` LIMIT ${parameters.add(limit)}`;
        }
        if (offset !== undefined) {
            text += ` OFFSET ${parameters.add(offset)}`;
        }
        return { text, values: parameters.values };
    }

    private copy(changes: Partial<QueryState>): QueryBuilder {
        const builder = new QueryBuilder(this.tableName, this.connection);
        builder.state = { ...this.state, ...changes };
        return builder;
    }

    private addExpression(expression: string, alias: string): QueryBuilder {
        const expressions = [...this.state.expressions, `${expression} AS ${quoteIdentifier(alias)}`];
        return this.copy({ expressions });
    }

    private addJoin(type: string, table: string, leftColumn: string, rightColumn: string): QueryBuilder {
        const on = `${quoteQualifiedIdentifier(leftColumn)} = ${quoteQualifiedIdentifier(rightColumn)}`;
        return this.copy({ joins: [...this.state.joins, `${type} JOIN ${quoteQualifiedIdentifier(table)} ON ${on}`] });
    }

    private rejectSelectClauses(operation: string): void {
        const { columns, expressions, joins, searches, groupBy, orderBy, limit, offset } = this.state;
        const clauses = columns.length + expressions.length + joins.length + searches.length + groupBy.length + orderBy.length;
        if (clauses > 0 || limit !== undefined || offset !== undefined) {
            throw new Error(`${operation} cannot be combined with SELECT clauses`);
        }
    }
}
