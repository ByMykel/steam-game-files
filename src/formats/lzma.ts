const HALF = 1 << 10;
const PROBABILITY_BITS = 11;
const LEARNING_SPEED = 5;
const MIN_RANGE = 2 ** 24;

const STATES = 12;
const MIN_MATCH = 2;
/** Below this state, the last thing that was written is a literal. */
const FIRST_MATCH_STATE = 7;

const createProbabilities = (size: number) => new Uint16Array(size).fill(HALF);

/** Decompresses LZMA data. Node doesn't have it. The five bytes of `properties` go before the data. */
export function decompressLzma(properties: Buffer, data: Buffer, size: number) {
    const settings = properties.readUInt8(0);
    if (settings >= 9 * 5 * 5) throw new Error("The LZMA data is damaged");
    const literalBits = settings % 9;
    const literalPositionBits = Math.floor(settings / 9) % 5;
    const positionBits = Math.floor(settings / 45);

    const decoder = new RangeDecoder(data);
    const result = Buffer.alloc(size);
    let written = 0;
    let state = 0;
    /** The last four distances. A match can repeat one of them. */
    let distances: [number, number, number, number] = [0, 0, 0, 0];

    const isMatch = createProbabilities(STATES << 4);
    const isRepeat = createProbabilities(STATES);
    const isRepeat0 = createProbabilities(STATES);
    const isRepeat0Long = createProbabilities(STATES << 4);
    const isRepeat1 = createProbabilities(STATES);
    const isRepeat2 = createProbabilities(STATES);
    const literals = createProbabilities(0x300 << (literalBits + literalPositionBits));
    const matchLength = new LengthDecoder(decoder);
    const repeatLength = new LengthDecoder(decoder);
    const distanceSlots = Array.from({ length: 4 }, () => createProbabilities(64));
    const distanceBits = createProbabilities(128);
    const alignBits = createProbabilities(16);

    function readLiteral() {
        const previous = written > 0 ? (result[written - 1] as number) : 0;
        const position = written & ((1 << literalPositionBits) - 1);
        const start = 0x300 * ((position << literalBits) + (previous >> (8 - literalBits)));

        let symbol = 1;
        if (state >= FIRST_MATCH_STATE) {
            // After a match, the byte that would come next in it helps to guess this one
            let expected = result[written - distances[0] - 1] as number;
            while (symbol < 0x100) {
                const expectedBit = (expected >> 7) & 1;
                expected <<= 1;
                const bit = decoder.bit(literals, start + ((1 + expectedBit) << 8) + symbol);
                symbol = (symbol << 1) | bit;
                if (bit !== expectedBit) break;
            }
        }
        while (symbol < 0x100) symbol = (symbol << 1) | decoder.bit(literals, start + symbol);
        return symbol & 0xff;
    }

    function readDistance(length: number) {
        const slots = distanceSlots[Math.min(length - MIN_MATCH, 3)] as Uint16Array;
        const slot = decoder.tree(slots, 6);
        if (slot < 4) return slot;

        const extraBits = (slot >> 1) - 1;
        const base = (2 | (slot & 1)) * 2 ** extraBits;
        if (slot < 14) return base + decoder.reverseTree(distanceBits, base - slot, extraBits);
        return base + decoder.direct(extraBits - 4) * 16 + decoder.reverseTree(alignBits, 0, 4);
    }

    while (written < size) {
        const position = written & ((1 << positionBits) - 1);
        const stateAndPosition = (state << 4) + position;

        if (!decoder.bit(isMatch, stateAndPosition)) {
            result[written] = readLiteral();
            written++;
            state = state < 4 ? 0 : state < 10 ? state - 3 : state - 6;
            continue;
        }

        const afterLiteral = state < FIRST_MATCH_STATE;
        const [first, second, third, fourth] = distances;
        let length: number;
        if (!decoder.bit(isRepeat, state)) {
            length = matchLength.read(position);
            distances = [readDistance(length), first, second, third];
            state = afterLiteral ? 7 : 10;
        } else if (decoder.bit(isRepeat0, state)) {
            if (!decoder.bit(isRepeat1, state)) distances = [second, first, third, fourth];
            else if (!decoder.bit(isRepeat2, state)) distances = [third, first, second, fourth];
            else distances = [fourth, first, second, third];
            length = repeatLength.read(position);
            state = afterLiteral ? 8 : 11;
        } else if (decoder.bit(isRepeat0Long, stateAndPosition)) {
            length = repeatLength.read(position);
            state = afterLiteral ? 8 : 11;
        } else {
            length = 1;
            state = afterLiteral ? 9 : 11;
        }

        const distance = distances[0] + 1;
        const end = written + length;
        if (distance > written || end > size) throw new Error("The LZMA data is damaged");
        // Byte by byte, as it can copy what it has just written
        for (; written < end; written++) result[written] = result[written - distance] as number;
    }
    return result;
}

