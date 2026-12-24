import assert from "node:assert/strict";
import { test } from "node:test";
import { readVtf } from "../../src/formats/vtf.ts";
import { BLUE, createBlock, createVtf, readPng, RED } from "../helpers.ts";

const DXT1 = 13;
const DXT5 = 15;
const size = { width: 4, height: 4 };

const dxt1Block = (colors: number[], indexes: number[]) =>
    createBlock([0, 0], colors, [], indexes).subarray(8);

test("DXT5: reads the biggest size, which is the last", () => {
    const small = createBlock([255, 0], [BLUE, BLUE]);
    const big = createBlock([240, 100], [RED, RED], [0, 1]);
    const vtf = createVtf({ ...size, format: DXT5, content: Buffer.concat([small, big]) });
    const { width, height, pixels } = readPng(readVtf(vtf));
    assert.deepEqual([width, height], [4, 4]);
    assert.deepEqual(pixels.slice(0, 2), [
        [255, 0, 0, 240],
        [255, 0, 0, 100],
    ]);
});

test("DXT1: mixes two colors and has no transparency", () => {
    const content = dxt1Block([RED, BLUE], [0, 1, 2, 3]);
    assert.deepEqual(
        readPng(readVtf(createVtf({ ...size, format: DXT1, content }))).pixels.slice(0, 4),
        [
            [255, 0, 0, 255],
            [0, 0, 255, 255],
            [170, 0, 85, 255],
            [85, 0, 170, 255],
        ],
    );
});

test("DXT1: if the first color isn't bigger, the last one is black", () => {
    const content = dxt1Block([BLUE, RED], [0, 1, 2, 3]);
    assert.deepEqual(
        readPng(readVtf(createVtf({ ...size, format: DXT1, content }))).pixels.slice(0, 4),
        [
            [0, 0, 255, 255],
            [255, 0, 0, 255],
            [128, 0, 128, 255],
            [0, 0, 0, 255],
        ],
    );
});

test("files that can't be read are an error", () => {
    const content = Buffer.alloc(7);
    assert.throws(() => readVtf(createVtf({ ...size, format: DXT1, content })), /is cut/);
    assert.throws(() => readVtf(createVtf({ ...size, format: DXT5, content })), /is cut/);
    assert.throws(() => readVtf(createVtf({ ...size, format: 3, content })), /format 3/);
    assert.throws(() => readVtf(Buffer.from("something else")), /isn't a VTF/);
});
