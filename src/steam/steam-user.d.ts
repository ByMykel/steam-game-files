/** The part of steam-user that is used here. @types/steam-user doesn't have the downloads. */
declare module "steam-user" {
    import type { EventEmitter } from "node:events";

    /** Files are split in chunks of around 1 MB, and each one can be downloaded alone. */
    export interface Chunk {
        sha: string;
        /** Position in the file. */
        offset: string;
        cb_original: number;
        cb_compressed: number;
    }

    export interface ManifestFile {
        filename: string;
        size: string;
        chunks: Chunk[];
        /** SHA-1 of the content. */
        sha_content: string;
    }

    export interface Depot {
        manifests?: { public?: { gid: string } };
    }

    export interface AppInfo {
        appinfo: { depots: Record<string, Depot> };
    }

    export default class SteamUser extends EventEmitter {
        logOn(details: { accountName: string; password: string }): void;

        logOff(): void;

        getProductInfo(
            apps: number[],
            packages: number[],
            tokens: boolean,
        ): Promise<{ apps: Partial<Record<number, AppInfo>> }>;

        getManifest(
            app: number,
            depot: number,
            manifestId: string,
            branch: string,
        ): Promise<{ manifest: { files: ManifestFile[] } }>;

        downloadChunk(app: number, depot: number, sha: string): Promise<{ chunk: Buffer }>;
    }
}
