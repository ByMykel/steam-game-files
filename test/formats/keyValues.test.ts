import assert from "node:assert/strict";
import { test } from "node:test";
import vdf from "@node-steam/vdf";
import { type KeyValues, parseKeyValues, type Value } from "../../src/formats/keyValues.ts";
import { createRandom } from "../helpers.ts";

const cases: [name: string, text: string, expected: KeyValues][] = [
    ["an empty file", "", {}],
    ["an empty block", '"a" {}', { a: {} }],
    ["an empty text", '"a" ""', { a: "" }],
    ["blocks inside blocks", '"a" { "b" { "c" "1" } "d" "2" }', { a: { b: { c: "1" }, d: "2" } }],
    ["repeated blocks, merged", '"a" { "x" "1" } "a" { "y" "2" }', { a: { x: "1", y: "2" } }],
    ["repeated values, the last one wins", '"a" "1" "a" "2"', { a: "2" }],
    ["a value and then a block with the same key", '"a" "1" "a" { "b" "2" }', { a: { b: "2" } }],
    ["a block and then a value with the same key", '"a" { "b" "2" } "a" "1"', { a: "1" }],
    ["everything in one line", '"a"{"b""c"}', { a: { b: "c" } }],
    ["Windows line breaks", '"a"\r\n{\r\n\t"b"\t\t"c"\r\n}\r\n', { a: { b: "c" } }],
    ["comments", '// "no" "1"\n"a" "b" // "c" "d"\n//', { a: "b" }],
    ["a mark of the encoding at the start", '\ufeff"a" "b"', { a: "b" }],
    ["a null character at the end", '"a" "b"\n\0', { a: "b" }],
    ["comments, braces and brackets inside texts", '"a" "{ // } [$X]"', { a: "{ // } [$X]" }],
    ["texts without quotes", "a { b 1.5 c\td }", { a: { b: "1.5", c: "d" } }],
    ["conditions after a value", '"a" "1" [$WIN32]\n"b" "2" [!$X360]', { a: "1", b: "2" }],
    [
        "escaped characters",
        String.raw`"a" "one\ntwo\t\"three\" \\n"`,
        { a: 'one\ntwo\t"three" \\n' },
    ],
    ["a backslash before the last quote", String.raw`"a" "C:\\" "b" "1"`, { a: "C:\\", b: "1" }],
    ["unknown escapes, as they are", String.raw`"a" "\d"`, { a: String.raw`\d` }],
    ["real line breaks inside a text", '"a" "one\ntwo"', { a: "one\ntwo" }],
    ["other alphabets", '"ключ" "日本語 🎮"', { ключ: "日本語 🎮" }],
    [
        "keys that every object has",
        '"constructor" { "a" "1" } "toString" "2"',
        { constructor: { a: "1" }, toString: "2" } as unknown as KeyValues,
    ],
];
for (const [name, text, expected] of cases) {
    test(`reads ${name}`, () => assert.deepEqual(parseKeyValues(text), expected));
}

