export const OK = 1;

const NAMES: Record<number, string> = {
    2: "Fail",
    5: "InvalidPassword",
    6: "LoggedInElsewhere",
    15: "AccessDenied",
    16: "Timeout",
    18: "AccountNotFound",
    20: "ServiceUnavailable",
    27: "Expired",
    34: "LogonSessionReplaced",
    43: "AccountDisabled",
    48: "TryAnotherCM",
    84: "RateLimitExceeded",
    87: "AccountLoginDeniedThrottle",
};

/** Problems of the server and not of the account, so another server can work. */
const TEMPORARY = [2, 16, 20, 48];

export const getResultName = (result = 2) => NAMES[result] ?? `Steam error ${result}`;

/** An answer of Steam that isn't OK. */
export class SteamError extends Error {
    readonly result: number;
    readonly temporary: boolean;

    constructor(action: string, result = 2) {
        super(`${action}: ${getResultName(result)}`);
        this.result = result;
        this.temporary = TEMPORARY.includes(result);
    }
}

/** The connection with Steam failed or closed. */
export class ConnectionError extends Error {}

/** A problem that is the same every time. */
export class PermanentError extends Error {}

export const isPermanent = (error: unknown) =>
    error instanceof PermanentError || (error instanceof SteamError && !error.temporary);

export const isTemporary = (error: unknown) =>
    error instanceof ConnectionError || (error instanceof SteamError && error.temporary);
