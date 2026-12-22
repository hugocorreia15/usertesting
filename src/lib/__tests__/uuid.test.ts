// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import { newUuid } from "../uuid";

const V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe("newUuid", () => {
  const real = Object.getOwnPropertyDescriptor(crypto, "randomUUID");
  afterEach(() => {
    if (real) Object.defineProperty(crypto, "randomUUID", real);
    else delete (crypto as { randomUUID?: unknown }).randomUUID;
  });

  it("is a v4 UUID, also where crypto.randomUUID is missing", () => {
    expect(newUuid()).toMatch(V4);
    Object.defineProperty(crypto, "randomUUID", { value: undefined, configurable: true });
    const made = Array.from({ length: 500 }, newUuid);
    for (const id of made) expect(id).toMatch(V4);
    expect(new Set(made).size).toBe(500);
  });
});
