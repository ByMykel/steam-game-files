---
title: The code
description: What each file does, and how it's tested.
---

## Folders {#folders}

```txt steam-game-files
src/
├── index.ts               what the library exports
├── downloadFiles.ts       runs all the steps in order
├── downloadImages.ts      the same, for the images
├── source.ts              reads the files of a game, packed or loose
├── checksums.ts           knows which files changed
├── options.ts             the options, and the names of the saved files
├── games.ts               where each game has its files
├── steam/
│   ├── client.ts          reads files or parts of them, and tries again when it fails
│   ├── session.ts         keeps the login, and logs in again if it's lost
│   ├── login.ts           from the username and password to a connection
│   ├── connection.ts      sends messages to Steam and waits for the answers
│   ├── apps.ts            what Steam knows about a game, like its versions
│   ├── content.ts         downloads the lists of files and the chunks
│   ├── manifest.ts        reads the list of files of a depot
│   ├── decrypt.ts         decrypts the chunks
│   ├── messages.ts        the messages of Steam, with their fields
│   ├── protobuf.ts        the format of those messages
│   └── errors.ts          which errors can work if it tries again
└── formats/
    ├── keyValues.ts       Valve's text to an object
    ├── vpk.ts             reads the archives
    ├── image.ts           names of the images, and which format they have
    ├── vtex.ts            textures of Counter-Strike 2 and Dota 2
    ├── vtf.ts             textures of Team Fortress 2
    ├── dxt.ts             decodes the pixels of both
    ├── resource.ts        finds the data in a file of Source 2
    ├── lz4.ts             decompresses the big textures
    ├── compressed.ts      finds how a chunk is compressed
    ├── lzma.ts            decompresses most of the chunks
    ├── png.ts             writes a PNG
    └── jpeg.ts            knows if it's a JPEG
test/                      same folders, one test per file
├── installedGames.test.ts reads the games you have installed
└── helpers.ts
```

The library has no dependencies. Start with `downloadFiles.ts`. It's short, and it follows [the steps](how-it-works.html#steps).

Each folder does one thing. `formats` doesn't know about Steam, and `steam` doesn't know what the files have inside. Only `downloadFiles.ts`, `downloadImages.ts` and `source.ts` use both.

## Building it {#build}

The code is TypeScript, and `npm run build` turns it into JavaScript in `dist`. That's needed because Node runs TypeScript files directly, but not the ones of an installed package. npm does it by itself before it publishes a version.

## Tests {#tests}

```sh Terminal
npm test
```

They don't connect to Steam. A fake one gives the files, and also fails in different ways: wrong password, lost connection, damaged or missing files.

To also read every text file and some images of the games you have installed, set `STEAM_LIBRARY` to your `steamapps/common` folder.

## Credits {#credits}

Steam doesn't document how to log in or download its files. This library can do it thanks to [steam-user](https://github.com/DoctorMcKay/node-steam-user) and [steam-session](https://github.com/DoctorMcKay/node-steam-session), by [DoctorMcKay](https://github.com/DoctorMcKay).

Both do a lot more than logging in and downloading files, which is all we need here. So we wrote our own small version of that part, instead of adding bigger dependencies.
