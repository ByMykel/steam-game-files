import type { Schema } from "./protobuf.ts";

/** Numbers that Steam gives to its messages. */
export const MESSAGE = {
    multi: 1,
    serviceResponse: 147,
    serviceCall: 151,
    heartBeat: 703,
    logOff: 706,
    logOnResponse: 751,
    loggedOff: 757,
    depotKeyRequest: 5438,
    depotKeyResponse: 5439,
    logOn: 5514,
    productInfoRequest: 8903,
    productInfoResponse: 8904,
    accessTokenRequest: 8905,
    accessTokenResponse: 8906,
    /** Like serviceCall, but before the login. */
    serviceCallNoLogin: 9804,
    hello: 9805,
} as const;

/** All the messages start with one. */
export const Header = {
    steamId: [1, "fixed64"],
    sessionId: [2, "int32"],
    jobSource: [10, "fixed64"],
    jobTarget: [11, "fixed64"],
    method: [12, "string"],
    result: [13, "int32"],
    error: [14, "string"],
    realm: [32, "uint32"],
} as const satisfies Schema;

export const Empty = {} as const satisfies Schema;

/** Several messages in one. */
export const Multi = {
    unzippedSize: [1, "uint32"],
    body: [2, "bytes"],
} as const satisfies Schema;

export const Hello = { protocol: [1, "uint32"] } as const satisfies Schema;

export const LogOn = {
    protocol: [1, "uint32"],
    language: [6, "string"],
    os: [7, "uint32"],
    rememberPassword: [8, "bool"],
    privateIp: [11, { v4: [1, "fixed32"] }],
    machineId: [30, "bytes"],
    chatMode: [33, "uint32"],
    supportsRateLimit: [102, "bool"],
    /** It's the refresh token, even if its name is access_token. */
    token: [108, "string"],
} as const satisfies Schema;

export const LogOnResponse = {
    result: [1, "int32"],
    heartBeatSeconds: [3, "int32"],
    cellId: [7, "uint32"],
} as const satisfies Schema;

export const LoggedOff = { result: [1, "int32"] } as const satisfies Schema;

export const RsaKeyRequest = { accountName: [1, "string"] } as const satisfies Schema;

export const RsaKeyResponse = {
    modulus: [1, "string"],
    exponent: [2, "string"],
    timestamp: [3, "uint64"],
} as const satisfies Schema;

export const BeginAuthRequest = {
    accountName: [2, "string"],
    encryptedPassword: [3, "string"],
    keyTimestamp: [4, "uint64"],
    rememberLogin: [5, "bool"],
    persistence: [7, "int32"],
    website: [8, "string"],
    device: [
        9,
        {
            name: [1, "string"],
            platform: [2, "int32"],
            os: [3, "int32"],
            type: [4, "uint32"],
            machineId: [6, "bytes"],
        },
    ],
} as const satisfies Schema;

export const BeginAuthResponse = {
    clientId: [1, "uint64"],
    requestId: [2, "bytes"],
    interval: [3, "float"],
    confirmations: [4, { type: [1, "int32"] }, "repeated"],
    steamId: [5, "uint64"],
} as const satisfies Schema;

export const PollAuthRequest = {
    clientId: [1, "uint64"],
    requestId: [2, "bytes"],
} as const satisfies Schema;

export const PollAuthResponse = {
    newClientId: [1, "uint64"],
    refreshToken: [3, "string"],
} as const satisfies Schema;

export const ProductInfoRequest = {
    apps: [2, { app: [1, "uint32"], token: [2, "uint64"] }, "repeated"],
} as const satisfies Schema;

export const ProductInfoResponse = {
    apps: [1, { app: [1, "uint32"], needsToken: [3, "bool"], data: [5, "bytes"] }, "repeated"],
    pending: [6, "bool"],
} as const satisfies Schema;

export const AccessTokenRequest = { apps: [2, "uint32", "repeated"] } as const satisfies Schema;

export const AccessTokenResponse = {
    tokens: [3, { app: [1, "uint32"], token: [2, "uint64"] }, "repeated"],
} as const satisfies Schema;

export const DepotKeyRequest = {
    depot: [1, "uint32"],
    app: [2, "uint32"],
} as const satisfies Schema;

export const DepotKeyResponse = {
    result: [1, "int32"],
    key: [3, "bytes"],
} as const satisfies Schema;

export const ManifestCodeRequest = {
    app: [1, "uint32"],
    depot: [2, "uint32"],
    manifest: [3, "uint64"],
    branch: [4, "string"],
} as const satisfies Schema;

export const ManifestCodeResponse = { code: [1, "uint64"] } as const satisfies Schema;

/** The list of files of a depot. */
export const ManifestFiles = {
    files: [
        1,
        {
            name: [1, "string"],
            size: [2, "uint64"],
            sha: [5, "bytes"],
            chunks: [
                6,
                {
                    sha: [1, "bytes"],
                    offset: [3, "uint64"],
                    size: [4, "uint32"],
                    compressedSize: [5, "uint32"],
                },
                "repeated",
            ],
        },
        "repeated",
    ],
} as const satisfies Schema;

export const ManifestInfo = { encryptedNames: [4, "bool"] } as const satisfies Schema;
