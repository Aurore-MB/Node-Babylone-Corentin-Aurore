import { HttpError } from "../errors.ts";

export interface ValidationIssue {
    readonly field: string;
    readonly message: string;
    readonly code: string;
}

export type ValidationResult<T> =
    | { readonly success: true; readonly data: T }
    | { readonly success: false; readonly errors: readonly ValidationIssue[] };

export function success<T>(data: T): ValidationResult<T> {
    return { success: true, data };
}

export function failure<T>(errors: readonly ValidationIssue[]): ValidationResult<T> {
    return { success: false, errors };
}

export class ValidationError extends HttpError {
    constructor(errors: readonly ValidationIssue[]) {
        super(422, "VALIDATION_ERROR", "Validation failed", { details: errors });
        this.name = "ValidationError";
    }
}

export abstract class Schema<T> {
    abstract validate(value: unknown, field: string): ValidationResult<T>;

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
        return new OptionalSchema(this);
    }

    default(defaultValue: T): Schema<T> {
        return new DefaultSchema(this, defaultValue);
    }
}

class OptionalSchema<T> extends Schema<T | undefined> {
    private readonly schema: Schema<T>;

    constructor(schema: Schema<T>) {
        super();
        this.schema = schema;
    }

    validate(value: unknown, field: string): ValidationResult<T | undefined> {
        return value === undefined ? success(undefined) : this.schema.validate(value, field);
    }
}

class DefaultSchema<T> extends Schema<T> {
    private readonly schema: Schema<T>;
    private readonly defaultValue: T;

    constructor(schema: Schema<T>, defaultValue: T) {
        super();
        this.schema = schema;
        this.defaultValue = defaultValue;
    }

    validate(value: unknown, field: string): ValidationResult<T> {
        return this.schema.validate(value === undefined ? this.defaultValue : value, field);
    }
}
