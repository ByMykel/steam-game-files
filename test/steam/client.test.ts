import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { beforeEach, test } from "node:test";
import type SteamUser from "steam-user";
import { connect } from "../../src/steam/client.ts";

beforeEach(() => {
    process.env.STEAM_USERNAME = "bot";
    process.env.STEAM_PASSWORD = "secret";
});

/** Acts like steam-user, without a network. Depots have the content of their files. */
class FakeUser extends EventEmitter implements SteamUser {
    calls: string[] = [];
    failures: Error[] = [];
    loginError: Error | null = null;
    depots: Record<number, Record<string, string>>;

    constructor(depots: Record<number, Record<string, string>>) {
        super();
        this.depots = depots;
    }
    logOn({ accountName, password }: { accountName: string; password: string }) {
        this.calls.push(`logOn ${accountName} ${password}`);
        setImmediate(() =>
            this.loginError ? this.emit("error", this.loginError) : this.emit("loggedOn"),
        );
    }
    logOff() {
        this.calls.push("logOff");
    }
    async getProductInfo([app]: number[]) {
        const depots = Object.fromEntries(
            Object.keys(this.depots).map(depot => [
                depot,
                { manifests: { public: { gid: `${depot}00` } } },
            ]),
        );
        return { apps: app === 1 ? { 1: { appinfo: { depots: { ...depots, 99: {} } } } } : {} };
    }
    async getManifest(_app: number, depot: number, manifestId: string) {
        this.calls.push(`manifest ${depot} ${manifestId}`);
        const files = Object.entries(this.depots[depot] ?? {}).map(([filename, content]) => ({
            filename,
            size: String(content.length),
            sha_content: `sha of ${content}`,
            chunks: split(content),
        }));
        return { manifest: { files } };
    }
    async downloadChunk(_app: number, depot: number, sha: string) {
        this.calls.push(`download ${sha}`);
        const failure = this.failures.shift();
        if (failure) throw failure;
        const chunk = Object.values(this.depots[depot] ?? {})
            .flatMap(split)
            .find(chunk => chunk.sha === sha);
        assert.ok(chunk, `The depot ${depot} doesn't have the chunk ${sha}`);
        // The first ones take longer, so they don't arrive in order
        await delay(chunk.offset === "0" ? 5 : 0);
        return { chunk: Buffer.from(chunk.text) };
    }
}

/** Chunks of 4 letters, in the wrong order like in some real files. */
const split = (content: string) =>
    (content.match(/.{1,4}/g) ?? [])
        .map((text, i) => ({
            sha: `sha of ${text}`,
            text,
            offset: String(i * 4),
            cb_original: text.length,
            cb_compressed: 100,
        }))
        .reverse();

const DEPOTS = {
    10: { "game\\a.txt": "one" },
    20: { "game\\a.txt": "other", "game\\sub\\b.txt": "two" },
};
const downloads = (user: FakeUser) => user.calls.filter(call => call.startsWith("download")).length;

test("logs in with the environment variables and closes", async () => {
    const user = new FakeUser(DEPOTS);
    const steam = await connect({ app: 1, depots: [10] }, { user });
    steam.close();
    assert.deepEqual(user.calls, ["logOn bot secret", "logOff"]);
});

test("without a username or a password it doesn't try to log in", async () => {
    for (const variable of ["STEAM_USERNAME", "STEAM_PASSWORD"]) {
        const saved = process.env[variable];
        delete process.env[variable];
        const user = new FakeUser(DEPOTS);
        await assert.rejects(
            connect({ app: 1, depots: [10] }, { user }),
            /Set STEAM_USERNAME and STEAM_PASSWORD/,
        );
        assert.deepEqual(user.calls, []);
        process.env[variable] = saved;
    }
});

test("a wrong password is an error", async () => {
    const user = new FakeUser(DEPOTS);
    user.loginError = new Error("InvalidPassword");
    await assert.rejects(connect({ app: 1, depots: [10] }, { user }), /InvalidPassword/);
});

test("losing the connection later isn't ignored", async () => {
    const user = new FakeUser(DEPOTS);
    await connect({ app: 1, depots: [10] }, { user });
    assert.throws(() => user.emit("error", new Error("LoggedInElsewhere")), /LoggedInElsewhere/);
});

test("the version is the one of the first depot", async () => {
    const steam = await connect({ app: 1, depots: [20, 10] }, { user: new FakeUser(DEPOTS) });
    assert.equal(steam.manifestId, "2000");
});

test("a wrong app or depot is an error, and it logs off", async () => {
    for (const [app, depot, message] of [
        [2, 10, /no data of the app 2/],
        [1, 30, /depot 30 has no/],
        [1, 99, /depot 99 has no/],
    ] as const) {
        const user = new FakeUser(DEPOTS);
        await assert.rejects(connect({ app, depots: [depot] }, { user }), message);
        assert.equal(user.calls.at(-1), "logOff");
    }
});

