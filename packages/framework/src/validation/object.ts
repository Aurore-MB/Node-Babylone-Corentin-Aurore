import { Schema } from "./schema.ts";
import { failure, success } from "./types.ts";
import type { ValidationIssue, ValidationResult } from "./types.ts";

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
