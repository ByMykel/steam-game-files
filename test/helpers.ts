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
export const writeVpk = (folder: string, files: Record<string, VpkEntry>) => {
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
    const dirFile = path.join(folder, "pak01_dir.vpk");
    fs.writeFileSync(
        dirFile,
        Buffer.concat([header, ...tree, archives.get(undefined) ?? Buffer.alloc(0)]),
    );
    for (const [archive, data] of archives) {
        if (archive !== undefined)
            fs.writeFileSync(
                path.join(folder, `pak01_${String(archive).padStart(3, "0")}.vpk`),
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
