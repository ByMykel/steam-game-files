import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { type Part, Vpk } from "../../src/formats/vpk.ts";
import { createRandom, openVpk, tempFolder, writeVpk } from "../helpers.ts";

test("reads files from the archives, the index, and split between both", async () => {
    const files = {
        "scripts/a.txt": { content: "in an archive", archive: 0 },
        "scripts/items/b.txt": { content: "half and half", archive: 12, preload: 4 },
        "c.txt": { content: "in the index" },
        "d.cfg": { content: "all of it in the preload", preload: 24 },
        "empty.txt": { content: "", archive: 3 },
    };
    const vpk = openVpk(writeVpk(tempFolder(), files));
    for (const [name, { content }] of Object.entries(files))
        assert.equal((await vpk.read(name)).toString(), content, name);
    assert.deepEqual(vpk.names.sort(), Object.keys(files).sort());
});

test("asks for the right archive, only when it has something of the file", async () => {
    const index = fs.readFileSync(
        writeVpk(tempFolder(), {
            "a.a": { content: "first", archive: 7 },
            "b.a": { content: "second", archive: 7 },
            "c.a": { content: "third", archive: 123 },
            "d.a": { content: "in the index" },
            "e.a": { content: "preload", archive: 1, preload: 7 },
        }),
    );
    const asked: [string, Part][] = [];
    const vpk = new Vpk("pak01_dir.vpk", index);
    for (const [name, content] of [
        ["b.a", "second"],
        ["c.a", "third"],
        ["d.a", ""],
        ["e.a", ""],
    ] as const) {
        await vpk.read(name, async (archive, part) => {
            asked.push([archive, part]);
            return Buffer.from(content);
        });
    }
    assert.deepEqual(asked, [
        ["pak01_007.vpk", { offset: 5, size: 6 }],
        ["pak01_123.vpk", { offset: 0, size: 5 }],
    ]);
});

test("the checksum is the CRC, with 8 digits", () => {
    const files = { "a.txt": { content: "x" }, "empty.txt": { content: "" } };
    const vpk = new Vpk("pak01_dir.vpk", fs.readFileSync(writeVpk(tempFolder(), files)));
    assert.equal(vpk.checksumOf("a.txt"), "8cdc1683");
    assert.equal(vpk.checksumOf("empty.txt"), "00000000");
    assert.throws(() => vpk.checksumOf("b.txt"), /b\.txt isn't in pak01_dir\.vpk/);
});

test("300 random files keep every byte", async () => {
    const random = createRandom(3);
    const files = Object.fromEntries(
        Array.from({ length: 300 }, (_, i) => {
            const content = Buffer.from(
                Array.from({ length: random.int(400) }, () => random.int(256)),
            );
            const folder = random.pick(["", "one/", "one/two/", "three/"]);
            const archive = random.pick([undefined, 0, 1, 2, 50]);
            return [
                `${folder}file${i}.${random.pick(["txt", "png", "vtex_c"])}`,
                { content, archive, preload: random.int(20) },
            ];
        }),
    );
    const vpk = openVpk(writeVpk(tempFolder(), files));
    for (const [name, { content }] of Object.entries(files))
        assert.ok((await vpk.read(name)).equals(content), name);
});

test("a file that isn't there is an error", async () => {
    const vpk = openVpk(writeVpk(tempFolder(), { "a.txt": { content: "x", archive: 0 } }));
    await assert.rejects(vpk.read("b.txt"), /b\.txt isn't in pak01_dir\.vpk/);
});

test("a damaged, cut or missing archive is an error", async () => {
    const folder = tempFolder();
    const vpk = openVpk(writeVpk(folder, { "a.txt": { content: "some text", archive: 0 } }));
    const archive = path.join(folder, "pak01_000.vpk");
    fs.writeFileSync(archive, "some t3xt");
    await assert.rejects(vpk.read("a.txt"), /damaged/);
    fs.writeFileSync(archive, "some");
    await assert.rejects(vpk.read("a.txt"), /damaged/);
    fs.rmSync(archive);
    await assert.rejects(vpk.read("a.txt"), /ENOENT/);
});

test("other files, other versions and cut indexes are errors", () => {
    const file = path.join(tempFolder(), "pak01_dir.vpk");
    for (const content of ["", "not a vpk, but long enough to have a header"]) {
        fs.writeFileSync(file, content);
        assert.throws(() => openVpk(file), /isn't a VPK of version 2/);
    }
    const good = fs.readFileSync(
        writeVpk(tempFolder(), {
            "folder/a.txt": { content: "some text", archive: 0, preload: 2 },
        }),
    );
    const oldVersion = Buffer.from(good);
    oldVersion.writeUInt32LE(1, 4);
    fs.writeFileSync(file, oldVersion);
    assert.throws(() => openVpk(file), /isn't a VPK of version 2/);
    for (let end = 28; end < good.length; end++) {
        fs.writeFileSync(file, good.subarray(0, end));
        assert.throws(() => openVpk(file));
    }
});

test("the names have the order of the archives", () => {
    const files = {
        "c.txt": { content: "3", archive: 1 },
        "a.txt": { content: "1", archive: 0 },
        "d.txt": { content: "4", archive: 1 },
        "b.txt": { content: "2", archive: 0 },
    };
    const vpk = openVpk(writeVpk(tempFolder(), files));
    assert.deepEqual(vpk.names, ["a.txt", "b.txt", "c.txt", "d.txt"]);
});
