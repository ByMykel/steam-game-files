import type { ParseOptions } from "./formats/keyValues.ts";

export interface GameConfig {
    /** Id of the game on Steam. */
    app: number;
    /** Where to look for the files, in order. The version of the game is the one of the first depot. */
    depots: readonly [number, ...number[]];
    /** The paths of the files start from here. */
    folder: string;
    /** Index of the archives, for the games that have their files packed. */
    vpk?: string;
    /** Index of the archives that have the images. */
    imagesVpk: string;
    parse: ParseOptions;
}

export const GAMES = {
    "counter-strike": {
        app: 730,
        depots: [2347770],
        folder: "game/csgo",
        vpk: "pak01_dir.vpk",
        imagesVpk: "pak01_dir.vpk",
        // The JSON of this game has always been like this, and other projects read it
        parse: { legacy: true },
    },
    "team-fortress": {
        app: 440,
        // The files are in the first one. The other is in case Valve moves them
        depots: [441, 232251],
        folder: "tf",
        imagesVpk: "tf2_textures_dir.vpk",
        parse: { legacy: true },
    },
    dota: {
        app: 570,
        // The first one has pak01_dir.vpk, so its manifest changes in every update.
        // The numbered archives are split between the others
        depots: [373301, 381451, 381452, 381453, 381454, 381455],
        folder: "game/dota",
        vpk: "pak01_dir.vpk",
        imagesVpk: "pak01_dir.vpk",
        // A loot list can have several of these
        parse: {
            arrays: [
                "additional_drop",
                "escalating_chance_drop",
                "escalating_chance_drop_by_rarity",
            ],
        },
    },
} as const satisfies Record<string, GameConfig>;

export type Game = keyof typeof GAMES;

export function getGame(game: Game): GameConfig {
    if (!Object.hasOwn(GAMES, game)) {
        throw new Error(`game has to be one of these: ${Object.keys(GAMES).join(", ")}`);
    }
    return GAMES[game];
}
