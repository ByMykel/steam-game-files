import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { beforeEach, test } from "node:test";
import { downloadImagesWith, type ImageOptions } from "../src/downloadImages.ts";
import { encodePng } from "../src/formats/png.ts";
import type { GameConfig } from "../src/games.ts";
import type { Steam } from "../src/steam/client.ts";
import {
    createBlock,
    createResource,
    createTexture,
    createVtf,
    RED,
    tempFolder,
    writeVpk,
} from "./helpers.ts";

const ECON = "panorama/images/econ";

beforeEach(() => process.chdir(tempFolder()));

const pngOf = (color: number) =>
    encodePng({ data: Buffer.from([color, 0, 0, 255]), width: 1, height: 1 });
const textureOf = (color: number) =>
    createTexture({ format: 16, width: 1, height: 1, content: pngOf(color) });

/** Instead of Steam, serves a game with these images. */
const fakeSteam = (files: Record<string, Buffer>, manifestId = "1") => {
    const source = tempFolder();
    const entries = Object.entries(files);
    writeVpk(
        source,
        Object.fromEntries(
            entries.map(([name, content], i) => [`${ECON}/${name}`, { content, archive: i }]),
        ),
    );
    const downloads: string[] = [];
    const state = { closed: 0, isBroken: false };
    const open = async (_game: GameConfig): Promise<Steam> => ({
        manifestId,
        checksumOf: async () => assert.fail("The checksums are in the index"),
        read: async (name, part) => {
            const file = path.basename(name);
            if (state.isBroken && file === "pak01_001.vpk") throw new Error("Connection lost");
            downloads.push(file);
            const data = fs.readFileSync(path.join(source, file));
            return part ? data.subarray(part.offset, part.offset + part.size) : data;
        },
        downloadedBytes: 0,
        close: () => state.closed++,
    });
    return {
        run: (options: Partial<ImageOptions> = {}) =>
            downloadImagesWith(open, { game: "dota", images: [ECON], ...options }),
        downloads,
        state,
    };
};

const read = (name: string, output = "images") => fs.readFileSync(path.join(output, ECON, name));
const exists = (name: string) => fs.existsSync(path.join("images", ECON, name));
const names = (...images: string[]) => images.map(name => `${ECON}/${name}`);

test("saves the images of a folder as PNG and SVG, in the folders of the game", async () => {
    const steam = fakeSteam({
        "tools/tag_png.vtex_c": textureOf(1),
        "set.vsvg_c": createResource(Buffer.from("123456<svg></svg>")),
        "notes.txt": Buffer.from("not an image"),
    });
    assert.deepEqual(await steam.run(), {
        version: "1",
        updated: true,
        changed: names("set.svg", "tools/tag.png"),
        missing: [],
    });
    assert.deepEqual(read("tools/tag.png"), pngOf(1));
    assert.equal(read("set.svg").toString(), "<svg></svg>");
    assert.equal(fs.readFileSync("images/version.txt", "utf8"), "1");
    assert.deepEqual(steam.downloads, ["pak01_dir.vpk", "pak01_000.vpk", "pak01_001.vpk"]);
    assert.equal(steam.state.closed, 1);
});

test("images: a folder doesn't include others that start the same, and one image can be asked alone", async () => {
    const files = {
        "tools/a_png.vtex_c": textureOf(1),
        "tools2/b_png.vtex_c": textureOf(2),
        "other/c_png.vtex_c": textureOf(3),
        "other/d_png.vtex_c": textureOf(4),
    };
    for (const folder of [`${ECON}/tools`, `${ECON}/tools/`]) {
        const { changed } = await fakeSteam(files).run({
            images: [folder, `${ECON}/other/c.png`],
            output: folder.endsWith("/") ? "one" : "two",
        });
        assert.deepEqual(changed, names("other/c.png", "tools/a.png"));
    }
});

test("output and versionFile", async () => {
    await fakeSteam({ "a_png.vtex_c": textureOf(1) }).run({
        output: "static",
        versionFile: "manifestId.txt",
    });
    assert.deepEqual(fs.readdirSync("static").sort(), [
        "images-checksums.json",
        "manifestId.txt",
        "panorama",
    ]);
    assert.deepEqual(read("a.png", "static"), pngOf(1));
});

