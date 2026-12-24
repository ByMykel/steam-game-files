import { decodeDxt5, getDxt5Size } from "./dxt.ts";
import { decompressLz4 } from "./lz4.ts";
import { isJpeg } from "./jpeg.ts";
import { encodePng, isPng, type Pixels } from "./png.ts";
import { findData, readPointer } from "./resource.ts";

// Values of VTexFormat
const DXT5 = 2;
const PNG_FORMATS = [16, 18];
const JPEG_FORMAT = 17;
const BGRA8888 = 28;

// Types of the extra data
const FILL_TO_POWER_OF_TWO = 3;
const COMPRESSED_MIP_SIZE = 4;

interface Texture {
    width: number;
    height: number;
    format: number;
    /** Size of the image, which can be smaller than its texture. */
    imageWidth: number;
    imageHeight: number;
    /** Bytes of the biggest version of the image. If they're fewer than normal, it's compressed. */
    savedSize?: number;
}

/** Reads a texture of Source 2 (.vtex_c). It returns a PNG, or a JPEG if that's what it has inside. */
export function readVtex(file: Buffer) {
    const texture = readTexture(file);
    const { format, width, height } = texture;
    const content = file.subarray(file.readUInt32LE(0));

    if (PNG_FORMATS.includes(format) && isPng(content)) return content;
    if (format === JPEG_FORMAT && isJpeg(content)) return content;
    if (format === BGRA8888) {
        return encodePng(decodeBgra(readBiggest(content, texture, width * height * 4), texture));
    }
    if (format === DXT5) {
        const data = readBiggest(content, texture, getDxt5Size(texture));
        const imageSize = { width: texture.imageWidth, height: texture.imageHeight };
        return encodePng(decodeDxt5(data, texture, { imageSize, isYCoCg: file.includes("YCoCg") }));
    }
    throw new Error(`Unknown texture format ${format}`);
}

function readTexture(file: Buffer): Texture {
    const { start } = findData(file);
    const width = file.readUInt16LE(start + 20);
    const height = file.readUInt16LE(start + 22);
    const texture: Texture = {
        width,
        height,
        format: file.readUInt8(start + 26),
        imageWidth: width,
        imageHeight: height,
    };

    const extras = readPointer(file, start + 32);
    const extraCount = file.readUInt32LE(start + 36);
    for (let i = 0; i < extraCount; i++) {
        const extra = extras + i * 12;
        const type = file.readUInt32LE(extra);
        const data = readPointer(file, extra + 4);
        if (type === FILL_TO_POWER_OF_TWO) {
            texture.imageWidth = file.readUInt16LE(data + 2) || width;
            texture.imageHeight = file.readUInt16LE(data + 4) || height;
        }
        if (type === COMPRESSED_MIP_SIZE) {
            texture.savedSize = file.readUInt32LE(readPointer(file, data + 4));
        }
    }
    return texture;
}

/** A texture can have the same image in several sizes. The biggest one is the last. */
function readBiggest(content: Buffer, texture: Texture, size: number) {
    const { savedSize = size } = texture;
    if (content.length < savedSize) throw new Error("The texture is cut");
    const data = content.subarray(content.length - savedSize);
    return savedSize < size ? decompressLz4(data, size) : data;
}

function decodeBgra(bgra: Buffer, { width, height }: Texture): Pixels {
    const data = Buffer.from(bgra);
    // From BGRA to RGBA
    for (let i = 0; i < data.length; i += 4) {
        const blue = data[i] as number;
        data[i] = data[i + 2] as number;
        data[i + 2] = blue;
    }
    return { data, width, height };
}
