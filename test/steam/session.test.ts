import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { test } from "node:test";
import { connect } from "../../src/steam/client.ts";
import type { Account } from "../../src/steam/login.ts";
import { openSession } from "../../src/steam/session.ts";
import { FakeSteam } from "./fakeSteam.ts";
import { encrypt, packManifest, packZip, packZstd } from "./packed.ts";

const KEY = randomBytes(32);
const TEXT = Buffer.from("the content of the file");
const SHA = createHash("sha1").update(TEXT).digest();
const CHUNK = { sha: SHA, offset: 0n, size: TEXT.length, compressedSize: 50 };
const FILE = { name: "game\\a.txt", size: BigInt(TEXT.length), sha: SHA, chunks: [CHUNK] };
const FILES: Record<string, Buffer> = {
    "/depot/10/manifest/123/5/42": packZip(packManifest({ files: [FILE] })),
    [`/depot/10/chunk/${SHA.toString("hex")}`]: encrypt(packZstd(TEXT), KEY),
};
const APPS = {
    1: '"appinfo" { "depots" { "10" { "manifests" { "public" { "gid" "123" } } } } }',
};

/** The whole client. Only the network is fake. */
async function connectToFake() {
    process.env.STEAM_USERNAME = "bot";
    process.env.STEAM_PASSWORD = "sécret";
    const servers: FakeSteam[] = [];
    const openSocket = () => {
        const server = new FakeSteam({ apps: APPS, key: KEY });
        servers.push(server);
        return server;
    };
    const content = {
        getServers: async () => [{ type: "CDN", host: "one" }],
        download: async (_server: unknown, path: string) => {
            const file = FILES[path];
            if (!file) throw new Error("HTTP error 404");
            return file;
        },
    };
    const options = { getServers: async () => ["one"], openSocket, content, retryDelay: 0 };
    const open = (account: Account, app: number) => openSession(account, app, options);
    const steam = await connect({ app: 1, depots: [10] }, { open, retryDelay: 0 });
    return { steam, servers };
}

test("reads a file, from the login to the content", async () => {
    const { steam, servers } = await connectToFake();
    assert.equal(steam.manifestId, "123");
    assert.equal(await steam.checksumOf("game/a.txt"), SHA.toString("hex"));
    assert.deepEqual(await steam.read("game/a.txt"), TEXT);
    assert.equal(steam.downloadedBytes, 50);
    steam.close();
    assert.equal(servers.length, 1);
    assert.ok(servers[0]?.closed);
});

test("logs in again when Steam closes the connection, and only once", async () => {
    const { steam, servers } = await connectToFake();
    servers[0]?.logOff(34);
    const reads = [steam.read("game/a.txt"), steam.read("game/a.txt")];
    assert.deepEqual(await Promise.all(reads), [TEXT, TEXT]);
    assert.equal(servers.length, 2);

    servers[1]?.dispatchEvent(new Event("close"));
    steam.close();
});