test("an image the game doesn't have is in missing, and isn't looked for again", async () => {
    const images = names("a.png", "b.png");
    const files = { "a_png.vtex_c": textureOf(1) };
    const first = await fakeSteam(files).run({ images });
    assert.deepEqual(first.changed, names("a.png"));
    assert.deepEqual(first.missing, names("b.png"));

    const steam = fakeSteam(files);
    assert.deepEqual(await steam.run({ images }), {
        version: "1",
        updated: false,
        changed: [],
        missing: names("b.png"),
    });
    assert.deepEqual(steam.downloads, []);

    const later = await fakeSteam({ ...files, "b_png.vtex_c": textureOf(2) }, "2").run({ images });
    assert.deepEqual(later.changed, names("b.png"));
    assert.deepEqual(later.missing, []);
});

test("nothing is downloaded if the version is the same", async () => {
    const files = { "a_png.vtex_c": textureOf(1) };
    await fakeSteam(files).run();
    const steam = fakeSteam(files);
    const { updated, changed } = await steam.run();
    assert.deepEqual({ updated, changed }, { updated: false, changed: [] });
    assert.deepEqual(steam.downloads, []);
    assert.equal(steam.state.closed, 1);
});

test("a folder added later is downloaded, also if the version is the same", async () => {
    const files = { "a/a_png.vtex_c": textureOf(1), "b/b_png.vtex_c": textureOf(2) };
    await fakeSteam(files).run({ images: [`${ECON}/a`] });
    const { changed } = await fakeSteam(files).run({ images: [`${ECON}/a`, `${ECON}/b`] });
    assert.deepEqual(changed, names("b/b.png"));
});

test("a new version only downloads what is new or changed, also if the others were deleted", async () => {
    await fakeSteam({ "a_png.vtex_c": textureOf(1), "b_png.vtex_c": textureOf(2) }).run();
    fs.rmSync(path.join("images", ECON, "a.png"));

    const steam = fakeSteam(
        {
            "a_png.vtex_c": textureOf(1),
            "b_png.vtex_c": textureOf(3),
            "c_png.vtex_c": textureOf(4),
        },
        "2",
    );
    const { changed } = await steam.run();
    assert.deepEqual(changed, names("b.png", "c.png"));
    assert.deepEqual(read("b.png"), pngOf(3));
    assert.ok(!exists("a.png"));
    assert.deepEqual(steam.downloads, ["pak01_dir.vpk", "pak01_001.vpk", "pak01_002.vpk"]);
});

test("when something fails the version isn't saved, and the next run repeats the images", async () => {
    const old = { "a_png.vtex_c": textureOf(1), "b_png.vtex_c": textureOf(2) };
    await fakeSteam(old).run();

    const steam = fakeSteam({ "a_png.vtex_c": textureOf(3), "b_png.vtex_c": textureOf(4) }, "2");
    steam.state.isBroken = true;
    await assert.rejects(steam.run(), /Connection lost/);
    assert.equal(steam.state.closed, 1);
    assert.equal(fs.readFileSync("images/version.txt", "utf8"), "1");
    assert.deepEqual(read("a.png"), pngOf(3));

    // Valve goes back to the old image, and the one of the run that failed is replaced
    const { changed } = await fakeSteam(old, "3").run();
    assert.deepEqual(changed, names("a.png", "b.png"));
    assert.deepEqual(read("a.png"), pngOf(1));
});

test("an image that can't be read is an error with its name", async () => {
    const texture = createTexture({ format: 99, width: 1, height: 1, content: Buffer.alloc(9) });
    await assert.rejects(
        fakeSteam({ "a_png.vtex_c": texture }).run(),
        /a_png\.vtex_c: Unknown texture format 99/,
    );
});

test("options that can't work are an error", async () => {
    const steam = fakeSteam({ "a_png.vtex_c": textureOf(1) });
    await assert.rejects(steam.run({ images: [] }), /images is empty/);
    await assert.rejects(steam.run({ game: "chess" as "dota" }), /game has to be one of these/);
    assert.equal(steam.state.closed, 0);

    await assert.rejects(steam.run({ images: [`${ECON}/x`] }), /econ\/x has no images/);
    assert.equal(steam.state.closed, 1);
});

