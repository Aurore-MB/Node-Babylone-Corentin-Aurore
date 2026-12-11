import { describe, expect, it } from "vitest";
import { ParameterBuilder } from "../../src/database/parameters.ts";

describe("ParameterBuilder", () => {
    it("should start without values", () => {
        expect(new ParameterBuilder().values).toEqual([]);
    });

    it("should return numbered placeholders and keep the values in order", () => {
        const parameters = new ParameterBuilder();

        expect(parameters.add("Paris")).toBe("$1");
        expect(parameters.add(42)).toBe("$2");
        expect(parameters.add(null)).toBe("$3");
        expect(parameters.values).toEqual(["Paris", 42, null]);
    });

    it("should never put the value in the placeholder", () => {
        const parameters = new ParameterBuilder();

        expect(parameters.add("'; DROP TABLE users; --")).toBe("$1");
    });
});
