---
title: Files
description: How to download the data and the texts of a game with downloadFiles.
---

## downloadFiles {#download-files}

It saves any file of the game, as JSON or as it is. The [images](images.html) have their own function.

```js index.ts
import { downloadFiles } from "steam-game-files";

await downloadFiles({
    game: "dota",
    files: ["scripts/items/items_game.txt"],
    save: ["json", "original"],
    output: "static",
    indent: 4,
});
process.exit();
```

## Options {#options}

| Option | Default | What it is |
| --- | --- | --- |
| `game` | Required | `"counter-strike"`, `"team-fortress"` or `"dota"` |
| `files` | Required | Paths of the files inside the game |
| `save` | `["json"]` | [How to save them](#save) |
| `output` | `"files"` | Folder for the files. It's created if it doesn't exist |
| `versionFile` | `"version.txt"` | File in that folder with the version of the game |
| `checksumsFile` | `"files-checksums.json"` | File in that folder to know [what changed](how-it-works.html#changes) |
| `indent` | One line | Spaces of the JSON |

## Which files {#which}

The path starts from a folder of the game, or from inside its archives:

| Game | The path starts in | Example |
| --- | --- | --- |
| `counter-strike` | The archives in `game/csgo` | `resource/csgo_english.txt` |
| `team-fortress` | The folder `tf` | `resource/tf_english.txt` |
| `dota` | The archives in `game/dota` | `resource/localization/dota_english.txt` |

Use `/`, also on Windows. Upper and lower case have to match.

Every file goes to the same folder, with the name it has in the game. Two files that would have the same name are an error.

## How to save them {#save}

| `save` | Result |
| --- | --- |
| `["json"]` | `items_game.json`, [converted from KeyValues](json.html) |
| `["original"]` | `items_game.txt`, exactly as it is in the game |
| `["json", "original"]` | Both |

`"json"` only works with files in Valve's KeyValues format. `"original"` works with any file.

## When it downloads {#when}

When the game has a new version, it downloads [the files that changed](how-it-works.html#changes). It also downloads the ones that aren't in the folder. So if you add a file to the list, the next run gets it without waiting for an update.

## What it returns {#result}

```js index.ts
const { version, updated } = await downloadFiles({ /* ... */ });
```

| Value | What it is |
| --- | --- |
| `version` | Version of the game. It's the manifest id, a number that changes with every update |
| `updated` | `true` if the game has a new version or there were files missing. Your files can still be the same |
