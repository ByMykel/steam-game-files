/**
 * Reads the real files of the installed games, in all their languages, and compares them with
 * @node-steam/vdf. That one can't read the files of Dota 2. It's skipped if
 * STEAM_LIBRARY isn't set to the steamapps/common folder.
 *
 * It also reads some of the item images of each game.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import vdf from "@node-steam/vdf";
import { getImageName, toImage } from "../src/formats/image.ts";
import { parseKeyValues } from "../src/formats/keyValues.ts";
import { isJpeg } from "../src/formats/jpeg.ts";
import { isPng } from "../src/formats/png.ts";
import { openVpk } from "./helpers.ts";

const library = process.env.STEAM_LIBRARY ?? "";

const decode = (data: Buffer) => {
    const text =
        data[0] === 0xff && data[1] === 0xfe ? data.toString("utf16le") : data.toString("utf8");
    return text.replace(/^\ufeff/, "");
};

const GAMES = [
    {
        name: "Counter-Strike Global Offensive",
        vpk: "game/csgo/pak01_dir.vpk",
        texts: /^resource\/csgo_[a-z_]+\.txt$/,
    },
    {
        name: "dota 2 beta",
        vpk: "game/dota/pak01_dir.vpk",
        readableByVdf: false,
        texts: /^resource\/localization\/(items|dota)_[a-z]+\.txt$/,
    },
    { name: "Team Fortress 2", folder: "tf", texts: /^resource\/tf_[a-z_]+\.txt$/ },
];

for (const { name, vpk, folder, texts, readableByVdf = true } of GAMES) {
    const root = path.join(library, name);
    test(`${name}: reads every file`, { skip: !library || !fs.existsSync(root) }, async t => {
        const archive = vpk ? openVpk(path.join(root, vpk)) : null;
        const names =
            archive?.names ??
            fs
                .readdirSync(path.join(root, folder ?? "", "resource"))
                .map(file => `resource/${file}`);
        const files = ["scripts/items/items_game.txt", ...names.filter(file => texts.test(file))];
        for (const file of files) {
            const text = decode(
                (await archive?.read(file)) ?? fs.readFileSync(path.join(root, folder ?? "", file)),
            );
            assert.ok(Object.keys(parseKeyValues(text)).length > 0, `${file} is empty`);
            if (!readableByVdf) continue;
            const legacy = JSON.stringify(parseKeyValues(text, { legacy: true }));
            assert.ok(
                legacy === JSON.stringify(vdf.parse(text.replace(/\0$/, ""))),
                `${file} is different`,
            );
        }
        t.diagnostic(`${files.length} files`);
    });
}

const IMAGES = [
    {
        index: "Counter-Strike Global Offensive/game/csgo/pak01_dir.vpk",
        folders: /^panorama\/images\/econ\//,
    },
    { index: "dota 2 beta/game/dota/pak01_dir.vpk", folders: /^panorama\/images\/econ\// },
    { index: "Team Fortress 2/tf/tf2_textures_dir.vpk", folders: /^materials\/backpack\// },
];

for (const { index, folders } of IMAGES) {
    const file = path.join(library, index);
    test(`${index}: reads images`, { skip: !library || !fs.existsSync(file) }, async t => {
        const archive = openVpk(file);
        const images = archive.names.filter(name => folders.test(name) && getImageName(name));
        // There are thousands, so it only reads around 300
        const step = Math.ceil(images.length / 300);
        const some = images.filter((_, i) => i % step === 0);
        for (const name of some) {
            const image = toImage(name, await archive.read(name));
            const isSvg = image.toString("utf8", 0, 4) === "<svg";
            assert.ok(isPng(image) || isJpeg(image) || isSvg, name);
        }
        t.diagnostic(`${some.length} of ${images.length} images`);
    });
}
