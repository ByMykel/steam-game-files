---
title: Introduction
description: Downloads files and images of Counter-Strike 2, Team Fortress 2 and Dota 2 from Steam.
---

> [!WARNING]
> This library is in early development, so expect breaking changes. The options, the names and the files it saves can change in any version.

You say the game and what you want from it. `steam-game-files` downloads it from Steam, without installing the game, and only again when it changes.

## What you can download {#what}

| | Function | Saved as |
| --- | --- | --- |
| [Files](files.html), like the items and the texts | `downloadFiles` | JSON, or as they are |
| [Images](images.html), like the icons of the items | `downloadImages` | PNG, or JPEG and SVG if that's what they were |

Both work with the three games:

```js index.ts
import { downloadFiles, downloadImages } from "steam-game-files";

await downloadFiles({
    game: "team-fortress",
    files: ["scripts/items/items_game.txt"],
});

await downloadImages({
    game: "team-fortress",
    images: ["materials/backpack/crafting"],
});
process.exit();
```

```txt Result
files/
├── items_game.json         the file, as JSON
├── files-checksums.json    to download only what changes
└── version.txt             the version of the game
images/
├── materials/backpack/crafting/
│   ├── pile_of_junk.png
│   └── ...
├── images-checksums.json
└── version.txt
```

## What it does for you {#what-it-does}

- Logs into Steam, and stops if you already have the last version
- Downloads only what changed, a few MB instead of the whole game
- Tries again when a download fails
- Checks that nothing is damaged
- Converts Valve's formats to JSON and PNG

## Who uses it {#who}

These repos track the files and the images of each game. The library has what they have in common, so each repo only says what it needs:

| Repo | What it downloads | Where it is in the game |
| --- | --- | --- |
| [counter-strike-file-tracker](https://bymykel.com/counter-strike-file-tracker/) | Items, and texts in 29 languages | Inside VPK archives |
| [team-fortress-file-tracker](https://bymykel.com/team-fortress-file-tracker/) | Items, texts and war paint names | Loose files |
| [dota-file-tracker](https://bymykel.com/dota-file-tracker/) | Items and texts | Inside VPK archives |
| [counter-strike-image-tracker](https://bymykel.com/counter-strike-image-tracker/) | Images of the items | Inside VPK archives |
| [dota-image-tracker](https://bymykel.com/dota-image-tracker/) | Images of the items | Inside VPK archives |

## Where to go next {#next}

- [Getting started](getting-started.html): a tracker from an empty folder
- [How it works](how-it-works.html): what happens in a run, step by step
- [Files](files.html) and [Images](images.html): everything you can set

## Working with LLMs {#llms}

Everything in these docs is also in [llms-full.txt](llms-full.txt), so you can give it to your agent.
