export interface ValidationIssue {
    readonly field: string;
    readonly message: string;
    readonly code: string;
}

export type ValidationResult<T> =
    | {
        readonly success: true;
        readonly data: T;
    }
    |{
        readonly success: false;
        readonly errors: readonly ValidationIssue[];
    };