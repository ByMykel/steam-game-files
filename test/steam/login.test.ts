import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { getAppInfo } from "../../src/steam/apps.ts";
import { Connection } from "../../src/steam/connection.ts";
import { logIn, logOff } from "../../src/steam/login.ts";
import { Empty, LoggedOff, LogOnResponse, MESSAGE } from "../../src/steam/messages.ts";
import { FakeSteam, pack, STEAM_ID } from "./fakeSteam.ts";

const ACCOUNT = { username: "bot", password: "sécret" };
const open: Connection[] = [];
afterEach(() => open.splice(0).forEach(connection => connection.close()));

async function logInTo(...servers: FakeSteam[]) {
    const used: string[] = [];
    const connection = await logIn(ACCOUNT, {
        getServers: async () => ["one", "two", "three"],
        openSocket: server => {
            used.push(server);
            const steam = servers[used.length - 1];
            assert.ok(steam, "It opened another connection");
            return steam;
        },
        retryDelay: 0,
    });
    open.push(connection);
    return { connection, used };
}

test("logs in with the password encrypted, and then with the token", async () => {
    const steam = new FakeSteam();
    const { connection } = await logInTo(steam);
    assert.deepEqual(steam.calls, [
        String(MESSAGE.hello),
        "Authentication.GetPasswordRSAPublicKey#1",
        "Authentication.BeginAuthSessionViaCredentials#1",
        "Authentication.PollAuthSessionStatus#1",
        String(MESSAGE.logOn),
    ]);
    assert.equal(steam.logOn?.token, "token");
    assert.equal(steam.logOn?.machineId?.length, 155);
    assert.equal(connection.steamId, STEAM_ID);
    assert.equal(steam.headers.at(-1)?.steamId, STEAM_ID);
});

test("after the login the messages have the session, and it logs off", async () => {
    const steam = new FakeSteam();
    const { connection } = await logInTo(steam);
    logOff(connection);
    assert.equal(steam.calls.at(-1), String(MESSAGE.logOff));
    assert.equal(steam.headers.at(-1)?.sessionId, 77);
    assert.ok(steam.closed);
});

test("two logins from the same computer don't have the same number", async () => {
    const numbers = [];
    for (const steam of [new FakeSteam(), new FakeSteam()]) {
        await logInTo(steam);
        numbers.push(steam.logOn?.privateIp?.v4);
    }
    assert.equal(typeof numbers[0], "number");
    assert.notEqual(numbers[0], numbers[1]);
});

test("keeps asking until the token is ready", async () => {
    const steam = new FakeSteam({ pollsBeforeToken: 3 });
    await logInTo(steam);
    assert.equal(steam.calls.filter(call => call.includes("PollAuth")).length, 4);
});

test("a wrong password is an error, and it isn't tried again", async () => {
    const steam = new FakeSteam({ passwordResult: 5 });
    await assert.rejects(logInTo(steam), { message: "Login: InvalidPassword" });
    assert.ok(steam.closed);
});

test("an account with Steam Guard is an error", async () => {
    for (const guard of [2, 3]) {
        await assert.rejects(logInTo(new FakeSteam({ guard })), /asks for a Steam Guard code/);
    }
});

test("too many logins is an error, and it isn't tried again", async () => {
    await assert.rejects(logInTo(new FakeSteam({ logOnResult: 84 })), /RateLimitExceeded/);
    await assert.rejects(logInTo(new FakeSteam({ logOnResult: 999 })), /Steam error 999/);
});

test("when a server doesn't work it tries another one", async () => {
    const broken = [new FakeSteam({ refuses: true }), new FakeSteam({ logOnResult: 48 })];
    const { used } = await logInTo(...broken, new FakeSteam());
    assert.deepEqual(used, ["one", "two", "three"]);
    assert.ok(broken.every(({ closed }) => closed));
});

test("the fifth server that doesn't work is an error", async () => {
    const servers = Array.from({ length: 5 }, () => new FakeSteam({ refuses: true }));
    await assert.rejects(logInTo(...servers), /Connection error/);
});

test("without servers it's an error", async () => {
    await assert.rejects(
        logIn(ACCOUNT, { getServers: async () => [], retryDelay: 0 }),
        /no servers available/,
    );
});

test("reads the data of an app, complete or in parts", async () => {
    const apps = { 1: '"appinfo" { "depots" { "10" { "gid" "12345678901234567890" } } }' };
    for (const parts of [false, true]) {
        const { connection } = await logInTo(new FakeSteam({ apps, parts }));
        const info = await getAppInfo(connection, 1);
        assert.deepEqual(info, { depots: { 10: { gid: "12345678901234567890" } } });
    }
});

test("asks for access when the data of an app needs it", async () => {
    const apps = { 1: '"appinfo" { "a" "b" }' };
    const { connection } = await logInTo(new FakeSteam({ apps, needsToken: true }));
    assert.deepEqual(await getAppInfo(connection, 1), { a: "b" });
    await assert.rejects(getAppInfo(connection, 3), /doesn't give access to the app 3/);
});

test("an app that isn't there or has another format is an error", async () => {
    const { connection } = await logInTo(new FakeSteam({ apps: { 1: '"other" "text"' } }));
    await assert.rejects(getAppInfo(connection, 2), /no data of the app 2/);
    await assert.rejects(getAppInfo(connection, 1), /has another format/);
});

test("losing the connection fails what is waiting and what comes later", async () => {
    const problems: [(steam: FakeSteam) => void, RegExp][] = [
        [steam => steam.dispatchEvent(new Event("close")), /Steam closed the connection/],
        [steam => steam.logOff(6), /LoggedInElsewhere/],
        [steam => steam.sendData(Buffer.from([1, 2, 3])), /damaged message/],
        [steam => steam.sendData(pack(1, LoggedOff, {}).subarray(0, 7)), /damaged message/],
    ];
    for (const [fail, error] of problems) {
        const steam = new FakeSteam({ silent: [String(MESSAGE.productInfoRequest)] });
        const { connection } = await logInTo(steam);
        const waiting = getAppInfo(connection, 1);
        fail(steam);
        await assert.rejects(waiting, error);
        await assert.rejects(getAppInfo(connection, 1), error);
        assert.ok(steam.closed);
    }
});

test("an answer that doesn't come is an error", async () => {
    const steam = new FakeSteam({ silent: [String(MESSAGE.productInfoRequest)] });
    const connection = await Connection.open(steam, 20);
    open.push(connection);
    await assert.rejects(getAppInfo(connection, 1), /Steam didn't answer/);
});

test("reads several messages in one, compressed or not, and ignores the rest", async () => {
    for (const compressed of [true, false]) {
        const steam = new FakeSteam();
        const connection = await Connection.open(steam);
        open.push(connection);
        const answer = connection.receive(MESSAGE.logOnResponse, LogOnResponse);
        steam.sendData("text");
        steam.sendData(Buffer.alloc(36));
        steam.sendTogether(
            [pack(5000, Empty, {}), pack(MESSAGE.logOnResponse, LogOnResponse, { result: 1 })],
            compressed,
        );
        assert.deepEqual(await answer, { result: 1 });
    }
});

test("sends a message every few seconds so Steam doesn't close it", async t => {
    t.mock.timers.enable({ apis: ["setInterval"] });
    const steam = new FakeSteam();
    const { connection } = await logInTo(steam);
    t.mock.timers.tick(18_000);
    const beats = () => steam.calls.filter(call => call === String(MESSAGE.heartBeat)).length;
    assert.equal(beats(), 2);
    connection.close();
    t.mock.timers.tick(18_000);
    assert.equal(beats(), 2);
});
