import { describe, expect, it } from "vitest";
import { CODE_ALPHABET, makeCode, normalizeCode } from "../src/routes/browser-link";

describe("browser link codes", () => {
  it("are 8 characters without look-alikes, shown in two halves", () => {
    const code = makeCode(new Uint8Array([0, 1, 2, 3, 30, 31, 62, 255]));
    expect(code).toMatch(/^[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/);
    expect(CODE_ALPHABET).not.toMatch(/[01ILO]/);
    for (let i = 0; i < 50; i++) expect(normalizeCode(makeCode())).not.toBeNull();
  });
  it("accept what people type: lower case, spaces, a missing dash", () => {
    expect(normalizeCode(" abcd 2345 ")).toBe("ABCD-2345");
    expect(normalizeCode("abcd-2345")).toBe("ABCD-2345");
    expect(normalizeCode("ABCD2345")).toBe("ABCD-2345");
  });
  it("refuse what cannot be a code", () => {
    for (const bad of ["ABCD-234", "ABCD-23456", "ABCO-2345", "ABCD-2341", "", 12345678, null]) expect(normalizeCode(bad)).toBeNull();
  });
});
