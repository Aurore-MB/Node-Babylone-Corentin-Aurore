import { Schema } from "./schema.ts";
import type { ValidationResult } from "./types.ts";

export class BooleanSchema extends Schema<boolean> {

    validate(
        value: unknown,
        field: string
    ): ValidationResult<boolean> {

        if (typeof value !== "boolean") {
            return {
                success: false,
                errors: [{
                    field,
                    message: "Expected a boolean",
                    code: "INVALID_TYPE"
                }]
            };
        }

        return {
            success: true,
            data: value
        };
    }
}

export function boolean(): BooleanSchema {
    return new BooleanSchema();
}