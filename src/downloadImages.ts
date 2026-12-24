import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { getImageName, getSavedName, isImageName, toImage } from "./formats/image.ts";
import { type Game, type GameConfig, getGame } from "./games.ts";
import { openArchives } from "./source.ts";
import { connect, type Steam } from "./steam/client.ts";

export interface ImageOptions {
    game: Game;
    /**
     * Folders or images inside the game. A * is any text, like "panorama/images/econ/stickers" or
     * "panorama/images/econ/tools/tag.png".
     */
    images: string[];
    /** Folders or images to leave out. A * is any text, like in "*_small.png". */
    ignore?: string[];
    /** Folder for the images. They keep the folders they have in the game. "images" by default. */
    output?: string;
    /** File in that folder with the version of the game. "version.txt" by default. */
    versionFile?: string;
    /** File in that folder to know what changes. "images-checksums.json" by default. */
    checksumsFile?: string;
}

export interface ImageResult {
    /** Version of the game, which is the id of its manifest on Steam. */
    version: string;
    /** True if the game has a new version or there were images that weren't in the last run. */
    updated: boolean;
    /** Paths of the images that were saved, which are the new ones and the ones that changed. */
    changed: string[];
    /** Images you asked for that the game doesn't have. */
    missing: string[];
}

interface Checksums {
    /** Version of the game they're from. If a run fails there isn't one, so the next one repeats it. */
    version?: string;
    /** Changes when you ask for other images. */
    options?: string;
    /** Checksum of each image, or null if the game doesn't have it. */
    images: Record<string, string | null>;
}

/** Saves the new and changed images of a game as PNG, JPEG or SVG, if there is a new version of the game. */
export function downloadImages(options: ImageOptions): Promise<ImageResult> {
    return downloadImagesWith(connect, options);
}

/**
 * The same, with the connection as a parameter so the tests can use a fake one.
 * @internal
 */
export async function downloadImagesWith(
    connectTo: (game: GameConfig) => Promise<Steam>,
    {
        game: gameName,
        images,
        ignore = [],
        output = "images",
        versionFile = "version.txt",
        checksumsFile = "images-checksums.json",
    }: ImageOptions,
): Promise<ImageResult> {
    const game = getGame(gameName);
    if (images.length === 0) throw new Error("images is empty");

    const steam = await connectTo(game);
    try {
        const version = steam.manifestId;
        const versionPath = path.join(output, versionFile);
        const checksumsPath = path.join(output, checksumsFile);
        const saved = readChecksums(checksumsPath);
        const options = createHash("sha1")
            .update(JSON.stringify([images, ignore]))
            .digest("hex");
        const isSame = saved.version === version && saved.options === options;
        console.log(`Latest version: ${version}`);
        if (isSame && fs.existsSync(versionPath)) {
            console.log("Already downloaded");
            return { version, updated: false, changed: [], missing: getMissing(saved) };
        }

        const archives = await openArchives(steam, { folder: game.folder, vpk: game.imagesVpk });
        const files = getImageFiles(archives.names);
        const checksums: Checksums = { version, options, images: {} };
        for (const name of findImages(images, ignore, [...files.keys()])) {
            const file = files.get(name);
            checksums.images[name] = file === undefined ? null : await archives.checksumOf(file);
        }

        // In the order they have in the archives, so the ones that are together are downloaded once
        const changed = [...files].filter(([name]) => {
            const checksum = checksums.images[name];
            return checksum !== undefined && checksum !== saved.images[name];
        });
        console.log(
            `${changed.length} of ${Object.keys(checksums.images).length} images to download`,
        );

        fs.mkdirSync(output, { recursive: true });
        // Without the ones that change, so if this run fails halfway the next one repeats them
        const names = new Set(changed.map(([name]) => name));
        writeChecksums(checksumsPath, {
            images: Object.fromEntries(
                Object.entries(saved.images).filter(([name]) => !names.has(name)),
            ),
        });
        const savedNames: string[] = [];
        for (const [name, file] of changed) {
            const image = toImage(file, await archives.read(file));
            const savedName = getSavedName(name, image);
            const target = path.join(output, savedName);
            fs.mkdirSync(path.dirname(target), { recursive: true });
            fs.writeFileSync(target, image);
            savedNames.push(savedName);
            console.log(`Saved ${savedName}`);
        }
        fs.writeFileSync(versionPath, version);
        writeChecksums(checksumsPath, checksums);
        console.log(`${(steam.downloadedBytes / 1e6).toFixed(1)} MB downloaded`);
        return {
            version,
            updated: true,
            changed: savedNames.sort(),
            missing: getMissing(checksums),
        };
    } finally {
        steam.close();
    }
}

/** Name of each image and its file in the game. */
function getImageFiles(files: string[]) {
    const images = new Map<string, string>();
    for (const file of files) {
        const name = getImageName(file);
        if (name !== null) images.set(name, file);
    }
    return images;
}

function findImages(requested: string[], ignore: string[], available: string[]) {
    const isIgnored = createFilter(ignore);
    return requested
        .flatMap(name => {
            if (isImageName(name) && !name.includes("*")) return [name];
            const folder = createPattern(name);
            const found = available.filter(image => folder.test(image));
            if (found.length === 0) throw new Error(`${name} has no images`);
            return found;
        })
        .filter(name => !isIgnored(name));
}

/** The names without a * are searched in a set, as testing thousands of patterns is slow. */
function createFilter(names: string[]) {
    const exact = new Set(names.map(name => name.replace(/\/$/, "")));
    const patterns = names.filter(name => name.includes("*")).map(createPattern);
    return (image: string) => {
        const parts = image.split("/");
        return (
            parts.some((_, i) => exact.has(parts.slice(0, i + 1).join("/"))) ||
            patterns.some(pattern => pattern.test(image))
        );
    };
}

/** Matches an image, or all the ones of a folder. */
function createPattern(name: string) {
    const text = name
        .replace(/\/$/, "")
        .split("*")
        .map(part => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
        .join(".*");
    return new RegExp(`^${text}(/|$)`);
}

function getMissing({ images }: Checksums) {
    return Object.keys(images).filter(name => images[name] === null);
}

function readChecksums(file: string): Checksums {
    if (!fs.existsSync(file)) return { images: {} };
    return JSON.parse(fs.readFileSync(file, "utf8")) as Checksums;
}

function writeChecksums(file: string, { images, ...rest }: Checksums) {
    const sorted = Object.fromEntries(
        Object.keys(images)
            .sort()
            .map(name => [name, images[name]]),
    );
    fs.writeFileSync(file, JSON.stringify({ ...rest, images: sorted }, null, 4));
}