test("an image that Valve compiled in another format is saved with its real one", async () => {
    const photo = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);
    const files = {
        "a_jpg.vtex_c": createTexture({ format: 17, width: 1, height: 1, content: photo }),
        "b_jpg.vtex_c": textureOf(1),
    };
    const images = names("a.jpg", "b.jpg");
    const { changed, missing } = await fakeSteam(files).run({ images });
    assert.deepEqual({ changed, missing }, { changed: names("a.jpg", "b.jpg.png"), missing: [] });
    assert.deepEqual(read("a.jpg"), photo);
    assert.deepEqual(read("b.jpg.png"), pngOf(1));

    // They keep the name they were asked with, so they aren't downloaded again
    assert.deepEqual((await fakeSteam(files).run({ images })).updated, false);
    assert.deepEqual((await fakeSteam(files, "2").run({ images })).changed, []);
});

test("Team Fortress 2 has its images in another archive", async () => {
    const source = tempFolder();
    const content = createVtf({
        format: 15,
        width: 4,
        height: 4,
        content: createBlock([255, 0], [RED, RED]),
    });
    writeVpk(
        source,
        { "materials/backpack/key.vtf": { content, archive: 0 } },
        "tf2_textures_dir.vpk",
    );
    const downloads: string[] = [];
    const steam: Steam = {
        manifestId: "1",
        checksumOf: async () => assert.fail("The checksums are in the index"),
        read: async (name, part) => {
            downloads.push(name);
            const data = fs.readFileSync(path.join(source, path.basename(name)));
            return part ? data.subarray(part.offset, part.offset + part.size) : data;
        },
        downloadedBytes: 0,
        close: () => {},
    };
    const { changed } = await downloadImagesWith(async () => steam, {
        game: "team-fortress",
        images: ["materials/backpack"],
    });
    assert.deepEqual(changed, ["materials/backpack/key.png"]);
    assert.ok(fs.existsSync("images/materials/backpack/key.png"));
    assert.deepEqual(downloads, ["tf/tf2_textures_dir.vpk", "tf/tf2_textures_000.vpk"]);
});

test("ignore: leaves out images and folders, and * is any text", async () => {
    const files = Object.fromEntries(
        ["a", "a_small", "b/b", "b/b_small", "b/pet_1", "c/c", "c2/d"].map((name, i) => [
            `${name}_png.vtex_c`,
            textureOf(i),
        ]),
    );
    const { changed } = await fakeSteam(files).run({
        ignore: ["*_small.png", `${ECON}/b/pet_*`, `${ECON}/c/`],
    });
    assert.deepEqual(changed, names("a.png", "b/b.png", "c2/d.png"));

    // The dot isn't any letter
    const all = await fakeSteam(files, "2").run({ ignore: ["*/a_png", "*/axpng"] });
    assert.equal(all.changed.length, 4);

    const one = await fakeSteam(files).run({
        images: names("a.png", "a_small.png"),
        ignore: ["*_small.png"],
        output: "one",
    });
    assert.deepEqual([one.changed, one.missing], [names("a.png"), []]);
});

test("images: * is any text", async () => {
    const files = { "a_large_png.vtex_c": textureOf(1), "a_png.vtex_c": textureOf(2) };
    const { changed } = await fakeSteam(files).run({ images: ["*_large.png"] });
    assert.deepEqual(changed, names("a_large.png"));
});

test("checksumsFile changes the name, and the files can be with other ones", async () => {
    const files = { "a_png.vtex_c": textureOf(1) };
    const options = { output: "static", checksumsFile: "data.json" };
    await fakeSteam(files).run(options);
    // downloadFiles saves the same version file
    fs.writeFileSync("static/version.txt", "2");
    assert.deepEqual(fs.readdirSync("static").sort(), ["data.json", "panorama", "version.txt"]);
    assert.equal((await fakeSteam(files).run(options)).updated, false);
    assert.equal((await fakeSteam(files, "2").run(options)).updated, true);
});
