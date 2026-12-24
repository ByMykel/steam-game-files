---
title: The code
description: What each file does, and how it's tested.
---

## Folders {#folders}

```txt steam-game-files
src/
├── index.ts               what the library exports
├── downloadFiles.ts       runs all the steps in order
├── source.ts              reads the files of a game, packed or loose
├── checksums.ts           knows which files changed
├── options.ts             the options, and the names of the saved files
├── games.ts               where each game has its files
├── steam/
│   ├── client.ts          login, versions and downloads
│   └── steam-user.d.ts    types of the steam-user library
└── formats/
    ├── keyValues.ts       Valve's text to an object
    └── vpk.ts             reads the archives
test/                      same folders, one test per file
├── installedGames.test.ts reads the games you have installed
└── helpers.ts
```

Start with `downloadFiles.ts`. It's short, and it follows [the steps](how-it-works.html#steps).

Each folder does one thing. `formats` doesn't know about Steam, and `steam` doesn't know what the files have inside. Only `downloadFiles.ts` and `source.ts` use both.

## Building it {#build}

The code is TypeScript, and `npm run build` turns it into JavaScript in `dist`. That's needed because Node runs TypeScript files directly, but not the ones of an installed package. npm does it by itself when you install it from GitHub.

## Tests {#tests}

```sh Terminal
npm test
```

They don't connect to Steam. A fake one gives the files, and also fails in different ways: wrong password, lost connection, damaged or missing files.

To also read every text file of the games you have installed, set `STEAM_LIBRARY` to your `steamapps/common` folder.
