import fs from "node:fs";
import path from "node:path";
import { createChecksums, isSameFile, readChecksums } from "./checksums.ts";
import { parseKeyValues } from "./formats/keyValues.ts";
import { type GameConfig, getGame } from "./games.ts";
import { type DownloadOptions, getOutputs, type Output } from "./options.ts";
import { openSource, type Source } from "./source.ts";
import { connect, type Steam } from "./steam/client.ts";

export interface DownloadResult {
    /** Version of the game, which is the id of its manifest on Steam. */
    version: string;
    /** True if the game has a new version or there were files missing. */
    updated: boolean;
}

/** Downloads files of a game and saves them in a folder, if there is a new version of the game. */
export function downloadFiles(options: DownloadOptions): Promise<DownloadResult> {
    return downloadFilesWith(connect, options);
}

/**
 * The same, with the connection as a parameter so the tests can use a fake one.
 * @internal
 */
export async function downloadFilesWith(
    connectTo: (game: GameConfig) => Promise<Steam>,
    {
        game: gameName,
        files,
        save = ["json"],
        output = "files",
        versionFile = "version.txt",
        checksumsFile = "files-checksums.json",
        indent,
    }: DownloadOptions,
): Promise<DownloadResult> {
    const game = getGame(gameName);
    const outputs = getOutputs(files, save, [versionFile, checksumsFile]);

    const steam = await connectTo(game);
    try {
        const version = steam.manifestId;
        const versionPath = path.join(output, versionFile);
        const checksumsPath = path.join(output, checksumsFile);
        const savedChecksums = readChecksums(checksumsPath);
        console.log(`Latest version: ${version}`);
        if (
            savedChecksums?.version === version &&
            hasEveryFile(output, [...outputs, { name: versionFile }])
        ) {
            console.log("Already downloaded");
            return { version, updated: false };
        }

        const source = await openSource(steam, game);
        const checksums = createChecksums(version, await getChecksums(source, files), indent);

        const changed = files.filter(file => {
            const isSaved = hasEveryFile(output, outputsOf(file, outputs));
            return !isSaved || !isSameFile(file, savedChecksums, checksums);
        });
        console.log(`${changed.length} of ${files.length} files to download`);

        fs.mkdirSync(output, { recursive: true });
        // If this run fails halfway, the old checksums don't match the files anymore,
        // and without them the next run does everything again
        fs.rmSync(checksumsPath, { force: true });
        for (const file of changed) {
            console.log(`Downloading ${file}`);
            const data = await source.read(file);
            for (const { format, name } of outputsOf(file, outputs)) {
                const content = format === "json" ? toJson(data, game, indent) : data;
                fs.writeFileSync(path.join(output, name), content);
                console.log(`Saved ${name}`);
            }
        }
        fs.writeFileSync(versionPath, version);
        fs.writeFileSync(checksumsPath, JSON.stringify(checksums, null, 4));
        console.log(`${(steam.downloadedBytes / 1e6).toFixed(1)} MB downloaded`);
        return { version, updated: true };
    } finally {
        steam.close();
    }
}

async function getChecksums(source: Source, files: string[]) {
    const checksums: Record<string, string> = {};
    for (const file of files) checksums[file] = await source.checksumOf(file);
    return checksums;
}

function outputsOf(file: string, outputs: Output[]) {
    return outputs.filter(output => output.file === file);
}

function hasEveryFile(folder: string, outputs: Pick<Output, "name">[]) {
    return outputs.every(({ name }) => fs.existsSync(path.join(folder, name)));
}

function toJson(data: Buffer, game: GameConfig, indent?: number) {
    // The texts of Team Fortress 2 are in UTF-16
    const isUtf16 = data[0] === 0xff && data[1] === 0xfe;
    const text = data.toString(isUtf16 ? "utf16le" : "utf8");
    return JSON.stringify(parseKeyValues(text, game.parse), null, indent);
}
