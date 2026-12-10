import { Schema } from "./schema.ts";
import type {ValidationIssue,ValidationResult} from "./types.ts";

interface ArrayOptions {
    readonly minLength?: number;
    readonly maxLength?: number;
}

export class ArraySchema<T> extends Schema<T[]> {
    private readonly itemSchema: Schema<T>;
    private readonly options: ArrayOptions;

    constructor(itemSchema: Schema<T>, options: ArrayOptions = {}) {
        super();
        this.itemSchema = itemSchema;
        this.options = options;
    }

    min(length: number): ArraySchema<T> {
        if (!Number.isInteger(length) || length < 0) {
            throw new RangeError("Invalid minimum array length");
        }

        return new ArraySchema(this.itemSchema, {
            ...this.options,
            minLength: length
        });
    }

    max(length: number): ArraySchema<T> {
        if (!Number.isInteger(length) || length < 0) {
            throw new RangeError("Invalid maximum array length");
        }

        return new ArraySchema(this.itemSchema, {
            ...this.options,
            maxLength: length
        });
    }

    validate(
        value: unknown,
        field: string
    ): ValidationResult<T[]> {

        if (!Array.isArray(value)) {
            return {
                success: false,
                errors: [{
                    field,
                    message: "Expected an array",
                    code: "INVALID_TYPE"
                }]
            };
        }

        const items: readonly unknown[] = value;

        const errors: ValidationIssue[] = [];
        const data: T[] = [];

        const { minLength, maxLength } = this.options;

        if (
            minLength !== undefined &&
            items.length < minLength
        ) {
            errors.push({
                field,
                message: `Minimum array length is ${minLength}`,
                code: "TOO_SHORT"
            });
        }

        if (
            maxLength !== undefined &&
            items.length > maxLength
        ) {
            errors.push({
                field,
                message: `Maximum array length is ${maxLength}`,
                code: "TOO_LONG"
            });
        }

        for (let index = 0; index < items.length; index++) {

            const result = this.itemSchema.validate(
                items[index],
                `${field}[${index}]`
            );

            if (result.success) {
                data.push(result.data);
            } else {
                errors.push(...result.errors);
            }
        }

        if (errors.length > 0) {
            return {
                success: false,
                errors
            };
        }

        return {
            success: true,
            data
        };
    }
}

export function array<T>(
    itemSchema: Schema<T>
): ArraySchema<T> {
    return new ArraySchema(itemSchema);
}