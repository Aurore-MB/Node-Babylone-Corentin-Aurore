import { Schema } from "./schema.ts";
import type {ValidationIssue, ValidationResult} from "./types.ts";

interface NumberOptions {
    readonly min?: number;
    readonly max?: number;
    readonly integer?: boolean;
    readonly decimal?: boolean;
    readonly positive?: boolean;
    readonly negative?: boolean;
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
        return new NumberSchema({...this.options, min: value });
    }

    max(value: number): NumberSchema {
        if (!Number.isFinite(value)) {
            throw new RangeError("Invalid maximum value");
        }

        return new NumberSchema({
            ...this.options,
            max: value
        });
    }

    integer(): NumberSchema {
        return new NumberSchema({
            ...this.options,
            integer: true,
            decimal: false
        });
    }

    decimal(): NumberSchema {
        return new NumberSchema({
            ...this.options,
            decimal: true,
            integer: false
        });
    }

    positive(): NumberSchema {
        return new NumberSchema({
            ...this.options,
            positive: true,
            negative: false
        });
    }

    negative(): NumberSchema {
        return new NumberSchema({
            ...this.options,
            negative: true,
            positive: false
        });
    }

    validate(
        value: unknown,
        field: string
    ): ValidationResult<number> {

        if (
            typeof value !== "number" ||
            !Number.isFinite(value)
        ) {
            return {
                success: false,
                errors: [{
                    field,
                    message: "Expected a finite number",
                    code: "INVALID_TYPE"
                }]
            };
        }

        const errors: ValidationIssue[] = [];
        const {
            min,
            max,
            integer,
            decimal,
            positive,
            negative
        } = this.options;

        if (min !== undefined && value < min) {
            errors.push({
                field,
                message: `Minimum value is ${min}`,
                code: "TOO_SMALL"
            });
        }

        if (max !== undefined && value > max) {
            errors.push({
                field,
                message: `Maximum value is ${max}`,
                code: "TOO_BIG"
            });
        }

        if (integer && !Number.isInteger(value)) {
            errors.push({
                field,
                message: "Expected an integer",
                code: "NOT_INTEGER"
            });
        }

        if (decimal && Number.isInteger(value)) {
            errors.push({
                field,
                message: "Expected a non-integer decimal",
                code: "NOT_DECIMAL"
            });
        }

        if (positive && value <= 0) {
            errors.push({
                field,
                message: "Expected a positive number",
                code: "NOT_POSITIVE"
            });
        }

        if (negative && value >= 0) {
            errors.push({
                field,
                message: "Expected a negative number",
                code: "NOT_NEGATIVE"
            });
        }

        if (errors.length > 0) {
            return {
                success: false,
                errors
            };
        }

        return {
            success: true,
            data: value
        };
    }
}

export function number(): NumberSchema {
    return new NumberSchema();
}