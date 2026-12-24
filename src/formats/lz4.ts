const MIN_MATCH = 4;
/** A length of 15 continues in the next bytes. */
const LONG_LENGTH = 15;

/** Decompresses an LZ4 block. Node doesn't have it. */
export function decompressLz4(data: Buffer, size: number) {
    const result = Buffer.alloc(size);
    let position = 0;
    let written = 0;

    function readLength(length: number) {
        if (length < LONG_LENGTH) return length;
        for (;;) {
            const byte = data.readUInt8(position++);
            length += byte;
            if (byte !== 255) return length;
        }
    }

    while (position < data.length) {
        const token = data.readUInt8(position++);
        const literals = readLength(token >> 4);
        data.copy(result, written, position, position + literals);
        position += literals;
        written += literals;
        // The last sequence only has literals
        if (position >= data.length) break;

        const distance = data.readUInt16LE(position);
        position += 2;
        const end = written + readLength(token & 15) + MIN_MATCH;
        if (distance === 0 || distance > written) break;
        // Byte by byte, as it can copy what it has just written
        for (; written < end; written++) result[written] = result[written - distance] as number;
    }

    if (position !== data.length || written !== size) {
        throw new Error("The LZ4 data is damaged");
    }
    return result;
}
