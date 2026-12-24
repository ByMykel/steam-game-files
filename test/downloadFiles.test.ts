import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { beforeEach, test } from "node:test";
import packageJson from "../package.json" with { type: "json" };
import { downloadFilesWith } from "../src/downloadFiles.ts";
import type { Game, GameConfig } from "../src/games.ts";
import type { DownloadOptions } from "../src/options.ts";
import type { Steam } from "../src/steam/client.ts";
import { tempFolder, writeVpk } from "./helpers.ts";

beforeEach(() => process.chdir(tempFolder()));

/** Instead of Steam, serves the files of a folder. */
const fakeSteam = (source: string, manifestId = "1") => {
    const downloads: string[] = [];
    const state = { closed: 0, app: 0 };
    const open = async ({ app }: GameConfig): Promise<Steam> => {
        state.app = app;
        return {
            manifestId,
            checksumOf: async name => {
                const content = fs.readFileSync(path.join(source, path.basename(name)));
                return createHash("sha1").update(content).digest("hex");
            },
            read: async (name, part) => {
                downloads.push(name);
                const data = fs.readFileSync(path.join(source, path.basename(name)));
                return part ? data.subarray(part.offset, part.offset + part.size) : data;
            },
            downloadedBytes: 0,
            close: () => state.closed++,
        };
    };
    /** The session is closed, whatever happens. */
    const assertClosed = () => assert.equal(state.closed, 1);
    return {
        run: (options: DownloadOptions) => downloadFilesWith(open, options),
        downloads,
        state,
        assertClosed,
    };
};

const write = (files: Record<string, string | Buffer>) => {
    const folder = tempFolder();
    for (const [name, content] of Object.entries(files))
        fs.writeFileSync(path.join(folder, name), content);
    return folder;
};
const read = (name: string, output = "files") => fs.readFileSync(path.join(output, name), "utf8");

test("packed files: reads the index and only the archives it needs", async () => {
    const source = tempFolder();
    writeVpk(source, {
        "text/a.txt": { content: '"a" "1"', archive: 0 },
        "text/b.txt": { content: '"b" "2"', archive: 1, preload: 3 },
        "c.txt": { content: '"c" "3"', archive: 2 },
    });
    const steam = fakeSteam(source);
    const result = await steam.run({ game: "dota", files: ["text/a.txt", "text/b.txt"] });
    assert.deepEqual(result, { version: "1", updated: true });
    assert.deepEqual(fs.readdirSync("files").sort(), [
        "a.json",
        "b.json",
        "files-checksums.json",
        "version.txt",
    ]);
    assert.equal(read("b.json"), '{"b":"2"}');
    assert.equal(read("version.txt"), "1");
    assert.deepEqual(steam.downloads, [
        "game/dota/pak01_dir.vpk",
        "game/dota/pak01_000.vpk",
        "game/dota/pak01_001.vpk",
    ]);
    assert.equal(steam.state.app, 570);
    steam.assertClosed();
});

test("loose files: downloads each one, in UTF-8, UTF-16 or with a BOM", async () => {
    const text = '"a" "ñ 日本"';
    const source = write({
        "a.txt": text,
        "b.txt": `\ufeff${text}`,
        "c.txt": Buffer.from(`\ufeff${text}`, "utf16le"),
    });
    const steam = fakeSteam(source);
    await steam.run({
        game: "team-fortress",
        files: ["resource/a.txt", "resource/b.txt", "c.txt"],
    });
    for (const name of ["a", "b", "c"]) assert.equal(read(`${name}.json`), '{"a":"ñ 日本"}', name);
    assert.deepEqual(steam.downloads, ["tf/resource/a.txt", "tf/resource/b.txt", "tf/c.txt"]);
    assert.equal(steam.state.app, 440);
});

test("each game has its own JSON format", async () => {
    const text = '"a" { "additional_drop" { "x" "1.50" } "additional_drop" { "x" "2" } }';
    const jsons: Record<Game, string> = {
        "counter-strike": '{"a":{"additional_drop":{"x":2}}}',
        "team-fortress": '{"a":{"additional_drop":{"x":2}}}',
        dota: '{"a":{"additional_drop":[{"x":"1.50"},{"x":"2"}]}}',
    };
    for (const [game, json] of Object.entries(jsons) as [Game, string][]) {
        const source = write({ "a.txt": text });
        writeVpk(source, { "a.txt": { content: text } });
        await fakeSteam(source).run({ game, files: ["a.txt"], output: game });
        assert.equal(read("a.json", game), json, game);
    }
});

