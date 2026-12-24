const SIGNATURE = Buffer.from([0xff, 0xd8, 0xff]);

export function isJpeg(data: Buffer) {
    return data.subarray(0, SIGNATURE.length).equals(SIGNATURE);
}
