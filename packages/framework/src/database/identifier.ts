const IDENTIFIER_PATTERN = /^[a-zA-Z_][a-zA-Z0-9_]*$/;
const MAX_IDENTIFIER_LENGTH = 63;

export function quoteIdentifier(identifier: string): string {
    if (identifier.length > MAX_IDENTIFIER_LENGTH || !IDENTIFIER_PATTERN.test(identifier)) {
        throw new Error("Invalid SQL identifier");
    }
    return `"${identifier}"`;
}

export function quoteQualifiedIdentifier(identifier: string): string {
    return identifier.split(".").map(quoteIdentifier).join(".");
}

export function quoteColumn(column: string): string {
    return column === "*" ? "*" : quoteQualifiedIdentifier(column);
}
