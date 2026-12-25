import assert from "node:assert/strict";
import { test } from "node:test";
import { decompress } from "../../src/formats/compressed.ts";
import { packLzma, packZip, packZstd } from "../steam/packed.ts";

const CONTENT = Buffer.from("weapon_ak47 weapon_ak47 weapon_ak47");

test("decompresses the three formats of Steam", () => {
    assert.deepEqual(decompress(packZstd(CONTENT)), CONTENT);
    assert.deepEqual(decompress(packZip(CONTENT)), CONTENT);
    assert.deepEqual(decompress(packZip(CONTENT, false)), CONTENT);
    const { data, content } = packLzma();
    assert.deepEqual(decompress(data), content);
});

test("another format is an error", () => {
    assert.throws(() => decompress(Buffer.from("other")), /Unknown compression 6f746865/);
});

test("a wrong checksum or size is an error", () => {
    const data = packZstd(CONTENT);
    for (const position of [data.length - 15, data.length - 11]) {
        const damaged = Buffer.from(data);
        damaged.writeUInt8(damaged.readUInt8(position) ^ 1, position);
        assert.throws(() => decompress(damaged), /damaged/);
    }
});
