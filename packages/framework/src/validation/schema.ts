import type { ValidationResult } from "./types.ts";
import { ValidationError } from "./validation-error.ts";

export abstract class Schema<T> {
    abstract validate(
        value: unknown,
        field: string
    ): ValidationResult<T>;

    safeParse(value: unknown): ValidationResult<T> {
        return this.validate(value, "body");
    }

    parse(value: unknown): T {
        const result = this.safeParse(value);
        if (!result.success) {
            throw new ValidationError(result.errors);
        }
        return result.data;
    }

    optional(): Schema<T | undefined> {
        const schema = this;
        return new class extends Schema<T | undefined> {
            validate(
                value: unknown,
                field: string
            ): ValidationResult<T | undefined> {

                if (value === undefined) {
                    return {
                        success: true,
                        data: undefined
                    };
                }
                return schema.validate(value, field);
            }
        };
    }

    default(defaultValue: T): Schema<T> {
        const schema = this;
        return new class extends Schema<T> {
            validate(
                value: unknown,
                field: string
            ): ValidationResult<T> {
                return schema.validate(
                    value === undefined ? defaultValue : value,
                    field
                );
            }
        };
    }
}