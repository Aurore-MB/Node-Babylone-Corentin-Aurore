import { Schema } from "./schema.ts";
import { failure, success } from "./types.ts";
import type { ValidationResult } from "./types.ts";

export type EnumValue = string | number | boolean;

export class EnumSchema<T extends EnumValue> extends Schema<T> {
    private readonly values: readonly T[];

    constructor(values: readonly T[]) {
        super();
        if (values.length === 0) {
            throw new RangeError("Enumeration must contain at least one value");
        }
        this.values = [...values];
    }

    validate(value: unknown, field: string): ValidationResult<T> {
        const found = this.values.find((allowed) => allowed === value);
        if (found === undefined) {
            return failure([{ field, message: `Expected one of: ${this.values.join(", ")}`, code: "INVALID_ENUM_VALUE" }]);
        }
        return success(found);
    }
}

export function enumeration<const T extends EnumValue>(values: readonly T[]): EnumSchema<T> {
    return new EnumSchema(values);
}
