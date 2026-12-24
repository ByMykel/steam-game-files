import { decodeDxt1, decodeDxt5, getDxt1Size, getDxt5Size } from "./dxt.ts";
import { encodePng } from "./png.ts";

const SIGNATURE = "VTF\0";

// Values of ImageFormat
const DXT1 = 13;
const DXT5 = 15;

/** Converts a texture of Source 1 (.vtf) into a PNG. */
export function readVtf(file: Buffer) {
    if (file.toString("latin1", 0, 4) !== SIGNATURE) throw new Error("It isn't a VTF");
    const size = { width: file.readUInt16LE(16), height: file.readUInt16LE(18) };
    const format = file.readUInt32LE(52);

    if (format === DXT1) return encodePng(decodeDxt1(readBiggest(file, getDxt1Size(size)), size));
    if (format === DXT5) return encodePng(decodeDxt5(readBiggest(file, getDxt5Size(size)), size));
    throw new Error(`Unknown texture format ${format}`);
}

/** It has the same image in several sizes, and the biggest one is at the end of the file. */
function readBiggest(file: Buffer, size: number) {
    const start = file.length - size;
    const headerSize = file.readUInt32LE(12);
    if (start < headerSize) throw new Error("The texture is cut");
    return file.subarray(start);
}
