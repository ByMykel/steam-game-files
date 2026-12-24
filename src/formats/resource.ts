/** Finds the DATA block of a compiled file of Source 2 (.vtex_c, .vsvg_c...). */
export function findData(file: Buffer) {
    const blocks = 8 + file.readUInt32LE(8);
    const blockCount = file.readUInt32LE(12);
    for (let i = 0; i < blockCount; i++) {
        const block = blocks + i * 12;
        if (file.toString("latin1", block, block + 4) !== "DATA") continue;
        const start = readPointer(file, block + 4);
        return { start, end: start + file.readUInt32LE(block + 8) };
    }
    throw new Error("The file has no DATA block");
}

/** In these files a position is saved as the distance from the place where it's written. */
export function readPointer(file: Buffer, position: number) {
    return position + file.readUInt32LE(position);
}
