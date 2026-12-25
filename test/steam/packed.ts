import { createCipheriv, randomBytes } from "node:crypto";
import { crc32, deflateRawSync, zstdCompressSync } from "node:zlib";
import { ManifestFiles, ManifestInfo } from "../../src/steam/messages.ts";
import { encode, type Message } from "../../src/steam/protobuf.ts";

const numbers = (...values: number[]) => {
    const buffer = Buffer.alloc(values.length * 4);
    values.forEach((value, i) => buffer.writeUInt32LE(value, i * 4));
    return buffer;
};

export const packZstd = (content: Buffer) =>
    Buffer.concat([
        Buffer.from("VSZa"),
        numbers(0),
        zstdCompressSync(content),
        numbers(crc32(content), content.length, 0),
        Buffer.from("zsv"),
    ]);

/** Always the same content, because Node can't compress in this format. */
export function packLzma() {
    const content = Buffer.from("weapon_ak47 ".repeat(20));
    const compressed = Buffer.from("XQAAAAQAO5lISXfMSXu0PPPxaq+6vAuZq//+qWAA", "base64");
    const end = numbers(crc32(content), content.length);
    const data = Buffer.concat([
        Buffer.from("VZa"),
        numbers(0),
        compressed,
        end,
        Buffer.from("zv"),
    ]);
    return { content, data };
}

export function packZip(content: Buffer, compressed = true) {
    const data = compressed ? deflateRawSync(content) : content;
    const header = Buffer.alloc(31);
    header.writeUInt32LE(0x04034b50);
    header.writeUInt16LE(1, 26);
    const entry = Buffer.alloc(47);
    entry.writeUInt32LE(0x02014b50);
    entry.writeUInt16LE(compressed ? 8 : 0, 10);
    numbers(crc32(content), data.length, content.length).copy(entry, 16);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50);
    end.writeUInt32LE(header.length + data.length, 16);
    return Buffer.concat([header, data, entry, end]);
}

export function encrypt(data: Buffer, key: Buffer) {
    const iv = randomBytes(16);
    const ivCipher = createCipheriv("aes-256-ecb", key, null).setAutoPadding(false);
    const cipher = createCipheriv("aes-256-cbc", key, iv);
    return Buffer.concat([ivCipher.update(iv), cipher.update(data), cipher.final()]);
}

export function packManifest({ files }: Message<typeof ManifestFiles>, key?: Buffer) {
    const list = key
        ? files.map(file => ({
              ...file,
              name: encrypt(Buffer.from(`${file.name}\0`), key).toString("base64"),
          }))
        : files;
    const filesData = encode(ManifestFiles, { files: list });
    const info = encode(ManifestInfo, { encryptedNames: key !== undefined });
    return Buffer.concat([
        numbers(0x71f617d0, filesData.length),
        filesData,
        numbers(0x1f4812be, info.length),
        info,
        numbers(0x1b81b817, 4, 0),
        numbers(0x32c415ab),
    ]);
}
