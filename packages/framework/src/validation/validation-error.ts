import { HttpError } from "../errors.ts";
import type { ValidationIssue } from "./types.ts";

export class ValidationError extends HttpError {
    constructor(errors: readonly ValidationIssue[]) {
        super(
            422,
            "VALIDATION_ERROR",
            "Validation failed",
            { details: errors }
        );

        this.name = "ValidationError";
    }
}