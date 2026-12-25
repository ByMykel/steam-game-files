import { decrypt } from "./decrypt.ts";
import { ManifestFiles, ManifestInfo } from "./messages.ts";
import { decode } from "./protobuf.ts";

const FILES = 0x71f617d0;
const INFO = 0x1f4812be;
const SIGNATURE = 0x1b81b817;
const END = 0x32c415ab;

/** Files are split in chunks of around 1 MB, and each one can be downloaded alone. */
export interface Chunk {
    sha: string;
    /** Position in the file. */
    offset: number;
    size: number;
    compressedSize: number;
}

export interface ManifestFile {
    name: string;
    size: number;
    /** SHA-1 of the content. */
    sha: string;
    chunks: Chunk[];
}

/** Reads the list of files of a depot. The names can be encrypted with the key of the depot. */
export async function parseManifest(
    data: Buffer,
    getKey: () => Promise<Buffer>,
): Promise<ManifestFile[]> {
    const sections = readSections(data);
    const list = sections.get(FILES);
    if (!list) throw new Error("The manifest has no files");
    const { encryptedNames } = decode(ManifestInfo, sections.get(INFO) ?? Buffer.alloc(0));
    const key = encryptedNames ? await getKey() : null;

    return decode(ManifestFiles, list).files.map(({ name = "", size = 0n, sha, chunks }) => ({
        name: (key ? decryptName(name, key) : name).replaceAll("\\", "/"),
        size: Number(size),
        sha: sha?.toString("hex") ?? "",
        chunks: chunks.map(({ sha, offset = 0n, size = 0, compressedSize = 0 }) => ({
            sha: sha?.toString("hex") ?? "",
            offset: Number(offset),
            size,
            compressedSize,
        })),
    }));
}

function readSections(data: Buffer) {
    const sections = new Map<number, Buffer>();
    for (let position = 0; position < data.length;) {
        const type = data.readUInt32LE(position);
        if (type === END) break;
        if (![FILES, INFO, SIGNATURE].includes(type)) {
            throw new Error(`The manifest has an unknown section ${type.toString(16)}`);
        }
        const start = position + 8;
        position = start + data.readUInt32LE(position + 4);
        if (position > data.length) throw new Error("The manifest is incomplete");
        sections.set(type, data.subarray(start, position));
    }
    return sections;
}

const decryptName = (name: string, key: Buffer) =>
    decrypt(Buffer.from(name, "base64"), key).toString().replace(/\0.*$/s, "");
