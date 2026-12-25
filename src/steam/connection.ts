import { gunzipSync } from "node:zlib";
import { ConnectionError, getResultName, OK, SteamError } from "./errors.ts";
import { Empty, Header, LoggedOff, MESSAGE, Multi } from "./messages.ts";
import { decode, encode, type Message, type Schema } from "./protobuf.ts";

const TIMEOUT = 10 * 1000;
/** Marks the messages that are protobuf, which are all the ones used here. */
const PROTOBUF = 0x80000000;
const NO_JOB = 0xffffffffffffffffn;
/** The public Steam. The other one is for China. */
const REALM = 1;

/** The part of WebSocket that is used here. */
export type Socket = Pick<WebSocket, "addEventListener" | "binaryType" | "close" | "send">;

interface Answer {
    header: Message<typeof Header>;
    body: Buffer;
}

interface Waiting {
    /** Returns if the answer is complete. */
    accept: (answer: Answer) => boolean;
    resolve: (answer: Answer) => void;
    reject: (error: Error) => void;
}

/** Sends messages to a Steam server and receives the answers. */
export class Connection {
    /** Id of the account. Without it, Steam only accepts the messages of the login. */
    steamId = 0n;
    /** Region of the account, to download from servers that are near. */
    cellId = 0;
    readonly #socket: Socket;
    readonly #timeout: number;
    readonly #waiting = new Map<bigint | string, Waiting>();
    #sessionId = 0;
    #lastJob = 0n;
    #heartBeat: NodeJS.Timeout | undefined;
    #closed: Error | null = null;

    private constructor(socket: Socket, timeout: number) {
        this.#socket = socket;
        this.#timeout = timeout;
        socket.binaryType = "arraybuffer";
        socket.addEventListener("message", ({ data }) => this.#receive(data));
        socket.addEventListener("error", () => this.#end(new ConnectionError("Connection error")));
        socket.addEventListener("close", () =>
            this.#end(new ConnectionError("Steam closed the connection")),
        );
    }

    static async open(socket: Socket, timeout = TIMEOUT) {
        const connection = new Connection(socket, timeout);
        const opened = connection.#wait("open", "Connecting to Steam");
        socket.addEventListener("open", () =>
            connection.#answer("open", { header: {}, body: Buffer.alloc(0) }),
        );
        await opened;
        return connection;
    }

    /** Sends a message that has no answer. */
    send<S extends Schema>(message: number, schema: S, body: Partial<Message<S>>) {
        this.#send(message, {}, encode(schema, body));
    }

    /** Sends a message and waits for its answer. When it comes in parts, `isLast` says which one is the last. */
    async request<S extends Schema, R extends Schema>(
        message: number,
        schema: S,
        body: Partial<Message<S>>,
        response: R,
        isLast: (part: Message<R>) => boolean = () => true,
    ): Promise<Message<R>[]> {
        const job = ++this.#lastJob;
        const parts: Message<R>[] = [];
        this.#send(message, { jobSource: job }, encode(schema, body));
        await this.#wait(job, `Message ${message}`, ({ body }) => {
            const part = decode(response, body);
            parts.push(part);
            return isLast(part);
        });
        return parts;
    }

    /** Calls a method of a Steam service. */
    async call<S extends Schema, R extends Schema>(
        method: string,
        schema: S,
        body: Partial<Message<S>>,
        response: R,
    ): Promise<Message<R>> {
        const job = ++this.#lastJob;
        this.#send(
            this.steamId ? MESSAGE.serviceCall : MESSAGE.serviceCallNoLogin,
            { jobSource: job, method, realm: REALM },
            encode(schema, body),
        );
        const { header, body: data } = await this.#wait(job, method);
        if (header.result !== OK) throw new SteamError(method, header.result);
        return decode(response, data);
    }

    /** Waits for a message that Steam sends by itself. */
    async receive<R extends Schema>(message: number, response: R): Promise<Message<R>> {
        const { body } = await this.#wait(`message ${message}`, `Message ${message}`);
        return decode(response, body);
    }

    /** Steam closes the connection without these messages. */
    keepAlive(seconds: number) {
        clearInterval(this.#heartBeat);
        this.#heartBeat = setInterval(
            () => this.send(MESSAGE.heartBeat, Empty, {}),
            seconds * 1000,
        );
    }

    get closed() {
        return this.#closed !== null;
    }

    close() {
        this.#end(new ConnectionError("The connection is closed"));
    }

    #send(message: number, header: Message<typeof Header>, body: Buffer) {
        if (this.#closed) throw this.#closed;
        const headerData = encode(Header, {
            steamId: this.steamId,
            sessionId: this.#sessionId,
            jobSource: NO_JOB,
            jobTarget: NO_JOB,
            ...header,
        });
        const start = Buffer.alloc(8);
        start.writeUInt32LE((message | PROTOBUF) >>> 0, 0);
        start.writeUInt32LE(headerData.length, 4);
        this.#socket.send(Buffer.concat([start, headerData, body]));
    }

    #receive(data: unknown) {
        if (!(data instanceof ArrayBuffer)) return;
        try {
            this.#read(Buffer.from(data));
        } catch (error) {
            this.#end(new ConnectionError("Steam sent a damaged message", { cause: error }));
        }
    }

    #read(data: Buffer) {
        const type = data.readUInt32LE(0);
        const message = (type & ~PROTOBUF) >>> 0;
        // The others have another header, and none is needed
        if ((type & PROTOBUF) === 0) return;

        const bodyStart = 8 + data.readUInt32LE(4);
        const header = decode(Header, data.subarray(8, bodyStart));
        const body = data.subarray(bodyStart);

        if (message === MESSAGE.multi) return this.#readMulti(body);
        if (message === MESSAGE.loggedOff) {
            const { result } = decode(LoggedOff, body);
            return this.#end(new ConnectionError(`Steam logged off: ${getResultName(result)}`));
        }
        if (message === MESSAGE.logOnResponse && header.sessionId) {
            this.#sessionId = header.sessionId;
        }
        this.#answer(header.jobTarget ?? NO_JOB, { header, body });
        this.#answer(`message ${message}`, { header, body });
    }

    #readMulti(data: Buffer) {
        const { unzippedSize, body = Buffer.alloc(0) } = decode(Multi, data);
        const messages = unzippedSize ? gunzipSync(body) : body;
        for (let position = 0; position < messages.length;) {
            const start = position + 4;
            position = start + messages.readUInt32LE(position);
            if (position > messages.length) throw new Error("A message is incomplete");
            this.#read(messages.subarray(start, position));
        }
    }

    #answer(key: bigint | string, answer: Answer) {
        const waiting = this.#waiting.get(key);
        if (waiting?.accept(answer)) waiting.resolve(answer);
    }

    #wait(key: bigint | string, name: string, accept: Waiting["accept"] = () => true) {
        return new Promise<Answer>((resolve, reject) => {
            if (this.#closed) return reject(this.#closed);
            const timer = setTimeout(
                () => finish(() => reject(new ConnectionError(`${name}: Steam didn't answer`))),
                this.#timeout,
            );
            const finish = (settle: () => void) => {
                clearTimeout(timer);
                this.#waiting.delete(key);
                settle();
            };
            this.#waiting.set(key, {
                accept,
                resolve: answer => finish(() => resolve(answer)),
                reject: error => finish(() => reject(error)),
            });
        });
    }

    #end(error: Error) {
        if (this.#closed) return;
        this.#closed = error;
        clearInterval(this.#heartBeat);
        for (const { reject } of [...this.#waiting.values()]) reject(error);
        this.#socket.close();
    }
}
