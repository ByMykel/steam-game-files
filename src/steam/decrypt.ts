import { createDecipheriv } from "node:crypto";

const IV_SIZE = 16;

/** Decrypts the names and the chunks of a depot. The first bytes are the IV, encrypted too. */
export function decrypt(data: Buffer, key: Buffer) {
    const ivDecipher = createDecipheriv("aes-256-ecb", key, null).setAutoPadding(false);
    const iv = ivDecipher.update(data.subarray(0, IV_SIZE));
    const decipher = createDecipheriv("aes-256-cbc", key, iv);
    return Buffer.concat([decipher.update(data.subarray(IV_SIZE)), decipher.final()]);
}
