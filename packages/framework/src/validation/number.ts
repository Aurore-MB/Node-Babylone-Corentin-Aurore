import { Schema } from "./schema.ts";
import { failure, success } from "./types.ts";
import type { ValidationIssue, ValidationResult } from "./types.ts";

interface NumberOptions {
    readonly min?: number;
    readonly max?: number;
    readonly kind?: "integer" | "decimal";
    readonly sign?: "positive" | "negative";
}

export class NumberSchema extends Schema<number> {
    private readonly options: NumberOptions;

    constructor(options: NumberOptions = {}) {
        super();
        this.options = options;
    }

    min(value: number): NumberSchema {
        if (!Number.isFinite(value)) {
            throw new RangeError("Invalid minimum value");
        }
        return new NumberSchema({ ...this.options, min: value });
    }

    max(value: number): NumberSchema {
        if (!Number.isFinite(value)) {
            throw new RangeError("Invalid maximum value");
        }
        return new NumberSchema({ ...this.options, max: value });
    }

    integer(): NumberSchema {
        return new NumberSchema({ ...this.options, kind: "integer" });
    }

    decimal(): NumberSchema {
        return new NumberSchema({ ...this.options, kind: "decimal" });
    }

    positive(): NumberSchema {
        return new NumberSchema({ ...this.options, sign: "positive" });
    }

    negative(): NumberSchema {
        return new NumberSchema({ ...this.options, sign: "negative" });
    }

    validate(value: unknown, field: string): ValidationResult<number> {
        if (typeof value !== "number" || !Number.isFinite(value)) {
            return failure([{ field, message: "Expected a finite number", code: "INVALID_TYPE" }]);
        }

        const { min, max, kind, sign } = this.options;
        const errors: ValidationIssue[] = [];
        if (min !== undefined && value < min) {
            errors.push({ field, message: `Minimum value is ${min}`, code: "TOO_SMALL" });
        }
        if (max !== undefined && value > max) {
            errors.push({ field, message: `Maximum value is ${max}`, code: "TOO_BIG" });
        }
        if (kind === "integer" && !Number.isInteger(value)) {
            errors.push({ field, message: "Expected an integer", code: "NOT_INTEGER" });
        }
        if (kind === "decimal" && Number.isInteger(value)) {
            errors.push({ field, message: "Expected a non-integer decimal", code: "NOT_DECIMAL" });
        }
        if (sign === "positive" && value <= 0) {
            errors.push({ field, message: "Expected a positive number", code: "NOT_POSITIVE" });
        }
        if (sign === "negative" && value >= 0) {
            errors.push({ field, message: "Expected a negative number", code: "NOT_NEGATIVE" });
        }
        return errors.length > 0 ? failure(errors) : success(value);
    }
}

export function number(): NumberSchema {
    return new NumberSchema();
}
