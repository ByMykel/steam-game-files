import fs from "node:fs";
import { isDeepStrictEqual } from "node:util";

/** What the saved files were made from, to know which ones have to be made again. */
export interface Checksums {
    /** Version of the game they're from. */
    version: string;
    /** The JSON can change with these, also if the file of the game is the same. */
    madeWith: { library: string; indent: number };
    /** Checksum of each file of the game. */
    files: Record<string, string>;
}

const { version: library } = JSON.parse(
    fs.readFileSync(new URL("../package.json", import.meta.url), "utf8"),
) as { version: string };

export function createChecksums(
    version: string,
    files: Record<string, string>,
    indent = 0,
): Checksums {
    return { version, madeWith: { library, indent }, files };
}

export function readChecksums(path: string): Checksums | null {
    return fs.existsSync(path) ? (JSON.parse(fs.readFileSync(path, "utf8")) as Checksums) : null;
}

export function isSameFile(file: string, saved: Checksums | null, current: Checksums) {
    return (
        saved !== null &&
        isDeepStrictEqual(saved.madeWith, current.madeWith) &&
        saved.files[file] === current.files[file]
    );
}
