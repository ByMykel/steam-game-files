import { isJpeg } from "./jpeg.ts";
import { isPng } from "./png.ts";
import { findData } from "./resource.ts";
import { readVtex } from "./vtex.ts";
import { readVtf } from "./vtf.ts";

/** The checksum and a number, before the text of an SVG. */
const SVG_HEADER_SIZE = 6;

const READERS: Record<string, (file: Buffer) => Buffer> = {
    ".vtex_c": readVtex,
    ".vsvg_c": readSvg,
    ".vtf": readVtf,
};

/**
 * Name that a file of the game had before Valve compiled it, or null if it isn't an image.
 * tag_png.vtex_c was tag.png.
 */
export function getImageName(file: string) {
    const name = file.replace(/\.\w+$/, "");
    const extension = file.slice(name.length);
    if (!Object.hasOwn(READERS, extension)) return null;
    if (extension === ".vsvg_c") return `${name}.svg`;

    const original = name.replace(/_(png|jpg|psd|tga)$/, ".$1");
    return original === name || extension === ".vtf" ? `${name}.png` : original;
}

/** True if it's the name of an image, and not of a folder. */
export function isImageName(name: string) {
    return /\.(png|svg|jpg|psd|tga)$/.test(name);
}

/** Converts a file of the game into a PNG, a JPEG or an SVG. */
export function toImage(file: string, data: Buffer) {
    const read = READERS[file.slice(file.lastIndexOf("."))];
    if (!read) throw new Error(`${file} isn't an image`);
    try {
        return read(data);
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        throw new Error(`${file}: ${message}`, { cause: error });
    }
}

/** The name for the saved image. A PSD is saved as a PNG, so photo.psd is photo.psd.png. */
export function getSavedName(name: string, image: Buffer) {
    const extension = getExtension(image);
    return name.endsWith(extension) ? name : `${name}${extension}`;
}

function getExtension(image: Buffer) {
    if (isPng(image)) return ".png";
    return isJpeg(image) ? ".jpg" : ".svg";
}

function readSvg(file: Buffer) {
    const { start, end } = findData(file);
    return file.subarray(start + SVG_HEADER_SIZE, end);
}