test("looks for the files in the depots in order, and asks for each manifest once", async () => {
    const user = new FakeUser(DEPOTS);
    const steam = await connect({ app: 1, depots: [10, 20] }, { user });
    assert.equal((await steam.read("game/a.txt")).toString(), "one");
    assert.deepEqual(
        user.calls.filter(call => call.startsWith("manifest")),
        ["manifest 10 1000"],
    );

    assert.equal((await steam.read("game/sub/b.txt")).toString(), "two");
    await steam.read("game/sub/b.txt");
    assert.deepEqual(
        user.calls.filter(call => call.startsWith("manifest")),
        ["manifest 10 1000", "manifest 20 2000"],
    );
    await assert.rejects(steam.read("a.txt"), /a\.txt isn't in the depots 10, 20/);
});

test("the checksum comes from the manifest, without downloading the file", async () => {
    const user = new FakeUser(DEPOTS);
    const steam = await connect({ app: 1, depots: [10, 20] }, { user });
    assert.equal(await steam.checksumOf("game/sub/b.txt"), "sha of two");
    assert.equal(downloads(user), 0);
    await assert.rejects(steam.checksumOf("b.txt"), /b\.txt isn't in the depots 10, 20/);
});

const TEXT = "abcdefghijklmnopqrstuvwxyz";
const readAlphabet = async () => {
    const user = new FakeUser({ 10: { "a.txt": TEXT, "empty.txt": "" } });
    return { user, steam: await connect({ app: 1, depots: [10] }, { user, retryDelay: 1 }) };
};

test("joins the chunks of a file, whatever their order", async () => {
    const { user, steam } = await readAlphabet();
    assert.equal((await steam.read("a.txt")).toString(), TEXT);
    assert.equal(downloads(user), 7);
    assert.equal(steam.downloadedBytes, 700);
    assert.equal((await steam.read("empty.txt")).length, 0);
    assert.equal(downloads(user), 7);
});

test("every possible part of a file only downloads the chunks it needs", async () => {
    for (let offset = 0; offset < TEXT.length; offset++) {
        for (let size = 1; offset + size <= TEXT.length; size++) {
            const { user, steam } = await readAlphabet();
            const part = await steam.read("a.txt", { offset, size });
            assert.equal(part.toString(), TEXT.slice(offset, offset + size));
            const chunks = Math.floor((offset + size - 1) / 4) - Math.floor(offset / 4) + 1;
            assert.equal(downloads(user), chunks, `${offset} ${size}`);
        }
    }
});

test("files that are together don't download the same chunk again", async () => {
    const { user, steam } = await readAlphabet();
    for (const offset of [0, 1, 2]) await steam.read("a.txt", { offset, size: 2 });
    assert.equal(downloads(user), 1);
    assert.equal(steam.downloadedBytes, 100);
});

test("only the last chunks are kept", async () => {
    const text = Array.from({ length: 10 }, (_, i) => `${i}...`).join("");
    const user = new FakeUser({ 10: { "a.txt": text } });
    const steam = await connect({ app: 1, depots: [10] }, { user });
    await steam.read("a.txt");
    assert.equal(downloads(user), 10);

    await steam.read("a.txt", { offset: 36, size: 4 });
    assert.equal(downloads(user), 11);
});

test("a part that is out of the file is an error", async () => {
    const { steam } = await readAlphabet();
    await assert.rejects(steam.read("a.txt", { offset: 20, size: 7 }), /a\.txt is incomplete/);
});

test("a chunk that fails is repeated", async () => {
    const { user, steam } = await readAlphabet();
    user.failures = Array.from({ length: 4 }, () => new Error("timeout"));
    assert.equal((await steam.read("a.txt", { offset: 0, size: 2 })).toString(), "ab");
    assert.equal(downloads(user), 5);
    assert.equal(steam.downloadedBytes, 100);
});

test("the fifth failure is an error, and no more chunks are downloaded", async () => {
    const { user, steam } = await readAlphabet();
    const last = new AggregateError([new Error("no server"), new Error("no route")]);
    user.failures = Array.from({ length: 20 }, () => last);
    await assert.rejects(steam.read("a.txt"), /^Error: a\.txt: no server, no route$/);
    await delay(400);
    const chunks = new Set(user.calls.filter(call => call.startsWith("download")));
    assert.equal(chunks.size, 4);
});

test("when a chunk fails for good, the ones that were waiting aren't downloaded", async () => {
    const user = new FakeUser({ 10: { "a.txt": `${"abcd".repeat(50)}last` } });
    const steam = await connect({ app: 1, depots: [10] }, { user, retryDelay: 0 });
    let slow = 0;
    user.downloadChunk = async (_app, _depot, sha) => {
        if (sha === "sha of last") throw new Error("timeout");
        slow++;
        await delay(200);
        return { chunk: Buffer.from("abcd") };
    };
    await assert.rejects(steam.read("a.txt"), /a\.txt: timeout/);
    await delay(500);
    assert.equal(slow, 3);
});
