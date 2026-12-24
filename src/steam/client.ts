import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import SteamUser, { type Chunk, type Depot, type ManifestFile } from "steam-user";
import type { GameConfig } from "../games.ts";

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
    { app, depots }: SteamGame,
    { user = new SteamUser(), retryDelay = RETRY_DELAY } = {},
): Promise<Steam> {
    await logOn(user);
    try {
        const { apps } = await user.getProductInfo([app], [], true);
        const info = apps[app];
        if (!info) throw new Error(`Steam has no data of the app ${app}`);
        return new SteamConnection(user, { app, depots }, info.appinfo.depots, retryDelay);
    } catch (error) {
        user.logOff();
        throw error;
    }
}

async function logOn(user: SteamUser) {
    const { STEAM_USERNAME, STEAM_PASSWORD } = process.env;
    if (!STEAM_USERNAME || !STEAM_PASSWORD) {
        throw new Error("Set STEAM_USERNAME and STEAM_PASSWORD");
    }
    const loggedOn = once(user, "loggedOn");
    user.logOn({ accountName: STEAM_USERNAME, password: STEAM_PASSWORD });
    await loggedOn;
}

class SteamConnection implements Steam {
    readonly manifestId: string;
    downloadedBytes = 0;
    readonly #user: SteamUser;
    readonly #game: SteamGame;
    readonly #depotInfo: Record<string, Depot>;
    readonly #retryDelay: number;
    readonly #recentChunks = new Map<string, Buffer>();
    readonly #filesByDepot = new Map<number, Map<string, ManifestFile>>();

    constructor(
        user: SteamUser,
        game: SteamGame,
        depotInfo: Record<string, Depot>,
        retryDelay: number,
    ) {
        this.#user = user;
        this.#game = game;
        this.#depotInfo = depotInfo;
        this.#retryDelay = retryDelay;
        this.manifestId = this.#getManifestId(game.depots[0]);
    }

    async checksumOf(name: string) {
        const { file } = await this.#findFile(name);
        return file.sha_content;
    }

    async read(name: string, part?: Part) {
        const { depot, file } = await this.#findFile(name);
        const { offset, size } = part ?? { offset: 0, size: Number(file.size) };
        const end = offset + size;
        const data = Buffer.alloc(size);
        let copied = 0;

        const pending = file.chunks.filter(chunk => {
            const start = Number(chunk.offset);
            return start < end && start + chunk.cb_original > offset;
        });
        const downloadPending = async () => {
            for (let chunk = pending.shift(); chunk; chunk = pending.shift()) {
                const content = await this.#downloadChunk(depot, chunk, name);
                // The first and the last chunk can have data of other files
                const position = Number(chunk.offset) - offset;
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
        this.#user.logOff();
    }

    async #downloadChunk(depot: number, { sha, cb_compressed }: Chunk, name: string) {
        const recent = this.#recentChunks.get(sha);
        if (recent) return recent;

        for (let attempt = 1; ; attempt++) {
            try {
                // It uses a random server and checks the SHA-1
                const { chunk } = await this.#user.downloadChunk(this.#game.app, depot, sha);
                this.downloadedBytes += cb_compressed;
                this.#remember(sha, chunk);
                return chunk;
            } catch (error) {
                const message = getMessage(error);
                if (attempt === ATTEMPTS) throw new Error(`${name}: ${message}`, { cause: error });

                const wait = this.#retryDelay * 4 ** (attempt - 1);
                console.log(`${message}, waiting ${wait / 1000}s (${attempt}/${ATTEMPTS})`);
                await delay(wait);
            }
        }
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
            const { app } = this.#game;
            const { manifest } = await this.#user.getManifest(app, depot, manifestId, "public");
            files = new Map(
                manifest.files.map(file => [file.filename.replaceAll("\\", "/"), file]),
            );
            this.#filesByDepot.set(depot, files);
        }
        return files;
    }

    #getManifestId(depot: number) {
        const manifestId = this.#depotInfo[depot]?.manifests?.public?.gid;
        if (!manifestId) throw new Error(`The depot ${depot} has no public version`);
        return manifestId;
    }
}

// steam-user can fail with an AggregateError, which has no message
function getMessage(error: unknown): string {
    if (error instanceof AggregateError) return error.errors.map(getMessage).join(", ");
    return error instanceof Error ? error.message : String(error);
}
