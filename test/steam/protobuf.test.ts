import assert from "node:assert/strict";
import { test } from "node:test";
import { decode, encode, type Schema } from "../../src/steam/protobuf.ts";

const Everything = {
    bool: [1, "bool"],
    int32: [2, "int32"],
    uint32: [3, "uint32"],
    float: [4, "float"],
    uint64: [5, "uint64"],
    fixed64: [6, "fixed64"],
    fixed32: [7, "fixed32"],
    string: [8, "string"],
    bytes: [9, "bytes"],
    inside: [200, { name: [1, "string"] }],
    list: [11, "uint32", "repeated"],
    blocks: [12, { id: [1, "uint32"] }, "repeated"],
} as const satisfies Schema;

const message = {
    bool: true,
    int32: -5,
    uint32: 4294967295,
    float: 0.5,
    uint64: 18446744073709551615n,
    fixed64: 76561197960265729n,
    fixed32: 4000000000,
    string: "ñ",
    bytes: Buffer.from([0, 255]),
    inside: { name: "a" },
    list: [1, 300],
    blocks: [{ id: 1 }, { id: 2 }],
};

test("what it writes is what it reads", () => {
    assert.deepEqual(decode(Everything, encode(Everything, message)), message);
});

test("writes the same bytes as the documentation of the format", () => {
    assert.equal(encode({ a: [1, "int32"] }, { a: 150 }).toString("hex"), "089601");
    assert.equal(
        encode({ b: [2, "string"] }, { b: "testing" }).toString("hex"),
        "120774657374696e67",
    );
    assert.equal(encode({ a: [1, "int32"] }, { a: -2 }).toString("hex"), "08feffffffffffffffff01");
});

test("fields without a value aren't sent, and the lists are always there", () => {
    assert.equal(encode(Everything, { string: undefined }).length, 0);
    assert.deepEqual(decode(Everything, Buffer.alloc(0)), { list: [], blocks: [] });
});

test("reads the numbers of a list together or one by one", () => {
    const schema = { list: [4, "uint32", "repeated"] } as const;
    assert.deepEqual(decode(schema, Buffer.from("2206038e029ea705", "hex")).list, [3, 270, 86942]);
    assert.deepEqual(decode(schema, Buffer.from("2003208e02", "hex")).list, [3, 270]);
});

test("ignores the fields it doesn't know", () => {
    assert.deepEqual(decode({ string: [8, "string"] }, encode(Everything, message)), {
        string: "ñ",
    });
});

test("a cut or damaged message is an error", () => {
    const data = encode(Everything, message);
    assert.throws(() => decode(Everything, data.subarray(0, -1)), /Protobuf/);
    assert.throws(
        () => decode({ a: [1, "string"] }, Buffer.from("0801", "hex")),
        /a has another type/,
    );
    assert.throws(() => decode({}, Buffer.from("0b", "hex")), /unknown type 3/);
    assert.throws(() => decode({}, Buffer.alloc(20, 255)), /too long/);
});
