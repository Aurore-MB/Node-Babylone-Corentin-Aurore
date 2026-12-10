import { Schema } from "./schema.ts";

import type { ValidationIssue, ValidationResult} from "./types.ts";

export type ObjectShape = Record<string, Schema<unknown>>;

export type InferSchema<S> =
    S extends Schema<infer T> ? T : never;

type OptionalKeys<S extends ObjectShape> = {
    [K in keyof S]-?:
        undefined extends InferSchema<S[K]>
            ? K
            : never;
}[keyof S];

type RequiredKeys<S extends ObjectShape> =
    Exclude<keyof S, OptionalKeys<S>>;

export type ObjectOutput<S extends ObjectShape> = {
    [K in RequiredKeys<S>]: InferSchema<S[K]>;
} & {
    [K in OptionalKeys<S>]?: InferSchema<S[K]>;
};

function isPlainObject(
    value: unknown
): value is Record<string, unknown> {

    if (
        typeof value !== "object" ||
        value === null ||
        Array.isArray(value)
    ) {
        return false;
    }

    const prototype: unknown = Object.getPrototypeOf(value);

    return (
        prototype === Object.prototype ||
        prototype === null
    );
}

export class ObjectSchema<S extends ObjectShape>
    extends Schema<ObjectOutput<S>> {

    private readonly shape: S;

    constructor(shape: S) {
        super();

        this.shape = { ...shape };
    }

    validate(
        value: unknown,
        field: string
    ): ValidationResult<ObjectOutput<S>> {

        if (!isPlainObject(value)) {
            return {
                success: false,
                errors: [{
                    field,
                    message: "Expected an object",
                    code: "INVALID_TYPE"
                }]
            };
        }

        const errors: ValidationIssue[] = [];

        const data: Record<string, unknown> = {};

        for (const key of Object.keys(this.shape)) {

            const fieldSchema = this.shape[key];

            if (fieldSchema === undefined) {
                continue;
            }

            const fieldValue = Object.hasOwn(value, key)
                ? value[key]
                : undefined;

            const result = fieldSchema.validate(
                fieldValue,
                `${field}.${key}`
            );

            if (result.success) {

                if (result.data !== undefined) {
                    Object.defineProperty(data, key, {
                        value: result.data,
                        enumerable: true,
                        writable: true,
                        configurable: true
                    });
                }

            } else {
                for (const error of result.errors) {
                    errors.push(error);
                }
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
            data: data as ObjectOutput<S>
        };
    }
}

export function object<const S extends ObjectShape>(
    shape: S
): ObjectSchema<S> {
    return new ObjectSchema(shape);
}