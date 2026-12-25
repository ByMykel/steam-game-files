// How to download from the servers comes from steam-user, by DoctorMcKay:
// https://github.com/DoctorMcKay/node-steam-user
import { createHash } from "node:crypto";
import http from "node:http";
import https from "node:https";
import { decompress } from "../formats/compressed.ts";
import type { Connection } from "./connection.ts";
import { decrypt } from "./decrypt.ts";
import { OK, PermanentError, SteamError } from "./errors.ts";
import { parseManifest } from "./manifest.ts";
import {
    DepotKeyRequest,
    DepotKeyResponse,
    ManifestCodeRequest,
    ManifestCodeResponse,
    MESSAGE,
} from "./messages.ts";

const SERVERS_URL =
    "https://api.steampowered.com/IContentServerDirectoryService/GetServersForSteamPipe/v1/";
const TIMEOUT = 10 * 1000;
const USER_AGENT = "Valve/Steam HTTP Client 1.0";
/** The version that everyone has, not a beta. */
const BRANCH = "public";

export interface ContentServer {
    type: string;
    host: string;
    /** Name that goes in the request, when it isn't the host. */
    vhost?: string;
    https_support?: string;
    allowed_app_ids?: number[];
}

export interface ContentOptions {
    getServers?: (cellId: number) => Promise<ContentServer[]>;
    download?: (server: ContentServer, path: string) => Promise<Buffer>;
}

/** Downloads the files of an app. */
export class Content {
    readonly #getConnection: () => Promise<Connection>;
    readonly #app: number;
    readonly #getServers: NonNullable<ContentOptions["getServers"]>;
    readonly #download: NonNullable<ContentOptions["download"]>;
    readonly #keys = new Map<number, Promise<Buffer>>();
    #servers: Promise<ContentServer[]> | undefined;

    constructor(
        getConnection: () => Promise<Connection>,
        app: number,
        { getServers = getContentServers, download = downloadFrom }: ContentOptions = {},
    ) {
        this.#getConnection = getConnection;
        this.#app = app;
        this.#getServers = getServers;
        this.#download = download;
    }

    /** Gets the list of files of a depot. */
    async getFiles(depot: number, manifestId: string) {
        const connection = await this.#getConnection();
        const { code } = await connection.call(
            "ContentServerDirectory.GetManifestRequestCode#1",
            ManifestCodeRequest,
            { app: this.#app, depot, manifest: BigInt(manifestId), branch: BRANCH },
            ManifestCodeResponse,
        );
        if (!code) throw new PermanentError("Steam doesn't give access to its files");
        const path = `/depot/${depot}/manifest/${manifestId}/5/${code}`;
        const data = await this.#downloadPath(path);
        return parseManifest(decompress(data), () => this.#getKey(depot));
    }

    async getChunk(depot: number, sha: string) {
        const key = await this.#getKey(depot);
        const data = await this.#downloadPath(`/depot/${depot}/chunk/${sha}`);
        const chunk = decompress(decrypt(data, key));
        if (createHash("sha1").update(chunk).digest("hex") !== sha) {
            throw new Error(`The chunk ${sha} is damaged`);
        }
        return chunk;
    }

    /** Every time from another server, so when one fails the next try can work. */
    async #downloadPath(path: string) {
        const servers = await (this.#servers ??= this.#findServers());
        const server = servers[Math.floor(Math.random() * servers.length)];
        if (!server) throw new Error("Steam has no servers to download from");
        return this.#download(server, path);
    }

    async #findServers() {
        try {
            const { cellId } = await this.#getConnection();
            const servers = await this.#getServers(cellId);
            return servers.filter(
                ({ type, allowed_app_ids }) =>
                    ["CDN", "SteamCache"].includes(type) &&
                    (!allowed_app_ids || allowed_app_ids.includes(this.#app)),
            );
        } catch (error) {
            this.#servers = undefined;
            throw error;
        }
    }

    #getKey(depot: number) {
        let key = this.#keys.get(depot);
        if (!key) {
            key = this.#requestKey(depot);
            this.#keys.set(depot, key);
            // The next chunk can ask again
            key.catch(() => this.#keys.delete(depot));
        }
        return key;
    }

    async #requestKey(depot: number) {
        const connection = await this.#getConnection();
        const [answer] = await connection.request(
            MESSAGE.depotKeyRequest,
            DepotKeyRequest,
            { app: this.#app, depot },
            DepotKeyResponse,
        );
        if (answer?.result !== OK || !answer.key) {
            throw new SteamError(`Key of the depot ${depot}`, answer?.result);
        }
        return answer.key;
    }
}

async function getContentServers(cellId: number): Promise<ContentServer[]> {
    const response = await fetch(`${SERVERS_URL}?cell_id=${cellId}`, {
        signal: AbortSignal.timeout(TIMEOUT),
    });
    if (!response.ok) throw new Error(`HTTP error ${response.status}`);
    return (await response.json()).response.servers ?? [];
}

/** `fetch` can't change the Host header, and some servers need it. */
export function downloadFrom(
    { host, vhost = host, https_support }: ContentServer,
    path: string,
    timeout = TIMEOUT,
) {
    const [protocol, { get }] = https_support === "mandatory" ? ["https", https] : ["http", http];
    return new Promise<Buffer>((resolve, reject) => {
        const headers = { Host: vhost, "User-Agent": USER_AGENT };
        const request = get(`${protocol}://${host}${path}`, { headers, timeout }, response => {
            if (response.statusCode !== 200) {
                response.resume();
                return reject(new Error(`HTTP error ${response.statusCode}`));
            }
            const parts: Buffer[] = [];
            response.on("data", part => parts.push(part));
            response.on("end", () => resolve(Buffer.concat(parts)));
            // When it closes in the middle
            response.on("error", reject);
        });
        request.on("timeout", () => request.destroy(new Error("The download didn't answer")));
        request.on("error", reject);
    });
}
