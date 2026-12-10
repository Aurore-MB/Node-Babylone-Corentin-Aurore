import { string } from "./string.ts";
import { number } from "./number.ts";
import { boolean } from "./boolean.ts";
import { enumeration } from "./enum.ts";
import { array } from "./array.ts";
import { object } from "./object.ts";

export const v = Object.freeze({
    string,
    number,
    boolean,
    enumeration,
    array,
    object
});

export { Schema } from "./schema.ts";
export { ValidationError } from "./validation-error.ts";

export type {
    ValidationIssue,
    ValidationResult
} from "./types.ts";

export type {
    ObjectShape,
    ObjectOutput,
    InferSchema
} from "./object.ts";

export type { EnumValue } from "./enum.ts";