const broken: [name: string, text: string, message: RegExp][] = [
    ["a block that isn't closed", '"a"\n{\n', /block that isn't closed on line 3/],
    ["one brace too many", '"a" { }\n}', /closing brace without a block on line 2/],
    ["a block without a name", "{ }", /block without a name on line 1/],
    ["a key without a value", '"a" { "b" }', /"b" has no value on line 1/],
    [
        "a key without a value in the middle",
        '"a" { "b" }\n"c" { "d" "1" }',
        /"b" has no value on line 1/,
    ],
    ["a key at the end", '"a" "1"\n"b"', /"b" has no value on line 2/],
    ["a quote that isn't closed", '"a" "1"\n"b" "2', /quote that isn't closed on line 2/],
];
for (const [name, text, message] of broken) {
    test(`fails with ${name}`, () => {
        assert.throws(() => parseKeyValues(text), message);
        assert.throws(() => parseKeyValues(text, { legacy: true }), message);
    });
}

test("the blocks in arrays are kept apart, also when there is only one", () => {
    const text = '"a" { "drop" { "x" "1" } "y" "2" "drop" { "x" "3" } } "b" { "drop" { "x" "4" } }';
    assert.deepEqual(parseKeyValues(text, { arrays: ["drop"] }), {
        a: { drop: [{ x: "1" }, { x: "3" }], y: "2" },
        b: { drop: [{ x: "4" }] },
    });
});

test("arrays work inside blocks that are merged", () => {
    const text = '"top" { "1" { "drop" { "x" "1" } } } "top" { "1" { "drop" { "x" "2" } } }';
    assert.deepEqual(parseKeyValues(text, { arrays: ["drop"] }), {
        top: { 1: { drop: [{ x: "1" }, { x: "2" }] } },
    });
});

test("an array with a name that every object has", () => {
    assert.deepEqual(parseKeyValues('"valueOf" { "a" "1" }', { arrays: ["valueOf"] }), {
        valueOf: [{ a: "1" }],
    });
});

test("legacy converts the values like @node-steam/vdf", () => {
    const values = [
        "1.50",
        "-3",
        "007",
        "1e3",
        "0x10",
        " ",
        "",
        "true",
        "false",
        "null",
        "True",
        ".5",
        "1,5",
        "#1",
        "Infinity",
    ];
    const text = values.map((value, i) => `"k${i}" "${value}"`).join("\n");
    assert.deepEqual(parseKeyValues(text, { legacy: true }), vdf.parse(text));
});

test("legacy keeps the escapes and trims the first line like @node-steam/vdf", () => {
    const text =
        '"key\\n\\"1\\"" "x"\n"a" "one\\ntwo \\"three\\""\n"b" "one  \r\ntwo  \r\nthree"\n"c" "\ntwo"';
    assert.deepEqual(parseKeyValues(text, { legacy: true }), vdf.parse(text));
});

const WORDS = [
    "name",
    "1",
    "0.50",
    "-7",
    "#Token",
    "a b",
    " ",
    "",
    "true",
    "null",
    "{",
    "}",
    "// no",
    "ñ",
    "日本",
    "[x]",
];

const randomBlock = (
    random: ReturnType<typeof createRandom>,
    depth: number,
    words: string[],
): KeyValues => {
    const block: KeyValues = {};
    for (let i = random.int(6); i >= 0; i--) {
        const key = `${random.pick(["k", "key ", "ñ", "#", "{"])}${random.int(8)}`;
        block[key] =
            depth > 0 && random.next() < 0.4
                ? randomBlock(random, depth - 1, words)
                : random.pick(words);
    }
    return block;
};

const escape = (text: string) =>
    text.replace(/[\\"\n\t]/g, char => ({ "\n": "\\n", "\t": "\\t" })[char] ?? `\\${char}`);

test("2000 random files give back what was written, in any format", () => {
    const random = createRandom(1);
    const words = [
        ...WORDS,
        'with "quotes"',
        "back\\slash",
        "\\n",
        "line\nbreak",
        "tab\t",
        "end\\",
    ];
    const space = () => random.pick([" ", "\t", "\n", "\r\n", ' // comment " {\n', "\n\t\t"]);
    const write = (value: Value): string =>
        typeof value === "string"
            ? `"${escape(value)}"`
            : `{${space()}${Object.entries(value as KeyValues)
                  .map(([key, child]) => `"${escape(key)}"${space()}${write(child)}${space()}`)
                  .join("")}}`;
    for (let i = 0; i < 2000; i++) {
        const data = randomBlock(random, 4, words);
        const text = Object.entries(data)
            .map(([key, value]) => `"${escape(key)}"${space()}${write(value)}${space()}`)
            .join("");
        assert.deepEqual(parseKeyValues(text), data, text);
    }
});

test("2000 random files are the same with legacy and with @node-steam/vdf", () => {
    const random = createRandom(2);
    const words = [...WORDS, "a\\nb", '\\"q\\"', "one \nsecond", "C:\\\\"];
    // Repeats keys on purpose, to check how the blocks are merged
    const write = (block: KeyValues, tabs: string): string =>
        Object.entries(block)
            .flatMap(
                ([key, value]) =>
                    (random.next() < 0.2
                        ? [
                              [key, value],
                              [key, value],
                          ]
                        : [[key, value]]) as [string, Value][],
            )
            .map(([key, value]) =>
                typeof value === "string"
                    ? `${tabs}"${key}"\t\t"${value}"${random.pick(["", " // comment"])}\n`
                    : `${tabs}"${key}"\n${tabs}{\n${write(value as KeyValues, `${tabs}\t`)}${tabs}}\n`,
            )
            .join("");
    for (let i = 0; i < 2000; i++) {
        const text = write(randomBlock(random, 4, words), "");
        assert.deepEqual(parseKeyValues(text, { legacy: true }), vdf.parse(text), text);
    }
});

test("a file cut at any point is an error or a smaller file, never a hang", () => {
    const text = '"a"\n{\n\t"b" "c \\" d" // e\n\t"f" { "g" "1" }\n}\n';
    for (let end = 0; end < text.length; end++) {
        const cut = text.slice(0, end);
        if (cut.trim() === "" || end >= text.trimEnd().length)
            assert.doesNotThrow(() => parseKeyValues(cut));
        else assert.throws(() => parseKeyValues(cut), /^Error: KeyValues: /, cut);
    }
});
