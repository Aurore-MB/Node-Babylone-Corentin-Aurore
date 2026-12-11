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
