import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after } from "node:test";
import zlib from "node:zlib";
import { Vpk } from "../src/formats/vpk.ts";

const folders: string[] = [];
after(() => {
    process.chdir(os.tmpdir());
    for (const folder of folders) fs.rmSync(folder, { recursive: true, force: true });
});

export const tempFolder = () => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), "steam-game-files-test-"));
    folders.push(folder);
    return folder;
};

/** Random numbers that are the same in every run, so a failure can be repeated. */
export const createRandom = (seed: number) => {
    const next = () => {
        seed = (seed + 0x6d2b79f5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
    };
    const int = (max: number) => Math.floor(next() * max);
    const pick = <T>(items: readonly T[]) => items[int(items.length)] as T;
    return { next, int, pick };
};

interface VpkEntry {
    content: string | Buffer;
    /** Without a number, the file is in pak01_dir.vpk. */
    archive?: number;
    /** Bytes that are in the index instead of in the archive. */
    preload?: number;
}

/** Writes a VPK like the ones of the games and returns the path of pak01_dir.vpk. */
export const writeVpk = (
    folder: string,
    files: Record<string, VpkEntry>,
    indexName = "pak01_dir.vpk",
) => {
    const tree: Buffer[] = [];
    const archives = new Map<number | undefined, Buffer>();
    for (const [name, { content, archive, preload = 0 }] of Object.entries(files)) {
        const { dir, name: base, ext } = path.posix.parse(name);
        const all = Buffer.from(content);
        const data = all.subarray(preload);
        const previous = archives.get(archive) ?? Buffer.alloc(0);
        archives.set(archive, Buffer.concat([previous, data]));

        const entry = Buffer.alloc(18);
        entry.writeUInt32LE(zlib.crc32(all), 0);
        entry.writeUInt16LE(all.length - data.length, 4);
        entry.writeUInt16LE(archive ?? 0x7fff, 6);
        entry.writeUInt32LE(previous.length, 8);
        entry.writeUInt32LE(data.length, 12);
        entry.writeUInt16LE(0xffff, 16);
        tree.push(
            Buffer.from(`${ext.slice(1)}\0${dir || " "}\0${base}\0`),
            entry,
            all.subarray(0, preload),
            Buffer.from("\0\0"),
        );
    }
    tree.push(Buffer.from("\0"));

    const header = Buffer.alloc(28);
    header.writeUInt32LE(0x55aa1234, 0);
    header.writeUInt32LE(2, 4);
    header.writeUInt32LE(Buffer.concat(tree).length, 8);
    const dirFile = path.join(folder, indexName);
    fs.writeFileSync(
        dirFile,
        Buffer.concat([header, ...tree, archives.get(undefined) ?? Buffer.alloc(0)]),
    );
    for (const [archive, data] of archives) {
        if (archive !== undefined)
            fs.writeFileSync(
                path.join(
                    folder,
                    indexName.replace("_dir", `_${String(archive).padStart(3, "0")}`),
                ),
                data,
            );
    }
    return dirFile;
};

/** Opens a VPK of the disk. */
export const openVpk = (indexFile: string) => {
    const vpk = new Vpk(path.basename(indexFile), fs.readFileSync(indexFile));
    const read = (name: string) =>
        vpk.read(name, async (archive, { offset, size }) => {
            const file = fs.openSync(path.join(path.dirname(indexFile), archive), "r");
            const data = Buffer.alloc(size);
            fs.readSync(file, data, 0, size, offset);
            fs.closeSync(file);
            return data;
        });
    return { names: vpk.names, read };
};

interface TextureOptions {
    format: number;
    width: number;
    height: number;
    content: Buffer;
    /** Size of the image, if the texture is bigger. */
    imageSize?: [width: number, height: number];
    /** Compressed size of each version of the image, from big to small. */
    compressedSizes?: number[];
    isYCoCg?: boolean;
}

const uint32 = (...values: number[]) => Buffer.from(new Uint32Array(values).buffer);

/** Creates a compiled file of Source 2 with one more block before DATA, like the ones of the games. */
export const createResource = (data: Buffer, content: Buffer = Buffer.alloc(0)) => {
    const note = Buffer.from("notes...");
    const start = 40 + note.length;
    return Buffer.concat([
        uint32(start + data.length, 0, 8, 2),
        Buffer.from("RED2"),
        uint32(20, note.length),
        Buffer.from("DATA"),
        uint32(start - 32, data.length),
        note,
        data,
        content,
    ]);
};

/** Creates a texture (.vtex_c). */
export const createTexture = ({
    format,
    width,
    height,
    content,
    imageSize,
    compressedSizes,
    isYCoCg = false,
}: TextureOptions) => {
    const extras: [type: number, data: Buffer][] = [[1, uint32(0)]];
    if (imageSize) {
        const data = Buffer.alloc(8);
        data.writeUInt16LE(imageSize[0], 2);
        data.writeUInt16LE(imageSize[1], 4);
        extras.push([3, data]);
    }
    if (compressedSizes) {
        extras.push([4, uint32(1, 8, compressedSizes.length, ...compressedSizes)]);
    }

    const header = Buffer.alloc(40);
    header.writeUInt16LE(width, 20);
    header.writeUInt16LE(height, 22);
    header[26] = format;
    header.writeUInt32LE(8, 32);
    header.writeUInt32LE(extras.length, 36);

    let position = extras.length * 12;
    const table = extras.map(([type, data], i): Buffer => {
        const entry = uint32(type, position - (i * 12 + 4), data.length);
        position += data.length;
        return entry;
    });
    const name = Buffer.from(isYCoCg ? "YCoCg" : "");
    return createResource(
        Buffer.concat([header, ...table, ...extras.map(([, data]) => data), name]),
        content,
    );
};

/** Reads a PNG made by the library, which never uses filters. */
export const readPng = (png: Buffer) => {
    const width = png.readUInt32BE(16);
    const height = png.readUInt32BE(20);
    const rows = zlib.inflateSync(png.subarray(41, 41 + png.readUInt32BE(33)));
    const pixels = Array.from({ length: width * height }, (_, i) => {
        const start = Math.floor(i / width) * (width * 4 + 1) + 1 + (i % width) * 4;
        return [...rows.subarray(start, start + 4)];
    });
    return { width, height, pixels };
};

/** Colors with 16 bits. */
export const RED = 0xf800;
export const BLUE = 0x001f;

/** A DXT5 block of 4x4 pixels, and its last 8 bytes are a DXT1 block. The indexes say which alpha and color has each pixel. */
export const createBlock = (
    [alphaA, alphaB]: number[],
    [colorA, colorB]: number[],
    alphaIndexes: number[] = [],
    colorIndexes: number[] = [],
) => {
    const block = Buffer.alloc(16);
    block[0] = alphaA as number;
    block[1] = alphaB as number;
    const alphas = alphaIndexes.reduce((bits, index, i) => bits + index * 2 ** (3 * i), 0);
    block.writeUIntLE(alphas, 2, 6);
    block.writeUInt16LE(colorA as number, 8);
    block.writeUInt16LE(colorB as number, 10);
    const colors = colorIndexes.reduce((bits, index, i) => bits + index * 4 ** i, 0);
    block.writeUInt32LE(colors, 12);
    return block;
};

interface VtfOptions {
    format: number;
    width: number;
    height: number;
    content: Buffer;
}

/** Creates a texture of Source 1 (.vtf). */
export const createVtf = ({ format, width, height, content }: VtfOptions) => {
    const header = Buffer.alloc(80);
    header.write("VTF\0");
    header.writeUInt32LE(header.length, 12);
    header.writeUInt16LE(width, 16);
    header.writeUInt16LE(height, 18);
    header.writeUInt32LE(format, 52);
    return Buffer.concat([header, content]);
};
