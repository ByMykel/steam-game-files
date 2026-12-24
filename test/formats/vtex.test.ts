import assert from "node:assert/strict";
import { test } from "node:test";
import { encodePng } from "../../src/formats/png.ts";
import { readVtex } from "../../src/formats/vtex.ts";
import { BLUE, createBlock, createResource, createTexture, readPng, RED } from "../helpers.ts";

const DXT5 = 2;
const BGRA8888 = 28;

test("a PNG inside the texture is used as it is", () => {
    const content = encodePng({ data: Buffer.from([1, 2, 3, 4]), width: 1, height: 1 });
    for (const format of [16, 18]) {
        const texture = createTexture({ format, width: 1, height: 1, content });
        assert.deepEqual(readVtex(texture), content);
    }
});

test("a JPEG inside the texture is used as it is", () => {
    const content = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2]);
    const texture = createTexture({ format: 17, width: 1, height: 1, content });
    assert.deepEqual(readVtex(texture), content);
});

test("BGRA: changes the order of the colors", () => {
    const content = Buffer.from([1, 2, 3, 4, 5, 6, 7, 8]);
    const png = readVtex(createTexture({ format: BGRA8888, width: 2, height: 1, content }));
    assert.deepEqual(readPng(png), {
        width: 2,
        height: 1,
        pixels: [
            [3, 2, 1, 4],
            [7, 6, 5, 8],
        ],
    });
});

test("BGRA: with several sizes it reads the biggest one, compressed or not", () => {
    const small = Buffer.from([9, 9, 9, 9]);
    const red = Buffer.from([0, 0, 255, 255]);
    const expected = { width: 2, height: 2, pixels: Array(4).fill([255, 0, 0, 255]) };

    const content = Buffer.concat([small, red, red, red, red]);
    const size = { format: BGRA8888, width: 2, height: 2 };
    assert.deepEqual(readPng(readVtex(createTexture({ ...size, content }))), expected);

    // The first pixel, 8 bytes from 4 before, and the last pixel
    const compressed = Buffer.from([0x44, ...red, 4, 0, 0x40, ...red]);
    const texture = createTexture({
        ...size,
        content: Buffer.concat([small, compressed]),
        compressedSizes: [compressed.length, small.length],
    });
    assert.deepEqual(readPng(readVtex(texture)), expected);
});

test("a version of the image that isn't smaller compressed is saved without compression", () => {
    const content = Buffer.from([1, 2, 3, 4]);
    const texture = createTexture({
        format: BGRA8888,
        width: 1,
        height: 1,
        content,
        compressedSizes: [4],
    });
    assert.deepEqual(readPng(readVtex(texture)).pixels, [[3, 2, 1, 4]]);
});

test("DXT5: mixes the two alphas and the two colors of each block", () => {
    const content = createBlock([240, 100], [RED, BLUE], [0, 1, 2, 7], [0, 1, 2, 3]);
    const png = readVtex(createTexture({ format: DXT5, width: 4, height: 4, content }));
    assert.deepEqual(readPng(png).pixels.slice(0, 4), [
        [255, 0, 0, 240],
        [0, 0, 255, 100],
        [170, 0, 85, 220],
        [85, 0, 170, 120],
    ]);
});

test("DXT5: if the first alpha isn't bigger, two of them are 0 and 255", () => {
    const content = createBlock([100, 200], [RED, RED], [0, 2, 5, 6, 7]);
    const png = readVtex(createTexture({ format: DXT5, width: 4, height: 4, content }));
    const alphas = readPng(png).pixels.map(([, , , alpha]) => alpha);
    assert.deepEqual(alphas.slice(0, 5), [100, 120, 180, 0, 255]);
});

test("DXT5: the image can be smaller than the texture", () => {
    const content = Buffer.concat([
        createBlock([255, 0], [RED, RED]),
        createBlock([255, 0], [BLUE, BLUE]),
    ]);
    const png = readVtex(
        createTexture({ format: DXT5, width: 8, height: 4, content, imageSize: [5, 1] }),
    );
    const red = [255, 0, 0, 255];
    assert.deepEqual(readPng(png), {
        width: 5,
        height: 1,
        pixels: [red, red, red, red, [0, 0, 255, 255]],
    });
});

test("DXT5 with YCoCg: the alpha is the brightness, and there is no transparency", () => {
    // Red 255 and green 130 are the color, and the scale is 1 with blue 0 and 5 with blue 33
    const color = (31 << 11) | (32 << 5);
    const content = createBlock([100, 0], [color, color | 4], [], [0, 1]);
    const png = readVtex(
        createTexture({ format: DXT5, width: 4, height: 4, content, isYCoCg: true }),
    );
    assert.deepEqual(readPng(png).pixels.slice(0, 2), [
        [225, 102, 0, 255],
        [125, 100, 74, 255],
    ]);
});

test("files that can't be read are an error", () => {
    const size = { width: 4, height: 4, content: Buffer.alloc(10) };
    assert.throws(() => readVtex(createTexture({ ...size, format: 17 })), /format 17/);
    assert.throws(() => readVtex(createTexture({ ...size, format: 16 })), /format 16/);
    assert.throws(() => readVtex(createTexture({ ...size, format: DXT5 })), /is cut/);
    assert.throws(() => readVtex(createTexture({ ...size, format: BGRA8888 })), /is cut/);

    const noData = createResource(Buffer.alloc(0));
    noData.write("NOPE", 28);
    assert.throws(() => readVtex(noData), /has no DATA block/);
});
