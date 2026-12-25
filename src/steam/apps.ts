import { parseKeyValues, type KeyValues } from "../formats/keyValues.ts";
import type { Connection } from "./connection.ts";
import { PermanentError } from "./errors.ts";
import {
    AccessTokenRequest,
    AccessTokenResponse,
    MESSAGE,
    ProductInfoRequest,
    ProductInfoResponse,
} from "./messages.ts";

/** What Steam knows about a game, like its depots and their versions. */
export async function getAppInfo(connection: Connection, app: number): Promise<KeyValues> {
    let info = await requestInfo(connection, app);
    if (info?.needsToken) {
        info = await requestInfo(connection, app, await getAccessToken(connection, app));
    }
    if (!info?.data) throw new PermanentError(`Steam has no data of the app ${app}`);

    const { appinfo } = parseKeyValues(info.data.toString().replace(/\0$/, ""));
    if (typeof appinfo !== "object" || appinfo === null || Array.isArray(appinfo)) {
        throw new PermanentError(`The data of the app ${app} has another format`);
    }
    return appinfo;
}

async function requestInfo(connection: Connection, app: number, token?: bigint) {
    const parts = await connection.request(
        MESSAGE.productInfoRequest,
        ProductInfoRequest,
        { apps: [{ app, token }] },
        ProductInfoResponse,
        ({ pending }) => !pending,
    );
    return parts.flatMap(({ apps }) => apps).find(info => info.app === app);
}

async function getAccessToken(connection: Connection, app: number) {
    const [answer] = await connection.request(
        MESSAGE.accessTokenRequest,
        AccessTokenRequest,
        { apps: [app] },
        AccessTokenResponse,
    );
    const { token } = answer?.tokens.find(({ app: id }) => id === app) ?? {};
    if (token === undefined)
        throw new PermanentError(`Steam doesn't give access to the app ${app}`);
    return token;
}
