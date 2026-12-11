import type { SqlValue } from "./types.ts";

export class ParameterBuilder {
    readonly values: SqlValue[] = [];

    add(value: SqlValue): string {
        this.values.push(value);
        return `$${this.values.length}`;
    }
}