test("save: the original keeps every byte, and both formats can be saved together", async () => {
    const original = Buffer.from('\ufeff"a"\t"ñ" // comment', "utf16le");
    const files = ["a.txt"];
    await fakeSteam(write({ "a.txt": original })).run({
        game: "team-fortress",
        files,
        save: ["original"],
        output: "one",
    });
    assert.deepEqual(fs.readdirSync("one").sort(), [
        "a.txt",
        "files-checksums.json",
        "version.txt",
    ]);
    assert.ok(fs.readFileSync("one/a.txt").equals(original));

    await fakeSteam(write({ "a.txt": original })).run({
        game: "team-fortress",
        files,
        save: ["original", "json"],
        output: "two",
    });
    assert.deepEqual(fs.readdirSync("two").sort(), [
        "a.json",
        "a.txt",
        "files-checksums.json",
        "version.txt",
    ]);
    assert.ok(fs.readFileSync("two/a.txt").equals(original));
    assert.equal(read("a.json", "two"), '{"a":"ñ"}');
});

test("save: a file that isn't text can be saved as it is", async () => {
    const image = Buffer.from([0x89, 0x50, 0, 0xff, 0x7b, 0x22, 0]);
    const source = tempFolder();
    writeVpk(source, { "images/a.png": { content: image, archive: 4 } });
    await fakeSteam(source).run({
        game: "counter-strike",
        files: ["images/a.png"],
        save: ["original"],
    });
    assert.ok(fs.readFileSync("files/a.png").equals(image));
});

test("output and indent", async () => {
    const source = write({ "a.txt": '"a" "b"' });
    await fakeSteam(source).run({
        game: "team-fortress",
        files: ["a.txt"],
        output: "some/folder",
        indent: 2,
    });
    assert.equal(read("a.json", "some/folder"), '{\n  "a": "b"\n}');
});

test("versionFile changes the name of the file with the version", async () => {
    const source = write({ "a.txt": '"a" "b"' });
    const options: DownloadOptions = {
        game: "team-fortress",
        files: ["a.txt"],
        versionFile: "manifestId.txt",
    };
    assert.equal((await fakeSteam(source).run(options)).updated, true);
    assert.deepEqual(fs.readdirSync("files").sort(), [
        "a.json",
        "files-checksums.json",
        "manifestId.txt",
    ]);
    assert.equal(read("manifestId.txt"), "1");
    assert.equal((await fakeSteam(source).run(options)).updated, false);
});

test("nothing is downloaded if the version is the same", async () => {
    const source = write({ "a.txt": '"a" "1"' });
    await fakeSteam(source, "7").run({ game: "team-fortress", files: ["a.txt"] });
    const steam = fakeSteam(tempFolder(), "7");
    assert.deepEqual(await steam.run({ game: "team-fortress", files: ["a.txt"] }), {
        version: "7",
        updated: false,
    });
    assert.deepEqual(steam.downloads, []);
    steam.assertClosed();
});

test("a file or a format added later is downloaded, also if the version is the same", async () => {
    const source = write({ "a.txt": '"a" "1"', "b.txt": '"b" "2"' });
    const options: DownloadOptions = { game: "team-fortress", files: ["a.txt"] };
    const updated = async (changes: Partial<DownloadOptions>) =>
        (await fakeSteam(source).run({ ...options, ...changes })).updated;
    assert.equal(await updated({}), true);
    assert.equal(await updated({}), false);
    assert.equal(await updated({ files: ["a.txt", "b.txt"] }), true);
    assert.equal(await updated({ save: ["json", "original"] }), true);
    assert.equal(await updated({ save: ["json", "original"] }), false);
});

test("a new version replaces the files and leaves the others alone", async () => {
    const options: DownloadOptions = { game: "team-fortress", files: ["a.txt"] };
    await fakeSteam(write({ "a.txt": '"a" "a long value"' }), "1").run(options);
    fs.writeFileSync("files/mine.json", "{}");
    await fakeSteam(write({ "a.txt": '"a" "b"' }), "2").run(options);
    assert.equal(read("a.json"), '{"a":"b"}');
    assert.equal(read("version.txt"), "2");
    assert.equal(read("mine.json"), "{}");
});

