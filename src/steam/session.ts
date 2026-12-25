import type { KeyValues } from "../formats/keyValues.ts";
import { getAppInfo } from "./apps.ts";
import type { Connection } from "./connection.ts";
import { Content, type ContentOptions } from "./content.ts";
import { logIn, logOff, type Account, type LoginOptions } from "./login.ts";
import type { ManifestFile } from "./manifest.ts";

/** What Steam gives about one app. */
export interface Session {
    getAppInfo(): Promise<KeyValues>;
    getFiles(depot: number, manifestId: string): Promise<ManifestFile[]>;
    getChunk(depot: number, sha: string): Promise<Buffer>;
    close(): void;
}

export async function openSession(
    account: Account,
    app: number,
    options: LoginOptions & { content?: ContentOptions } = {},
): Promise<Session> {
    let connection = await logIn(account, options);
    let login: Promise<Connection> | null = null;

    /** Steam can close a connection at any time. The next message that needs it logs in again. */
    async function getConnection() {
        if (!connection.closed) return connection;
        login ??= logIn(account, options).finally(() => (login = null));
        return (connection = await login);
    }

    const content = new Content(getConnection, app, options.content);
    return {
        getAppInfo: async () => getAppInfo(await getConnection(), app),
        getFiles: (depot, manifestId) => content.getFiles(depot, manifestId),
        getChunk: (depot, sha) => content.getChunk(depot, sha),
        close: () => logOff(connection),
    };
}
