import type { Pixels } from "./png.ts";

/** Bytes of each block of 4x4 pixels. */
const DXT1_BLOCK = 8;
const DXT5_BLOCK = 16;

type Color = [red: number, green: number, blue: number];

interface Size {
    width: number;
    height: number;
}

interface Dxt5Options {
    /** Size of the image, if the texture is bigger. */
    imageSize?: Size;
    /** The colors are saved as brightness and tone. */
    isYCoCg?: boolean;
}

export function getDxt1Size(size: Size) {
    return countBlocks(size) * DXT1_BLOCK;
}

export function getDxt5Size(size: Size) {
    return countBlocks(size) * DXT5_BLOCK;
}

/** Each block has two colors, and how each pixel mixes them. */
export function decodeDxt1(blocks: Buffer, size: Size): Pixels {
    return decodeBlocks(size, size, DXT1_BLOCK, position => {
        const first = blocks.readUInt16LE(position);
        const second = blocks.readUInt16LE(position + 2);
        const colors = first > second ? mixColors(first, second) : mixWithBlack(first, second);
        const bits = blocks.readUInt32LE(position + 4);
        return i => [...(colors[(bits >>> (2 * i)) & 3] as Color), 255];
    });
}

/** Like DXT1, and also with two alphas. */
export function decodeDxt5(
    blocks: Buffer,
    size: Size,
    { imageSize = size, isYCoCg = false }: Dxt5Options = {},
): Pixels {
    return decodeBlocks(size, imageSize, DXT5_BLOCK, position => {
        const alphas = mixAlphas(blocks.readUInt8(position), blocks.readUInt8(position + 1));
        const alphaBits = blocks.readUIntLE(position + 2, 6);
        const colors = mixColors(
            blocks.readUInt16LE(position + 8),
            blocks.readUInt16LE(position + 10),
        );
        const colorBits = blocks.readUInt32LE(position + 12);
        return i => {
            const alpha = alphas[Math.floor(alphaBits / 2 ** (3 * i)) % 8] as number;
            const color = colors[(colorBits >>> (2 * i)) & 3] as Color;
            return isYCoCg ? [...fromYCoCg(color, alpha), 255] : [...color, alpha];
        };
    });
}

function countBlocks({ width, height }: Size) {
    return Math.ceil(width / 4) * Math.ceil(height / 4);
}

/** readBlock gets a function with the color of each of the 16 pixels of a block. */
function decodeBlocks(
    { width, height }: Size,
    image: Size,
    blockSize: number,
    readBlock: (position: number) => (pixel: number) => number[],
): Pixels {
    const data = Buffer.alloc(image.width * image.height * 4);
    let position = 0;
    for (let blockY = 0; blockY < height; blockY += 4) {
        for (let blockX = 0; blockX < width; blockX += 4, position += blockSize) {
            const readPixel = readBlock(position);
            for (let i = 0; i < 16; i++) {
                const x = blockX + (i % 4);
                const y = blockY + (i >> 2);
                if (x >= image.width || y >= image.height) continue;
                data.set(readPixel(i).map(toByte), (y * image.width + x) * 4);
            }
        }
    }
    return { data, width: image.width, height: image.height };
}

function mixAlphas(a: number, b: number) {
    if (a > b) return [a, b, ...[1, 2, 3, 4, 5, 6].map(i => mix(a, b, 7 - i, i))];
    return [a, b, ...[1, 2, 3, 4].map(i => mix(a, b, 5 - i, i)), 0, 255];
}

function mixColors(first: number, second: number): Color[] {
    const a = from565(first);
    const b = from565(second);
    const mixed = (weightA: number, weightB: number): Color => [
        mix(a[0], b[0], weightA, weightB),
        mix(a[1], b[1], weightA, weightB),
        mix(a[2], b[2], weightA, weightB),
    ];
    return [a, b, mixed(2, 1), mixed(1, 2)];
}

/** In DXT1, when the first color isn't bigger, the last one is black. */
function mixWithBlack(first: number, second: number): Color[] {
    const a = from565(first);
    const b = from565(second);
    return [a, b, [mix(a[0], b[0], 1, 1), mix(a[1], b[1], 1, 1), mix(a[2], b[2], 1, 1)], [0, 0, 0]];
}

/** Colors have 16 bits: 5 for the red, 6 for the green and 5 for the blue. */
function from565(color: number): Color {
    return [
        Math.round((((color >> 11) & 31) * 255) / 31),
        Math.round((((color >> 5) & 63) * 255) / 63),
        Math.round(((color & 31) * 255) / 31),
    ];
}

/** With YCoCg the brightness is in the alpha, and the image has no transparency. */
function fromYCoCg([red, green, blue]: Color, brightness: number): Color {
    const scale = (Math.round(blue) >> 3) + 1;
    const co = (red - 128) / scale;
    const cg = (green - 128) / scale;
    return [brightness + co - cg, brightness + cg, brightness - co - cg];
}

function mix(a: number, b: number, weightA: number, weightB: number) {
    return (a * weightA + b * weightB) / (weightA + weightB);
}

function toByte(value: number) {
    return Math.max(0, Math.min(255, Math.round(value)));
}
