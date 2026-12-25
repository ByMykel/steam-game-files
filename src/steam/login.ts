// Steam doesn't document its protocol. How the login works comes from two projects of DoctorMcKay:
// https://github.com/DoctorMcKay/node-steam-user
// https://github.com/DoctorMcKay/node-steam-session
import {
    constants,
    createHash,
    createPublicKey,
    publicEncrypt,
    randomInt,
    randomUUID,
} from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { Connection, type Socket } from "./connection.ts";
import { ConnectionError, isTemporary, OK, SteamError } from "./errors.ts";
import {
    BeginAuthRequest,
    BeginAuthResponse,
    Empty,
    Hello,
    LogOn,
    LogOnResponse,
    MESSAGE,
    PollAuthRequest,
    PollAuthResponse,
    RsaKeyRequest,
    RsaKeyResponse,
} from "./messages.ts";

const SERVERS_URL =
    "https://api.steampowered.com/ISteamDirectory/GetCMListForConnect/v1/?cellid=0&cmtype=websockets";
/** How many servers are tried before giving up. */
const ATTEMPTS = 5;
const RETRY_DELAY = 2 * 1000;
/** How many times it asks if the login is ready. */
const POLLS = 10;

const PROTOCOL = 65580;
/** What the official client says about itself. */
const STEAM_CLIENT = 1;
const WINDOWS_11 = 20;
const DESKTOP = 1;
const PERSISTENT = 1;
const NEW_CHAT = 2;
/** The login doesn't need a Steam Guard code. */
const NO_CONFIRMATION = 1;

/** Name of the session in the list of devices of the account. */
const DEVICE_NAME = "steam-game-files";

export interface Account {
    username: string;
    password: string;
}

export interface LoginOptions {
    getServers?: () => Promise<string[]>;
    openSocket?: (server: string) => Socket;
    retryDelay?: number;
}

/** Logs into Steam. If a server doesn't work, it tries another one. */
export async function logIn(
    account: Account,
    {
        getServers = getSteamServers,
        openSocket = openWebSocket,
        retryDelay = RETRY_DELAY,
    }: LoginOptions = {},
): Promise<Connection> {
    for (let attempt = 1; ; attempt++) {
        try {
            const servers = await getServers();
            const server = servers[(attempt - 1) % servers.length];
            if (!server) throw new ConnectionError("Steam has no servers available");
            return await logInWith(await Connection.open(openSocket(server)), account);
        } catch (error) {
            if (!isTemporary(error) || attempt === ATTEMPTS) throw error;
            const wait = retryDelay * attempt;
            const { message } = error as Error;
            console.log(`${message}, waiting ${wait / 1000}s (${attempt}/${ATTEMPTS})`);
            await delay(wait);
        }
    }
}

export function logOff(connection: Connection) {
    if (!connection.closed) connection.send(MESSAGE.logOff, Empty, {});
    connection.close();
}

const openWebSocket = (server: string): Socket => new WebSocket(`wss://${server}/cmsocket/`);

interface Server {
    endpoint: string;
    realm: string;
    wtd_load: number;
}

/** The servers of Steam, starting with the ones that have less load. */
async function getSteamServers() {
    let list: Server[];
    try {
        const response = await fetch(SERVERS_URL, { signal: AbortSignal.timeout(10 * 1000) });
        if (!response.ok) throw new Error(`HTTP error ${response.status}`);
        list = (await response.json()).response.serverlist;
    } catch (error) {
        throw new ConnectionError("Steam's list of servers can't be read", { cause: error });
    }
    return list
        .filter(({ realm }) => realm === "steamglobal")
        .sort((a, b) => a.wtd_load - b.wtd_load)
        .map(({ endpoint }) => endpoint);
}

async function logInWith(connection: Connection, account: Account) {
    try {
        connection.send(MESSAGE.hello, Hello, { protocol: PROTOCOL });
        const machineId = createMachineId();
        const { steamId, token } = await getToken(connection, account, machineId);
        connection.steamId = steamId;

        connection.send(MESSAGE.logOn, LogOn, {
            protocol: PROTOCOL,
            language: "english",
            os: WINDOWS_11,
            rememberPassword: true,
            // With the same number, a second login from this computer closes the first one
            privateIp: { v4: randomInt(2 ** 32) },
            machineId,
            chatMode: NEW_CHAT,
            supportsRateLimit: true,
            token,
        });
        const {
            result,
            heartBeatSeconds,
            cellId = 0,
        } = await connection.receive(MESSAGE.logOnResponse, LogOnResponse);
        if (result !== OK) throw new SteamError("Login", result);
        if (heartBeatSeconds) connection.keepAlive(heartBeatSeconds);
        connection.cellId = cellId;
        return connection;
    } catch (error) {
        connection.close();
        // The name of the method doesn't help to understand a wrong password
        throw error instanceof SteamError ? new SteamError("Login", error.result) : error;
    }
}

/** Changes the username and the password for a token, which is what the login needs. */
async function getToken(connection: Connection, account: Account, machineId: Buffer) {
    const accountName = account.username;
    const key = await connection.call(
        "Authentication.GetPasswordRSAPublicKey#1",
        RsaKeyRequest,
        { accountName },
        RsaKeyResponse,
    );
    const session = await connection.call(
        "Authentication.BeginAuthSessionViaCredentials#1",
        BeginAuthRequest,
        {
            accountName,
            encryptedPassword: encryptPassword(account.password, key),
            keyTimestamp: key.timestamp,
            rememberLogin: true,
            persistence: PERSISTENT,
            website: "Unknown",
            device: {
                name: DEVICE_NAME,
                platform: STEAM_CLIENT,
                os: WINDOWS_11,
                type: DESKTOP,
                machineId,
            },
        },
        BeginAuthResponse,
    );

    if (!session.confirmations.some(({ type }) => type === NO_CONFIRMATION)) {
        throw new Error("Login: the account asks for a Steam Guard code. Use one without it");
    }

    const { requestId, interval = 1, steamId } = session;
    let { clientId } = session;
    if (!steamId) throw new SteamError("Login");
    for (let poll = 1; poll <= POLLS; poll++) {
        const { refreshToken, newClientId } = await connection.call(
            "Authentication.PollAuthSessionStatus#1",
            PollAuthRequest,
            { clientId, requestId },
            PollAuthResponse,
        );
        if (refreshToken) return { steamId, token: refreshToken };
        clientId = newClientId ?? clientId;
        await delay(interval * 1000);
    }
    throw new ConnectionError("Login: Steam didn't give a token");
}

/** Steam wants the password encrypted with the key that it gives. */
function encryptPassword(
    password: string,
    { modulus = "", exponent = "" }: { modulus?: string; exponent?: string },
) {
    const toBase64 = (hex: string) => Buffer.from(hex, "hex").toString("base64url");
    const key = createPublicKey({
        key: { kty: "RSA", n: toBase64(modulus), e: toBase64(exponent) },
        format: "jwk",
    });
    const padding = constants.RSA_PKCS1_PADDING;
    return publicEncrypt({ key, padding }, Buffer.from(password)).toString("base64");
}

/** Identifies the computer with three hashes, in Valve's binary KeyValues. A random one is valid. */
function createMachineId() {
    const hashes = ["BB3", "FF2", "3B3"].map(name => {
        const hash = createHash("sha1").update(randomUUID()).digest("hex");
        return `\x01${name}\0${hash}\0`;
    });
    return Buffer.from(`\0MessageObject\0${hashes.join("")}\x08\x08`, "latin1");
}
