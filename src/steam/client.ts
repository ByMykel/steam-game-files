import { setTimeout as delay } from "node:timers/promises";
import type { KeyValues, Value } from "../formats/keyValues.ts";
import type { GameConfig } from "../games.ts";
import { isPermanent } from "./errors.ts";
import type { Chunk, ManifestFile } from "./manifest.ts";
import { openSession, type Session } from "./session.ts";

const PARALLEL_DOWNLOADS = 4;
/** With the waits in between (2, 8, 32 and 128 seconds) a short problem of Steam isn't an error. */
const ATTEMPTS = 5;
const RETRY_DELAY = 2 * 1000;
/** Small files that are together share chunks, so the last ones are kept. Each one has around 1 MB. */
const RECENT_CHUNKS = 8;

type SteamGame = Pick<GameConfig, "app" | "depots">;

interface Part {
    offset: number;
    size: number;
}

export interface Steam {
    /** Version of the game. */
    manifestId: string;
    /** Changes when the content of the file changes. */
    checksumOf(name: string): Promise<string>;
    /** Downloads a file, or only a part of it. */
    read(name: string, part?: Part): Promise<Buffer>;
    readonly downloadedBytes: number;
    close(): void;
}

/** Logs into Steam and gives access to the files of a game. */
export async function connect(
    game: SteamGame,
    { open = openSession, retryDelay = RETRY_DELAY } = {},
): Promise<Steam> {
    const { STEAM_USERNAME, STEAM_PASSWORD } = process.env;
    if (!STEAM_USERNAME || !STEAM_PASSWORD) {
        throw new Error("Set STEAM_USERNAME and STEAM_PASSWORD");
    }
    const session = await open({ username: STEAM_USERNAME, password: STEAM_PASSWORD }, game.app);
    try {
        const info = await retry(`App ${game.app}`, retryDelay, () => session.getAppInfo());
        return new SteamFiles(session, game, info, retryDelay);
    } catch (error) {
        session.close();
        throw error;
    }
}

class SteamFiles implements Steam {
    readonly manifestId: string;
    downloadedBytes = 0;
    readonly #session: Session;
    readonly #game: SteamGame;
    readonly #appInfo: KeyValues;
    readonly #retryDelay: number;
    readonly #recentChunks = new Map<string, Buffer>();
    readonly #filesByDepot = new Map<number, Map<string, ManifestFile>>();

    constructor(session: Session, game: SteamGame, appInfo: KeyValues, retryDelay: number) {
        this.#session = session;
        this.#game = game;
        this.#appInfo = appInfo;
        this.#retryDelay = retryDelay;
        this.manifestId = this.#getManifestId(game.depots[0]);
    }

    async checksumOf(name: string) {
        const { file } = await this.#findFile(name);
        return file.sha;
    }

    async read(name: string, part?: Part) {
        const { depot, file } = await this.#findFile(name);
        const { offset, size } = part ?? { offset: 0, size: file.size };
        const end = offset + size;
        const data = Buffer.alloc(size);
        let copied = 0;

        const pending = file.chunks.filter(
            chunk => chunk.offset < end && chunk.offset + chunk.size > offset,
        );
        const downloadPending = async () => {
            for (let chunk = pending.shift(); chunk; chunk = pending.shift()) {
                const content = await this.#downloadChunk(depot, chunk, name);
                // The first and the last chunk can have data of other files
                const position = chunk.offset - offset;
                const skipped = Math.max(0, -position);
                copied += content.copy(data, position + skipped, skipped);
            }
        };

        try {
            await Promise.all(Array.from({ length: PARALLEL_DOWNLOADS }, downloadPending));
        } finally {
            // When one fails, the others don't start more
            pending.length = 0;
        }
        if (copied !== size) throw new Error(`${name} is incomplete`);
        return data;
    }

    close() {
        this.#session.close();
    }

    async #downloadChunk(depot: number, { sha, compressedSize }: Chunk, name: string) {
        const recent = this.#recentChunks.get(sha);
        if (recent) return recent;

        const chunk = await retry(name, this.#retryDelay, () => this.#session.getChunk(depot, sha));
        this.downloadedBytes += compressedSize;
        this.#remember(sha, chunk);
        return chunk;
    }

    #remember(sha: string, chunk: Buffer) {
        this.#recentChunks.set(sha, chunk);
        const [oldest] = this.#recentChunks.keys();
        if (oldest !== undefined && this.#recentChunks.size > RECENT_CHUNKS) {
            this.#recentChunks.delete(oldest);
        }
    }

    async #findFile(name: string) {
        const { depots } = this.#game;
        for (const depot of depots) {
            const file = (await this.#getFiles(depot)).get(name);
            if (file) return { depot, file };
        }
        throw new Error(`${name} isn't in the depots ${depots.join(", ")}`);
    }

    async #getFiles(depot: number) {
        let files = this.#filesByDepot.get(depot);
        if (!files) {
            const manifestId = this.#getManifestId(depot);
            const list = await retry(`Depot ${depot}`, this.#retryDelay, () =>
                this.#session.getFiles(depot, manifestId),
            );
            files = new Map(list.map(file => [file.name, file]));
            this.#filesByDepot.set(depot, files);
        }
        return files;
    }

    #getManifestId(depot: number) {
        let manifestId: Value | undefined = this.#appInfo;
        for (const key of ["depots", depot, "manifests", "public", "gid"]) {
            manifestId = (manifestId as KeyValues | undefined)?.[key];
        }
        if (typeof manifestId !== "string") {
            throw new Error(`The depot ${depot} has no public version`);
        }
        return manifestId;
    }
}

/** Each attempt uses a random server. */
async function retry<T>(name: string, retryDelay: number, action: () => Promise<T>): Promise<T> {
    for (let attempt = 1; ; attempt++) {
        try {
            return await action();
        } catch (error) {
            const message = getMessage(error);
            if (isPermanent(error) || attempt === ATTEMPTS) {
                throw new Error(`${name}: ${message}`, { cause: error });
            }
            const wait = retryDelay * 4 ** (attempt - 1);
            console.log(`${message}, waiting ${wait / 1000}s (${attempt}/${ATTEMPTS})`);
            await delay(wait);
        }
    }
}

// Node fails with an AggregateError when a server can't be reached, and it has no message
function getMessage(error: unknown): string {
    if (error instanceof AggregateError) return error.errors.map(getMessage).join(", ");
    return error instanceof Error ? error.message : String(error);
}
