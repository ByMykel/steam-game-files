import assert from "node:assert/strict";
import { test } from "node:test";
import { decompressLz4 } from "../../src/formats/lz4.ts";

const bytes = (...parts: (number | string)[]) =>
    Buffer.concat(parts.map(part => Buffer.from(typeof part === "string" ? part : [part])));

test("text that isn't repeated", () => {
    assert.equal(decompressLz4(bytes(0x50, "hello"), 5).toString(), "hello");
});

test("repeated text, also when it copies what it has just written", () => {
    // "abc", then 9 bytes from 3 bytes before, then "!"
    const data = bytes(0x35, "abc", 3, 0, 0x10, "!");
    assert.equal(decompressLz4(data, 13).toString(), "abcabcabcabc!");
});

test("long lengths continue in the next bytes", () => {
    const text = "x".repeat(15 + 255 + 10);
    assert.equal(decompressLz4(bytes(0xf0, 255, 10, text), text.length).toString(), text);

    const repeated = bytes(0x1f, "a", 1, 0, 255, 0, 0x10, "b");
    assert.equal(decompressLz4(repeated, 276).toString(), `${"a".repeat(275)}b`);
});

test("damaged data is an error", () => {
    const damaged = /The LZ4 data is damaged/;
    assert.throws(() => decompressLz4(bytes(0x50, "hello"), 6), damaged);
    assert.throws(() => decompressLz4(bytes(0x50, "hell"), 5), damaged);
    // Copies from before the start, from the same place, and more than what fits
    assert.throws(() => decompressLz4(bytes(0x10, "a", 9, 0, 0), 5), damaged);
    assert.throws(() => decompressLz4(bytes(0x10, "a", 0, 0, 0), 5), damaged);
    assert.throws(() => decompressLz4(bytes(0x1f, "a", 1, 0, 200, 0), 5), damaged);
});