test("when something fails the version isn't saved, and the next run repeats it", async () => {
    const options: DownloadOptions = { game: "team-fortress", files: ["a.txt", "b.txt"] };
    const failures: [Record<string, string>, RegExp][] = [
        [{ "a.txt": '"a" "1"', "b.txt": '"b" {' }, /isn't closed/],
        [{ "a.txt": '"a" "1"' }, /ENOENT/],
    ];
    for (const [files, message] of failures) {
        const steam = fakeSteam(write(files));
        await assert.rejects(steam.run(options), message);
        assert.ok(!fs.existsSync("files/version.txt"));
        steam.assertClosed();
    }
    await fakeSteam(write({ "a.txt": '"a" "1"', "b.txt": '"b" "2"' })).run(options);
    assert.equal(read("version.txt"), "1");
});

test("packed files: a new version only downloads the archives of the files that changed", async () => {
    const options: DownloadOptions = { game: "dota", files: ["a.txt", "b.txt"] };
    const pack = (b: string) => {
        const folder = tempFolder();
        writeVpk(folder, {
            "a.txt": { content: '"a" "1"', archive: 0 },
            "b.txt": { content: b, archive: 1 },
        });
        return folder;
    };
    await fakeSteam(pack('"b" "1"'), "1").run(options);

    const oneChanged = fakeSteam(pack('"b" "2"'), "2");
    assert.deepEqual(await oneChanged.run(options), { version: "2", updated: true });
    assert.deepEqual(oneChanged.downloads, ["game/dota/pak01_dir.vpk", "game/dota/pak01_001.vpk"]);
    assert.equal(read("a.json"), '{"a":"1"}');
    assert.equal(read("b.json"), '{"b":"2"}');

    const noneChanged = fakeSteam(pack('"b" "2"'), "3");
    assert.deepEqual(await noneChanged.run(options), { version: "3", updated: true });
    assert.deepEqual(noneChanged.downloads, ["game/dota/pak01_dir.vpk"]);
    assert.equal(read("version.txt"), "3");
});

test("loose files: a new version only downloads the files that changed", async () => {
    const options: DownloadOptions = { game: "team-fortress", files: ["a.txt", "b.txt"] };
    await fakeSteam(write({ "a.txt": '"a" "1"', "b.txt": '"b" "1"' }), "1").run(options);
    const steam = fakeSteam(write({ "a.txt": '"a" "1"', "b.txt": '"b" "2"' }), "2");
    await steam.run(options);
    assert.deepEqual(steam.downloads, ["tf/b.txt"]);
    assert.equal(read("b.json"), '{"b":2}');
});

test("a file that didn't change is downloaded if its JSON would be different or is missing", async () => {
    const source = write({ "a.txt": '"a" "1"' });
    const options: DownloadOptions = { game: "team-fortress", files: ["a.txt"] };
    let version = 0;
    const downloads = async (changes: Partial<DownloadOptions> = {}) => {
        const steam = fakeSteam(source, String(++version));
        await steam.run({ ...options, ...changes });
        return steam.downloads.length;
    };
    assert.equal(await downloads(), 1);
    assert.equal(await downloads(), 0);
    assert.equal(await downloads({ indent: 2 }), 1);
    assert.equal(read("a.json"), '{\n  "a": 1\n}');
    assert.equal(await downloads({ indent: 2 }), 0);
    assert.equal(await downloads({ indent: 2, save: ["json", "original"] }), 1);

    fs.rmSync("files/a.json");
    assert.equal(await downloads({ indent: 2 }), 1);

    const checksums = JSON.parse(read("files-checksums.json"));
    assert.equal(checksums.madeWith.library, packageJson.version);
    checksums.madeWith.library = "another";
    fs.writeFileSync("files/files-checksums.json", JSON.stringify(checksums));
    assert.equal(await downloads({ indent: 2 }), 1);
});

test("a run that fails halfway doesn't leave old checksums", async () => {
    const options: DownloadOptions = { game: "team-fortress", files: ["a.txt", "b.txt"] };
    const first = write({ "a.txt": '"a" "1"', "b.txt": '"b" "1"' });
    await fakeSteam(first, "1").run(options);
    const broken = write({ "a.txt": '"a" "2"', "b.txt": '"b" {' });
    await assert.rejects(fakeSteam(broken, "2").run(options), /isn't closed/);
    await fakeSteam(first, "3").run(options);
    assert.equal(read("a.json"), '{"a":1}');
});

test("options that can't work fail before the login", async () => {
    const good = { game: "dota", files: ["a.txt"] };
    const wrong: [options: object, message: RegExp][] = [
        [{ game: "portal" }, /game has to be one of these: counter-strike, team-fortress, dota/],
        [{ game: "toString" }, /game has to be one of these/],
        [{ files: [] }, /files is empty/],
        [{ save: [] }, /save has to be a list/],
        [{ save: ["xml"] }, /some of these: json, original/],
        [
            { files: ["version.txt"], save: ["original"] },
            /Two files would be saved as version\.txt/,
        ],
        [{ files: ["files-checksums.txt"] }, /Two files would be saved as files-checksums\.json/],
        [{ files: ["one/a.txt", "two/a.txt"] }, /Two files would be saved as a\.json/],
        [{ files: ["a.txt", "a.cfg"] }, /Two files would be saved as a\.json/],
    ];
    for (const [options, message] of wrong) {
        const open = () => assert.fail("It logged in");
        await assert.rejects(
            downloadFilesWith(open, { ...good, ...options } as DownloadOptions),
            message,
        );
    }
});

test("checksumsFile changes the name, and another version file doesn't stop an update", async () => {
    const options: DownloadOptions = {
        game: "team-fortress",
        files: ["a.txt"],
        checksumsFile: "data.json",
    };
    await fakeSteam(write({ "a.txt": '"a" "1"' })).run(options);
    assert.deepEqual(fs.readdirSync("files").sort(), ["a.json", "data.json", "version.txt"]);

    // downloadImages saves the same version file
    fs.writeFileSync("files/version.txt", "2");
    await fakeSteam(write({ "a.txt": '"a" "2"' }), "2").run(options);
    assert.equal(read("a.json"), '{"a":2}');
});
