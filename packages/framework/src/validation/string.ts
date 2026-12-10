import { Schema } from "./schema.ts";
import type { ValidationIssue, ValidationResult} from "./types.ts";

interface StringOptions {
    readonly minLength?: number;
    readonly maxLength?: number;
    readonly pattern?: RegExp;
}

export class StringSchema extends Schema<string> {
    private readonly options: StringOptions;

    constructor(options: StringOptions = {}) {
        super();
        this.options = options;
    }

    min(length: number): StringSchema {
        if (!Number.isInteger(length) || length < 0) {
            throw new RangeError("Invalid minimum length");
        }
        return new StringSchema({ ...this.options, minLength: length });
    }

    max(length: number): StringSchema {
        if (!Number.isInteger(length) || length < 0) {
            throw new RangeError("Invalid maximum length");
        }

        return new StringSchema({ ...this.options, maxLength: length });
    }

    regex(pattern: RegExp): StringSchema {
        return new StringSchema({ ...this.options, pattern });
    }

    validate(
        value: unknown,
        field: string
    ): ValidationResult<string> {

        if (typeof value !== "string") {
            return {
                success: false,
                errors: [{
                    field,
                    message: "Expected a string",
                    code: "INVALID_TYPE"
                }]
            };
        }

        const errors: ValidationIssue[] = [];

        const { minLength, maxLength, pattern } = this.options;

        if (minLength !== undefined && value.length < minLength) {
            errors.push({
                field,
                message: `Minimum length is ${minLength}`,
                code: "TOO_SHORT"
            });
        }

        if (maxLength !== undefined && value.length > maxLength) {
            errors.push({
                field,
                message: `Maximum length is ${maxLength}`,
                code: "TOO_LONG"
            });
        }

        if (
            pattern !== undefined &&
            !new RegExp(pattern.source, pattern.flags).test(value)
        ) {
            errors.push({
                field,
                message: "Invalid string format",
                code: "INVALID_FORMAT"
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

export function string(): StringSchema {
    return new StringSchema();
}