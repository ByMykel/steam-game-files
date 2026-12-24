import zlib from "node:zlib";

const SIGNATURE = 0x55aa1234;
const VERSION = 2;
const HEADER_SIZE = 28;
const ENTRY_SIZE = 18;

/** Number of archive of the files that are inside pak01_dir.vpk. */
const IN_INDEX = 0x7fff;

interface VpkFile {
    crc: number;
    archive: number;
    offset: number;
    size: number;
    /** First bytes of the file, which can be in the index. */
    preload: Buffer;
}

/** Where the content of a file is inside an archive. */
export interface Part {
    offset: number;
    size: number;
}

/** Reads pak01_dir.vpk, the index that says which archive (pak01_000.vpk...) has each file. */
export class Vpk {
    readonly #name: string;
    readonly #index: Buffer;
    readonly #files: Map<string, VpkFile>;

    constructor(name: string, index: Buffer) {
        checkHeader(name, index);
        this.#name = name;
        this.#index = index;
        this.#files = readFiles(index);
    }

    /** Paths of all the files, in the order they have in the archives. */
    get names() {
        return [...this.#files]
            .sort(([, a], [, b]) => a.archive - b.archive || a.offset - b.offset)
            .map(([name]) => name);
    }

    checksumOf(name: string) {
        return this.#getFile(name).crc.toString(16).padStart(8, "0");
    }

    /** readArchive gets the part of the archive that has the file. */
    async read(name: string, readArchive: (archive: string, part: Part) => Promise<Buffer>) {
        const { crc, archive, offset, size, preload } = this.#getFile(name);

        let data: Buffer = Buffer.alloc(0);
        if (archive === IN_INDEX) data = this.#readFromIndex(offset, size);
        else if (size > 0)
            data = await readArchive(this.#getArchiveName(archive), { offset, size });

        const content = Buffer.concat([preload, data]);
        if (zlib.crc32(content) !== crc) {
            throw new Error(`${name} is damaged, its CRC is different`);
        }
        return content;
    }

    #getFile(name: string) {
        const file = this.#files.get(name);
        if (!file) throw new Error(`${name} isn't in ${this.#name}`);
        return file;
    }

    #getArchiveName(archive: number) {
        return this.#name.replace("_dir", `_${String(archive).padStart(3, "0")}`);
    }

    #readFromIndex(offset: number, size: number) {
        const treeSize = this.#index.readUInt32LE(8);
        const start = HEADER_SIZE + treeSize + offset;
        return this.#index.subarray(start, start + size);
    }
}

function checkHeader(name: string, index: Buffer) {
    const isVpk =
        index.length >= HEADER_SIZE &&
        index.readUInt32LE(0) === SIGNATURE &&
        index.readUInt32LE(4) === VERSION;
    if (!isVpk) throw new Error(`${name} isn't a VPK of version ${VERSION}`);
}

function readFiles(index: Buffer) {
    const files = new Map<string, VpkFile>();
    let position = HEADER_SIZE;

    function readString() {
        const end = index.indexOf(0, position);
        if (end === -1) throw new Error("The index of the VPK is cut");
        const text = index.toString("utf8", position, end);
        position = end + 1;
        return text;
    }

    function readFile(): VpkFile {
        const preloadStart = position + ENTRY_SIZE;
        const preloadEnd = preloadStart + index.readUInt16LE(position + 4);
        const file = {
            crc: index.readUInt32LE(position),
            archive: index.readUInt16LE(position + 6),
            offset: index.readUInt32LE(position + 8),
            size: index.readUInt32LE(position + 12),
            preload: index.subarray(preloadStart, preloadEnd),
        };
        position = preloadEnd;
        return file;
    }

    // It's a tree: extensions, then folders, then names. An empty text ends each level
    for (let extension = readString(); extension; extension = readString()) {
        for (let folder = readString(); folder; folder = readString()) {
            // The files that aren't in a folder have a space
            const prefix = folder === " " ? "" : `${folder}/`;
            for (let name = readString(); name; name = readString()) {
                files.set(`${prefix}${name}.${extension}`, readFile());
            }
        }
    }
    return files;
}
