import { generateKeyPairSync, privateDecrypt, constants } from "node:crypto";
import { gzipSync } from "node:zlib";
import type { Socket } from "../../src/steam/connection.ts";
import {
    AccessTokenRequest,
    AccessTokenResponse,
    BeginAuthRequest,
    BeginAuthResponse,
    DepotKeyResponse,
    Header,
    LoggedOff,
    LogOn,
    LogOnResponse,
    ManifestCodeResponse,
    MESSAGE,
    Multi,
    PollAuthResponse,
    ProductInfoRequest,
    ProductInfoResponse,
    RsaKeyResponse,
} from "../../src/steam/messages.ts";
import { decode, encode, type Message, type Schema } from "../../src/steam/protobuf.ts";

const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = publicKey.export({ format: "jwk" });
const toHex = (base64 = "") => Buffer.from(base64, "base64url").toString("hex");

const PROTOBUF = 0x80000000;
export const STEAM_ID = 76561197960265729n;

/** Acts like a Steam server, without a network. */
export class FakeSteam extends EventTarget implements Socket {
    binaryType: BinaryType = "blob";
    closed = false;
    /** The messages that arrived, with the name of the method or their number. */
    calls: string[] = [];
    headers: Message<typeof Header>[] = [];
    logOn: Message<typeof LogOn> | undefined;

    /** What can go wrong. */
    refuses = false;
    silent: string[] = [];
    passwordResult = 1;
    logOnResult = 1;
    guard = 1;
    pollsBeforeToken = 0;
    needsToken = false;
    parts = false;
    apps: Record<number, string> = {};
    key: Buffer | undefined;
    manifestCode = 42n;

    constructor(changes: Partial<FakeSteam> = {}) {
        super();
        Object.assign(this, changes);
    }

    override addEventListener(...[type, ...rest]: Parameters<EventTarget["addEventListener"]>) {
        super.addEventListener(type, ...rest);
        // It's the last one that is added
        if (type !== "open") return;
        setImmediate(() => this.dispatchEvent(new Event(this.refuses ? "error" : "open")));
    }

    close() {
        this.closed = true;
    }

    send(data: Parameters<Socket["send"]>[0]) {
        const buffer = Buffer.from(data as Uint8Array);
        const message = (buffer.readUInt32LE(0) & ~PROTOBUF) >>> 0;
        const bodyStart = 8 + buffer.readUInt32LE(4);
        const header = decode(Header, buffer.subarray(8, bodyStart));
        const name = header.method ?? String(message);
        this.calls.push(name);
        this.headers.push(header);
        if (this.silent.includes(name)) return;
        setImmediate(() => this.#handle(message, header, buffer.subarray(bodyStart)));
    }

    #handle(message: number, header: Message<typeof Header>, body: Buffer) {
        const { method = "", jobSource } = header;
        const reply = <S extends Schema>(schema: S, answer: Partial<Message<S>>, result = 1) =>
            this.sendMessage(MESSAGE.serviceResponse, schema, answer, {
                jobTarget: jobSource,
                result,
            });

        if (method.includes("GetPasswordRSAPublicKey")) {
            const key = { modulus: toHex(jwk.n), exponent: toHex(jwk.e), timestamp: 123456789012n };
            reply(RsaKeyResponse, key);
        } else if (method.includes("BeginAuthSessionViaCredentials")) {
            const request = decode(BeginAuthRequest, body);
            const correct = request.accountName === "bot" && getPassword(request) === "sécret";
            const answer = {
                clientId: 5n,
                requestId: Buffer.from("request"),
                interval: 0.01,
                confirmations: [{ type: this.guard }],
                steamId: STEAM_ID,
            };
            reply(BeginAuthResponse, answer, correct ? this.passwordResult : 5);
        } else if (method.includes("PollAuthSessionStatus")) {
            const ready = this.pollsBeforeToken-- <= 0;
            reply(PollAuthResponse, ready ? { refreshToken: "token" } : { newClientId: 6n });
        } else if (method.includes("GetManifestRequestCode")) {
            reply(ManifestCodeResponse, { code: this.manifestCode });
        } else if (message === MESSAGE.depotKeyRequest) {
            const answer = { result: this.key ? 1 : 15, key: this.key };
            this.sendMessage(MESSAGE.depotKeyResponse, DepotKeyResponse, answer, {
                jobTarget: jobSource,
            });
        } else if (message === MESSAGE.logOn) {
            this.logOn = decode(LogOn, body);
            const answer = { result: this.logOnResult, heartBeatSeconds: 9 };
            this.sendMessage(MESSAGE.logOnResponse, LogOnResponse, answer, { sessionId: 77 });
        } else if (message === MESSAGE.accessTokenRequest) {
            const { apps } = decode(AccessTokenRequest, body);
            const tokens = apps.filter(app => app !== 3).map(app => ({ app, token: 99n }));
            const answer = { tokens };
            this.sendMessage(MESSAGE.accessTokenResponse, AccessTokenResponse, answer, {
                jobTarget: jobSource,
            });
        } else if (message === MESSAGE.productInfoRequest) {
            const [{ app = 0, token } = {}] = decode(ProductInfoRequest, body).apps;
            const text = this.apps[app];
            const needsToken = this.needsToken && token !== 99n;
            const info = { app, needsToken, data: text ? Buffer.from(`${text}\0`) : undefined };
            const answers = this.parts
                ? [
                      { apps: [], pending: true },
                      { apps: [info], pending: false },
                  ]
                : [{ apps: text || needsToken ? [info] : [] }];
            const messages = answers.map(answer =>
                pack(MESSAGE.productInfoResponse, ProductInfoResponse, answer, {
                    jobTarget: jobSource,
                }),
            );
            this.sendTogether(messages);
        }
    }

    sendMessage<S extends Schema>(
        message: number,
        schema: S,
        body: Partial<Message<S>>,
        header: Message<typeof Header> = {},
    ) {
        this.sendData(pack(message, schema, body, header));
    }

    /** Steam sends several messages in one, compressed or not. */
    sendTogether(messages: Buffer[], compressed = true) {
        const joined = Buffer.concat(
            messages.flatMap(message => {
                const length = Buffer.alloc(4);
                length.writeUInt32LE(message.length);
                return [length, message];
            }),
        );
        this.sendMessage(
            MESSAGE.multi,
            Multi,
            compressed ? { unzippedSize: joined.length, body: gzipSync(joined) } : { body: joined },
        );
    }

    sendData(data: Buffer | string) {
        const content = typeof data === "string" ? data : new Uint8Array(data).buffer;
        this.dispatchEvent(new MessageEvent("message", { data: content }));
    }

    logOff(result: number) {
        this.sendMessage(MESSAGE.loggedOff, LoggedOff, { result });
    }
}

export function pack<S extends Schema>(
    message: number,
    schema: S,
    body: Partial<Message<S>>,
    header: Message<typeof Header> = {},
) {
    const headerData = encode(Header, header);
    const start = Buffer.alloc(8);
    start.writeUInt32LE((message | PROTOBUF) >>> 0, 0);
    start.writeUInt32LE(headerData.length, 4);
    return Buffer.concat([start, headerData, encode(schema, body)]);
}

function getPassword({ encryptedPassword = "" }: Message<typeof BeginAuthRequest>) {
    // Node doesn't decrypt this padding in every version, so it's removed by hand
    const key = { key: privateKey, padding: constants.RSA_NO_PADDING };
    const data = privateDecrypt(key, Buffer.from(encryptedPassword, "base64"));
    return data.subarray(data.indexOf(0, 2) + 1).toString();
}
