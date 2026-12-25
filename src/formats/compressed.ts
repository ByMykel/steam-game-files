import { crc32, inflateRawSync, zstdDecompressSync } from "node:zlib";
import { decompressLzma } from "./lzma.ts";

const ZSTD = "VSZa";
const LZMA = "VZa";
const ZIP = "PK\x03\x04";
const ZIP_END_SIZE = 22;
const DEFLATE = 8;

interface Content {
    content: Buffer;
    crc: number;
    size: number;
}

/** Steam compresses what it sends in three ways. */
export function decompress(data: Buffer) {
    const { content, crc, size } = read(data);
    if (content.length !== size || crc32(content) !== crc) {
        throw new Error("The compressed data is damaged");
    }
    return content;
}

function read(data: Buffer): Content {
    const start = data.toString("latin1", 0, 4);
    if (start === ZSTD) return readZstd(data);
    if (start.startsWith(LZMA)) return readLzma(data);
    if (start === ZIP) return readZip(data);
    throw new Error(`Unknown compression ${data.toString("hex", 0, 4)}`);
}

/** Header with the name and a checksum, and at the end: checksum, size, four empty bytes and "zsv". */
function readZstd(data: Buffer): Content {
    const end = data.length - 15;
    return {
        content: zstdDecompressSync(data.subarray(8, end)),
        crc: data.readUInt32LE(end),
        size: data.readUInt32LE(end + 4),
    };
}

/** Header with the name and a date, the properties, and at the end: checksum, size and "zv". */
function readLzma(data: Buffer): Content {
    const end = data.length - 10;
    const size = data.readUInt32LE(end + 4);
    return {
        content: decompressLzma(data.subarray(7, 12), data.subarray(12, end), size),
        crc: data.readUInt32LE(end),
        size,
    };
}

/** A ZIP with only one file. */
function readZip(data: Buffer): Content {
    const entry = data.readUInt32LE(data.length - ZIP_END_SIZE + 16);
    const method = data.readUInt16LE(entry + 10);
    const compressedSize = data.readUInt32LE(entry + 20);
    const header = data.readUInt32LE(entry + 42);
    const start = header + 30 + data.readUInt16LE(header + 26) + data.readUInt16LE(header + 28);
    const content = data.subarray(start, start + compressedSize);
    return {
        content: method === DEFLATE ? inflateRawSync(content) : content,
        crc: data.readUInt32LE(entry + 16),
        size: data.readUInt32LE(entry + 24),
    };
}
