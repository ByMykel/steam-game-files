export type Value = string | number | boolean | null | KeyValues | KeyValues[];

export interface KeyValues {
    [key: string]: Value;
}

export interface ParseOptions {
    /** Blocks that are kept apart, in an array, instead of merged with the ones of the same key. */
    arrays?: readonly string[];
    /** Same output as @node-steam/vdf: "1.50" is the number 1.5, and \n stays as two characters. */
    legacy?: boolean;
}

const TOKEN = new RegExp(
    [
        /\/\/[^\n]*/, // Comment
        /\[[^\]\n]*\]/, // Condition, like [$X360]
        /"(?<quoted>(?:[^"\\]|\\[\s\S])*)"/,
        /(?<brace>[{}])/,
        /(?<unquoted>[^\s"{}\0]+)/, // Some files of TF2 end with a \0
        /(?<openQuote>")/,
    ]
        .map(({ source }) => source)
        .join("|"),
    "g",
);

/**
 * Converts Valve's KeyValues format to an object. Blocks with the same key are merged, and with
 * values the last one wins.
 */
export function parseKeyValues(
    text: string,
    { arrays = [], legacy = false }: ParseOptions = {},
): KeyValues {
    const root: KeyValues = {};
    const parents: KeyValues[] = [];
    let block = root;
    let key: string | null = null;

    function fail(problem: string, position = text.length): never {
        const line = text.slice(0, position).split("\n").length;
        throw new Error(`KeyValues: ${problem} on line ${line}`);
    }

    for (const { groups = {}, index } of text.matchAll(TOKEN)) {
        const { quoted, unquoted, brace, openQuote } = groups;
        const string = quoted ?? unquoted;

        if (openQuote) fail("quote that isn't closed", index);

        if (brace === "{") {
            if (key === null) return fail("block without a name", index);
            parents.push(block);
            block = openBlock(block, key, arrays.includes(key));
            key = null;
        } else if (brace === "}") {
            if (key !== null) fail(`"${key}" has no value`, index);
            block = parents.pop() ?? fail("closing brace without a block", index);
        } else if (string !== undefined && key === null) {
            key = legacy ? string : unescape(string);
        } else if (string !== undefined && key !== null) {
            block[key] = legacy ? toLegacyValue(string) : unescape(string);
            key = null;
        }
    }

    if (key !== null) fail(`"${key}" has no value`);
    if (parents.length > 0) fail("block that isn't closed");
    return root;
}

/** Adds a block to its parent and returns it. If it's there already, returns the same one. */
function openBlock(parent: KeyValues, key: string, isArray: boolean): KeyValues {
    const existing = parent[key];
    const block: KeyValues = {};

    if (isArray) {
        if (Array.isArray(existing)) existing.push(block);
        else parent[key] = [block];
        return block;
    }

    if (isBlock(existing)) return existing;
    parent[key] = block;
    return block;
}

function isBlock(value: Value | undefined): value is KeyValues {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function unescape(text: string) {
    return text.replace(/\\([nt"\\])/g, (_, char: string) => {
        if (char === "n") return "\n";
        if (char === "t") return "\t";
        return char;
    });
}

function toLegacyValue(text: string) {
    if (text === "true") return true;
    if (text === "false") return false;
    if (text === "null") return null;
    if (text !== "" && !Number.isNaN(Number(text))) return Number(text);
    // @node-steam/vdf trims the first line of the texts with more than one
    return text.replace(/[^\S\n]*\n/, "\n");
}
