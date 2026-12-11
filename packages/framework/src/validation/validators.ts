import { failure, Schema, success } from "./schema.ts";
import type { ValidationIssue, ValidationResult } from "./schema.ts";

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

    validate(value: unknown, field: string): ValidationResult<string> {
        if (typeof value !== "string") {
            return failure([{ field, message: "Expected a string", code: "INVALID_TYPE" }]);
        }

        const { minLength, maxLength, pattern } = this.options;
        const errors: ValidationIssue[] = [];
        if (minLength !== undefined && value.length < minLength) {
            errors.push({ field, message: `Minimum length is ${minLength}`, code: "TOO_SHORT" });
        }
        if (maxLength !== undefined && value.length > maxLength) {
            errors.push({ field, message: `Maximum length is ${maxLength}`, code: "TOO_LONG" });
        }
        if (pattern !== undefined && !new RegExp(pattern.source, pattern.flags).test(value)) {
            errors.push({ field, message: "Invalid string format", code: "INVALID_FORMAT" });
        }
        return errors.length > 0 ? failure(errors) : success(value);
    }
}

export function string(): StringSchema {
    return new StringSchema();
}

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

export class BooleanSchema extends Schema<boolean> {
    validate(value: unknown, field: string): ValidationResult<boolean> {
        if (typeof value !== "boolean") {
            return failure([{ field, message: "Expected a boolean", code: "INVALID_TYPE" }]);
        }
        return success(value);
    }
}

export function boolean(): BooleanSchema {
    return new BooleanSchema();
}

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
        return new ArraySchema(this.itemSchema, { ...this.options, minLength: length });
    }

    max(length: number): ArraySchema<T> {
        if (!Number.isInteger(length) || length < 0) {
            throw new RangeError("Invalid maximum array length");
        }
        return new ArraySchema(this.itemSchema, { ...this.options, maxLength: length });
    }

    validate(value: unknown, field: string): ValidationResult<T[]> {
        if (!Array.isArray(value)) {
            return failure([{ field, message: "Expected an array", code: "INVALID_TYPE" }]);
        }

        const items: readonly unknown[] = value;
        const { minLength, maxLength } = this.options;
        const errors: ValidationIssue[] = [];
        const data: T[] = [];
        if (minLength !== undefined && items.length < minLength) {
            errors.push({ field, message: `Minimum array length is ${minLength}`, code: "TOO_SHORT" });
        }
        if (maxLength !== undefined && items.length > maxLength) {
            errors.push({ field, message: `Maximum array length is ${maxLength}`, code: "TOO_LONG" });
        }
        for (let index = 0; index < items.length; index++) {
            const result = this.itemSchema.validate(items[index], `${field}[${index}]`);
            if (result.success) {
                data.push(result.data);
            } else {
                errors.push(...result.errors);
            }
        }
        return errors.length > 0 ? failure(errors) : success(data);
    }
}

export function array<T>(itemSchema: Schema<T>): ArraySchema<T> {
    return new ArraySchema(itemSchema);
}

export type ObjectShape = Record<string, Schema<unknown>>;
export type InferSchema<S> = S extends Schema<infer T> ? T : never;
export type ObjectOutput<S extends ObjectShape> = { [K in keyof S]: InferSchema<S[K]> };

function isPlainObject(value: unknown): value is Record<string, unknown> {
    if (typeof value !== "object" || value === null) {
        return false;
    }
    const prototype: unknown = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null;
}

export class ObjectSchema<S extends ObjectShape> extends Schema<ObjectOutput<S>> {
    private readonly shape: S;

    constructor(shape: S) {
        super();
        this.shape = { ...shape };
    }

    validate(value: unknown, field: string): ValidationResult<ObjectOutput<S>> {
        if (!isPlainObject(value)) {
            return failure([{ field, message: "Expected an object", code: "INVALID_TYPE" }]);
        }

        const errors: ValidationIssue[] = [];
        const entries: [string, unknown][] = [];
        for (const [key, schema] of Object.entries(this.shape)) {
            const fieldValue = Object.hasOwn(value, key) ? value[key] : undefined;
            const result = schema.validate(fieldValue, `${field}.${key}`);
            if (!result.success) {
                errors.push(...result.errors);
            } else if (result.data !== undefined) {
                entries.push([key, result.data]);
            }
        }
        if (errors.length > 0) {
            return failure(errors);
        }
        return success(Object.fromEntries(entries) as ObjectOutput<S>);
    }
}

export function object<S extends ObjectShape>(shape: S): ObjectSchema<S> {
    return new ObjectSchema(shape);
}

export const v = Object.freeze({ string, number, boolean, enumeration, array, object });
