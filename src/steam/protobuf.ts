/** The part of the Protocol Buffers format that Steam's messages use. */
interface Types {
    bool: boolean;
    int32: number;
    uint32: number;
    float: number;
    uint64: bigint;
    fixed64: bigint;
    fixed32: number;
    string: string;
    bytes: Buffer;
}

type Type = keyof Types | Schema;
type Field = readonly [number: number, type: Type, repeated?: "repeated"];

export interface Schema {
    readonly [name: string]: Field;
}

type ValueOf<T extends Type> = T extends keyof Types
    ? Types[T]
    : T extends Schema
      ? Message<T>
      : never;

/** The fields that Steam doesn't send aren't there, but the repeated ones are always an array. */
export type Message<S extends Schema> = {
    -readonly [
        K in keyof S as S[K] extends readonly [number, Type, "repeated"] ? never : K
    ]?: ValueOf<S[K][1]>;
} & {
    -readonly [
        K in keyof S as S[K] extends readonly [number, Type, "repeated"] ? K : never
    ]: ValueOf<S[K][1]>[];
};

const VARINT = 0;
const EIGHT_BYTES = 1;
const LENGTH = 2;
const FOUR_BYTES = 5;

const WIRE_TYPES: Record<keyof Types, number> = {
    bool: VARINT,
    int32: VARINT,
    uint32: VARINT,
    uint64: VARINT,
    fixed64: EIGHT_BYTES,
    string: LENGTH,
    bytes: LENGTH,
    float: FOUR_BYTES,
    fixed32: FOUR_BYTES,
};

const getWireType = (type: Type) => (typeof type === "string" ? WIRE_TYPES[type] : LENGTH);

export function encode<S extends Schema>(schema: S, message: Partial<Message<S>>): Buffer {
    const parts: Buffer[] = [];
    const values: Record<string, unknown> = message;
    for (const [name, [number, type, repeated]] of Object.entries(schema)) {
        const value = values[name];
        if (value === undefined) continue;
        for (const item of repeated ? (value as unknown[]) : [value]) {
            parts.push(encodeVarint((number << 3) | getWireType(type)), encodeValue(type, item));
        }
    }
    return Buffer.concat(parts);
}

function encodeValue(type: Type, value: unknown): Buffer {
    switch (type) {
        case "bool":
        case "int32":
        case "uint32":
        case "uint64":
            return encodeVarint(value as boolean | number | bigint);
        case "string":
            return withLength(Buffer.from(value as string));
        case "bytes":
            return withLength(value as Buffer);
        case "fixed64": {
            const buffer = Buffer.alloc(8);
            buffer.writeBigUInt64LE(value as bigint);
            return buffer;
        }
        case "fixed32":
        case "float": {
            const buffer = Buffer.alloc(4);
            if (type === "float") buffer.writeFloatLE(value as number);
            else buffer.writeUInt32LE(value as number);
            return buffer;
        }
        default:
            return withLength(encode(type, value as Partial<Message<Schema>>));
    }
}

const withLength = (data: Buffer) => Buffer.concat([encodeVarint(data.length), data]);

function encodeVarint(value: boolean | number | bigint) {
    const bytes: number[] = [];
    // Negative numbers are sent as 64 bits
    let rest = BigInt.asUintN(64, BigInt(value));
    do {
        const byte = Number(rest & 0x7fn);
        rest >>= 7n;
        bytes.push(rest > 0n ? byte | 0x80 : byte);
    } while (rest > 0n);
    return Buffer.from(bytes);
}

export function decode<S extends Schema>(schema: S, data: Buffer): Message<S> {
    const message: Record<string, unknown> = {};
    const fields = new Map<number, [name: string, field: Field]>();
    for (const [name, field] of Object.entries(schema)) {
        fields.set(field[0], [name, field]);
        if (field[2]) message[name] = [];
    }

    const reader = new Reader(data);
    while (!reader.done) {
        const tag = reader.number();
        const wireType = tag & 7;
        const [name, [, type, repeated] = []] = fields.get(tag >>> 3) ?? [];

        if (name === undefined || type === undefined) {
            reader.skip(wireType);
        } else if (repeated) {
            const list = message[name] as unknown[];
            // Numbers can come together in one block
            if (wireType === LENGTH && getWireType(type) !== LENGTH) {
                const block = new Reader(reader.bytes());
                while (!block.done) list.push(decodeValue(type, block));
            } else {
                list.push(readField(name, type, wireType, reader));
            }
        } else {
            message[name] = readField(name, type, wireType, reader);
        }
    }
    return message as Message<S>;
}

function readField(name: string, type: Type, wireType: number, reader: Reader) {
    if (wireType !== getWireType(type)) throw new Error(`Protobuf: ${name} has another type`);
    return decodeValue(type, reader);
}

function decodeValue(type: Type, reader: Reader): unknown {
    switch (type) {
        case "bool":
            return reader.varint() !== 0n;
        case "int32":
            return reader.number() | 0;
        case "uint32":
            return reader.number() >>> 0;
        case "uint64":
            return reader.varint();
        case "fixed64":
            return reader.take(8).readBigUInt64LE();
        case "fixed32":
            return reader.take(4).readUInt32LE();
        case "float":
            return reader.take(4).readFloatLE();
        case "string":
            return reader.bytes().toString();
        case "bytes":
            return reader.bytes();
        default:
            return decode(type, reader.bytes());
    }
}

class Reader {
    readonly #data: Buffer;
    #position = 0;

    constructor(data: Buffer) {
        this.#data = data;
    }

    get done() {
        return this.#position === this.#data.length;
    }

    take(length: number) {
        const end = this.#position + length;
        if (length < 0 || end > this.#data.length)
            throw new Error("Protobuf: the message is incomplete");
        const part = this.#data.subarray(this.#position, end);
        this.#position = end;
        return part;
    }

    varint() {
        let value = 0n;
        for (let shift = 0n; shift < 70n; shift += 7n) {
            const byte = this.take(1).readUInt8();
            value |= BigInt(byte & 0x7f) << shift;
            if (byte < 0x80) return BigInt.asUintN(64, value);
        }
        throw new Error("Protobuf: number that is too long");
    }

    /** Faster than `varint`, for the numbers that aren't bigger than 32 bits. */
    number() {
        const start = this.#position;
        let value = 0;
        for (let shift = 0; shift < 28; shift += 7) {
            const byte = this.#data[this.#position++];
            if (byte === undefined) break;
            value |= (byte & 0x7f) << shift;
            if (byte < 0x80) return value;
        }
        this.#position = start;
        return Number(BigInt.asIntN(53, this.varint()));
    }

    bytes() {
        return this.take(this.number());
    }

    skip(wireType: number) {
        if (wireType === VARINT) this.varint();
        else if (wireType === EIGHT_BYTES) this.take(8);
        else if (wireType === LENGTH) this.bytes();
        else if (wireType === FOUR_BYTES) this.take(4);
        else throw new Error(`Protobuf: unknown type ${wireType}`);
    }
}
