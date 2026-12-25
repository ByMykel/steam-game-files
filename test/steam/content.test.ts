import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, test } from "node:test";
import { Connection } from "../../src/steam/connection.ts";
import { Content, downloadFrom, type ContentServer } from "../../src/steam/content.ts";
import { FakeSteam } from "./fakeSteam.ts";
import { encrypt, packManifest, packZip, packZstd } from "./packed.ts";

const KEY = randomBytes(32);
const CHUNK = Buffer.from("the content of the chunk");
const sha1 = (data: Buffer) => createHash("sha1").update(data).digest();
const SHA = sha1(CHUNK).toString("hex");
const SERVER = { type: "CDN", host: "one" };

const open: Connection[] = [];
afterEach(() => open.splice(0).forEach(connection => connection.close()));

async function createContent(
    files: Record<string, Buffer>,
    { steam = new FakeSteam({ key: KEY }), servers = [SERVER] as ContentServer[] } = {},
) {
    const connection = await Connection.open(steam, 200);
    connection.steamId = 1n;
    connection.cellId = 4;
    open.push(connection);
    const calls: string[] = [];
    const content = new Content(async () => connection, 730, {
        getServers: async cellId => {
            calls.push(`servers of ${cellId}`);
            return servers;
        },
        download: async ({ host }, path) => {
            calls.push(`${host}${path}`);
            const file = files[path];
            if (!file) throw new Error("HTTP error 404");
            return file;
        },
    });
    return { content, calls, steam };
}

test("gets the list of files, with the names encrypted or not", async () => {
    const chunk = { sha: sha1(CHUNK), offset: 5_000_000_000n, size: 24, compressedSize: 20 };
    const files = [
        { name: "game\\csgo\\a.txt", size: 5_000_000_024n, sha: sha1(CHUNK), chunks: [chunk] },
        { name: "empty.txt", chunks: [] },
    ];
    for (const key of [undefined, KEY]) {
        const data = packZip(packManifest({ files }, key));
        const { content, calls } = await createContent({ "/depot/10/manifest/123/5/42": data });
        assert.deepEqual(await content.getFiles(10, "123"), [
            {
                name: "game/csgo/a.txt",
                size: 5_000_000_024,
                sha: SHA,
                chunks: [{ sha: SHA, offset: 5_000_000_000, size: 24, compressedSize: 20 }],
            },
            { name: "empty.txt", size: 0, sha: "", chunks: [] },
        ]);
        assert.deepEqual(calls, ["servers of 4", "one/depot/10/manifest/123/5/42"]);
    }
});

test("gets a chunk, and asks for the key and the servers only once", async () => {
    const path = `/depot/10/chunk/${SHA}`;
    const { content, calls, steam } = await createContent({
        [path]: encrypt(packZstd(CHUNK), KEY),
    });
    const chunks = await Promise.all([content.getChunk(10, SHA), content.getChunk(10, SHA)]);
    assert.deepEqual(chunks, [CHUNK, CHUNK]);
    assert.deepEqual(calls, ["servers of 4", `one${path}`, `one${path}`]);
    assert.equal(steam.calls.length, 1);
});

test("a chunk with another content is an error", async () => {
    const other = encrypt(packZstd(Buffer.from("other")), KEY);
    const { content } = await createContent({ [`/depot/10/chunk/${SHA}`]: other });
    await assert.rejects(content.getChunk(10, SHA), /is damaged/);
});

test("an account without access is an error, and the key can be asked again", async () => {
    const steam = new FakeSteam({ key: undefined, manifestCode: 0n });
    const files = { [`/depot/10/chunk/${SHA}`]: encrypt(packZstd(CHUNK), KEY) };
    const { content } = await createContent(files, { steam });
    await assert.rejects(content.getFiles(10, "123"), /doesn't give access to its files/);
    await assert.rejects(content.getChunk(10, SHA), {
        message: "Key of the depot 10: AccessDenied",
    });
    steam.key = KEY;
    assert.deepEqual(await content.getChunk(10, SHA), CHUNK);
});

test("only uses the servers that have the game", async () => {
    const servers = [
        { type: "OpenCache", host: "bad" },
        { type: "CDN", host: "bad", allowed_app_ids: [1] },
        { type: "SteamCache", host: "good", allowed_app_ids: [730] },
    ];
    const { content, calls } = await createContent({}, { servers });
    await assert.rejects(content.getChunk(10, SHA), /HTTP error 404/);
    assert.equal(calls.at(-1), `good/depot/10/chunk/${SHA}`);

    const empty = await createContent({}, { servers: [] });
    await assert.rejects(empty.content.getChunk(10, SHA), /no servers to download from/);
});

test("a damaged list of files is an error", async () => {
    const data = packManifest({ files: [] });
    for (const [damaged, error] of [
        [Buffer.from("12345678"), /unknown section/],
        [data.subarray(0, 17), /incomplete/],
        [Buffer.alloc(0), /no files/],
    ] as const) {
        const files = { "/depot/10/manifest/1/5/42": packZip(damaged) };
        const { content } = await createContent(files);
        await assert.rejects(content.getFiles(10, "1"), error);
    }
});

test("downloads over HTTP with the name that the server wants", async t => {
    const server = http.createServer((request, response) => {
        if (request.url === "/missing") return void response.writeHead(404).end();
        if (request.url === "/slow") return;
        response.writeHead(200, { "Content-Length": 100 });
        if (request.url === "/cut") return void response.write("a", () => response.destroy());
        response.end(`${request.headers.host} ${request.url}`.padEnd(100));
    });
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    t.after(() => (server.closeAllConnections(), server.close()));
    const host = `127.0.0.1:${(server.address() as AddressInfo).port}`;

    const data = await downloadFrom({ type: "CDN", host, vhost: "steam" }, "/file");
    assert.equal(data.toString().trim(), "steam /file");
    await assert.rejects(downloadFrom({ type: "CDN", host }, "/missing"), /HTTP error 404/);
    await assert.rejects(downloadFrom({ type: "CDN", host }, "/cut"));
    await assert.rejects(downloadFrom({ type: "CDN", host }, "/slow", 50), /didn't answer/);
});
