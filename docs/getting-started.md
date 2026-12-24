---
title: Getting started
description: From an empty folder to the files of a game.
---

You need [Node.js](https://nodejs.org) 22.18 or later, which runs TypeScript without a build, and a Steam account that has the game.

> [!WARNING]
> Use a Steam account only for this, not your own. Its password goes in the settings of your project.

## 1. Install it {#install}

```sh Terminal
npm install github:ByMykel/steam-game-files
```

Your `package.json` also needs `"type": "module"`.

## 2. Say what you want {#options}

```js index.ts
import { downloadFiles } from "steam-game-files";

await downloadFiles({
    game: "team-fortress",
    files: [
        "scripts/items/items_game.txt",
        "resource/tf_english.txt",
    ],
});
process.exit();
```

> [!IMPORTANT]
> Don't forget `process.exit()`. It closes what the Steam connection leaves open.

This gets [files](files.html). To get the [images](images.html) of the items, use `downloadImages`. The rest of this page is the same for both.

## 3. Run it {#run}

The account goes in two environment variables, never in the code:

| Variable | Value |
| --- | --- |
| `STEAM_USERNAME` | Name of the account |
| `STEAM_PASSWORD` | Its password |

```sh Terminal
node index.ts
```

```txt Output
Latest version: 5519848272713358729
2 of 2 files to download
Downloading scripts/items/items_game.txt
Saved items_game.json
Downloading resource/tf_english.txt
Saved tf_english.json
0.9 MB downloaded
```

The files are in the `files` folder. If you run it again, it says `Already downloaded` and stops, until the game has a new version.

## 4. Run it on its own {#workflow}

With GitHub Actions, a workflow can look for new versions and commit the files. The important part is this:

```yml .github/workflows/update.yml
- name: Download game files
  run: node index.ts
  env:
    STEAM_USERNAME: ${{ secrets.USERNAME }}
    STEAM_PASSWORD: ${{ secrets.PASSWORD }}
```

Any of the [three trackers](index.html#who) is a complete example.
