import path from "node:path";
import type { Game } from "./games.ts";

const FORMATS = ["json", "original"] as const;

export type SaveFormat = (typeof FORMATS)[number];

export interface DownloadOptions {
    game: Game;
    /** Paths of the files inside the game, like "scripts/items/items_game.txt". */
    files: string[];
    /** "json" converts the files, "original" saves them as they are. ["json"] by default. */
    save?: SaveFormat[];
    /** Folder for the files. "files" by default. */
    output?: string;
    /** File in that folder with the version of the game. "version.txt" by default. */
    versionFile?: string;
    /** File in that folder to know what changes. "files-checksums.json" by default. */
    checksumsFile?: string;
    /** Spaces of the JSON. By default it has one line. */
    indent?: number;
}

/** A file that will be written. */
export interface Output {
    /** Path inside the game. */
    file: string;
    format: SaveFormat;
    /** Name in the output folder. */
    name: string;
}

/** Every file that will be written, or an error if the options can't work. */
export function getOutputs(files: string[], save: SaveFormat[], otherFiles: string[]): Output[] {
    if (files.length === 0) throw new Error("files is empty");
    if (save.length === 0 || !save.every(format => FORMATS.includes(format))) {
        throw new Error(`save has to be a list with some of these: ${FORMATS.join(", ")}`);
    }

    const outputs = files.flatMap(file =>
        save.map(format => ({ file, format, name: getName(file, format) })),
    );

    const names = new Set(otherFiles);
    for (const { name } of outputs) {
        if (names.has(name)) throw new Error(`Two files would be saved as ${name}`);
        names.add(name);
    }
    return outputs;
}

function getName(file: string, format: SaveFormat) {
    const { name, base } = path.parse(file);
    return format === "json" ? `${name}.json` : base;
}
