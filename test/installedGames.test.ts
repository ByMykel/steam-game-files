/**
 * Reads the real files of the installed games, in all their languages, and compares them with
 * @node-steam/vdf. That one can't read the files of Dota 2. It's skipped if
 * STEAM_LIBRARY isn't set to the steamapps/common folder.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import vdf from "@node-steam/vdf";
import { parseKeyValues } from "../src/formats/keyValues.ts";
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
