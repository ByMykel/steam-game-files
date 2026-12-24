import { Vpk } from "./formats/vpk.ts";
import type { GameConfig } from "./games.ts";
import type { Steam } from "./steam/client.ts";

/** The files of a game, packed or loose. */
export interface Source {
    /** Changes when the content of the file changes. It doesn't download the file. */
    checksumOf(file: string): Promise<string>;
    read(file: string): Promise<Buffer>;
}

export async function openSource(steam: Steam, { folder, vpk }: GameConfig): Promise<Source> {
    if (!vpk) {
        return {
            checksumOf: file => steam.checksumOf(`${folder}/${file}`),
            read: file => steam.read(`${folder}/${file}`),
        };
    }

    const index = new Vpk(vpk, await steam.read(`${folder}/${vpk}`));
    return {
        checksumOf: async file => index.checksumOf(file),
        read: file => index.read(file, (archive, part) => steam.read(`${folder}/${archive}`, part)),
    };
}
