import { describe, expect, it } from "vitest";
import { parseCapacity } from "./admin";

describe("parseCapacity", () => {
  it.each([
    ["", { ok: true, capacity: null }], // clears the admin's value
    ["   ", { ok: true, capacity: null }],
    ["0", { ok: false }],
    ["1", { ok: true, capacity: 1 }],
    [" 42 ", { ok: true, capacity: 42 }],
    ["10000", { ok: true, capacity: 10_000 }],
    ["10001", { ok: false }],
    ["010", { ok: true, capacity: 10 }],
    ["-5", { ok: false }],
    ["1.5", { ok: false }],
    ["1,5", { ok: false }],
    ["1e3", { ok: false }],
    ["kümme", { ok: false }],
    ["123456", { ok: false }],
  ])("%j → %j", (text, expected) => {
    expect(parseCapacity(text)).toEqual(expected);
  });
});