/** Reads bits that are stored with their probability: the more probable, the less space. */
class RangeDecoder {
    readonly #data: Buffer;
    #position = 5;
    #range = 0xffffffff;
    #code: number;

    constructor(data: Buffer) {
        this.#data = data;
        // The first byte is always 0
        this.#code = data.readUInt32BE(1);
    }

    bit(probabilities: Uint16Array, index: number) {
        const probability = probabilities[index] as number;
        const bound = (this.#range >>> PROBABILITY_BITS) * probability;
        let bit: 0 | 1;
        if (this.#code < bound) {
            this.#range = bound;
            probabilities[index] = probability + ((2 * HALF - probability) >> LEARNING_SPEED);
            bit = 0;
        } else {
            this.#range -= bound;
            this.#code -= bound;
            probabilities[index] = probability - (probability >> LEARNING_SPEED);
            bit = 1;
        }
        this.#fill();
        return bit;
    }

    /** Bits without a probability. */
    direct(count: number) {
        let value = 0;
        for (let i = 0; i < count; i++) {
            this.#range >>>= 1;
            const bit = this.#code >= this.#range ? 1 : 0;
            if (bit) this.#code -= this.#range;
            value = value * 2 + bit;
            this.#fill();
        }
        return value;
    }

    tree(probabilities: Uint16Array, bits: number, start = 0) {
        let node = 1;
        for (let i = 0; i < bits; i++) node = (node << 1) | this.bit(probabilities, start + node);
        return node - (1 << bits);
    }

    /** Like `tree`, but the lowest bit is the first one. */
    reverseTree(probabilities: Uint16Array, start: number, bits: number) {
        let node = 1;
        let value = 0;
        for (let i = 0; i < bits; i++) {
            const bit = this.bit(probabilities, start + node);
            node = (node << 1) | bit;
            value |= bit << i;
        }
        return value;
    }

    #fill() {
        if (this.#range >= MIN_RANGE) return;
        const byte = this.#data[this.#position++];
        if (byte === undefined) throw new Error("The LZMA data is damaged");
        this.#range = (this.#range << 8) >>> 0;
        this.#code = ((this.#code << 8) | byte) >>> 0;
    }
}

class LengthDecoder {
    readonly #decoder: RangeDecoder;
    readonly #choices = createProbabilities(2);
    readonly #short = createProbabilities(16 << 3);
    readonly #medium = createProbabilities(16 << 3);
    readonly #long = createProbabilities(1 << 8);

    constructor(decoder: RangeDecoder) {
        this.#decoder = decoder;
    }

    read(position: number) {
        const decoder = this.#decoder;
        if (!decoder.bit(this.#choices, 0)) {
            return MIN_MATCH + decoder.tree(this.#short, 3, position << 3);
        }
        if (!decoder.bit(this.#choices, 1)) {
            return MIN_MATCH + 8 + decoder.tree(this.#medium, 3, position << 3);
        }
        return MIN_MATCH + 16 + decoder.tree(this.#long, 8);
    }
}
