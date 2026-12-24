import zlib from "node:zlib";

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const BITS_PER_CHANNEL = 8;
const RGBA = 6;

export interface Pixels {
    /** Four bytes per pixel: red, green, blue and alpha. */
    data: Buffer;
    width: number;
    height: number;
}

export function isPng(data: Buffer) {
    return data.subarray(0, SIGNATURE.length).equals(SIGNATURE);
}

export function encodePng({ data, width, height }: Pixels) {
    const header = Buffer.alloc(13);
    header.writeUInt32BE(width, 0);
    header.writeUInt32BE(height, 4);
    header[8] = BITS_PER_CHANNEL;
    header[9] = RGBA;

    // Each row starts with its filter, and 0 is none
    const rowSize = width * 4;
    const rows = Buffer.alloc((rowSize + 1) * height);
    for (let y = 0; y < height; y++) {
        data.copy(rows, y * (rowSize + 1) + 1, y * rowSize, (y + 1) * rowSize);
    }
    return Buffer.concat([
        SIGNATURE,
        createChunk("IHDR", header),
        createChunk("IDAT", zlib.deflateSync(rows, { level: 9 })),
        createChunk("IEND", Buffer.alloc(0)),
    ]);
}

function createChunk(type: string, data: Buffer) {
    const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const size = Buffer.alloc(4);
    size.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(body));
    return Buffer.concat([size, body, crc]);
}
