import { Schema } from "./schema.ts";
import { failure, success } from "./types.ts";
import type { ValidationResult } from "./types.ts";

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
