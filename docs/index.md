---
title: Introduction
description: Downloads files of Counter-Strike 2, Team Fortress 2 and Dota 2 from Steam.
---

> [!WARNING]
> This library is in early development, so expect breaking changes. The options, the names and the files it saves can change in any version.

You say the game and the files you want. `steam-game-files` downloads them when the game has a new version, and saves them as JSON, as they are, or both:

```js index.ts
import { downloadFiles } from "steam-game-files";

await downloadFiles({
    game: "team-fortress",
    files: ["scripts/items/items_game.txt"],
});
process.exit();
```

```txt Result
files/
├── items_game.json    the file, as JSON
├── checksums.json     to download only what changes
└── version.txt        the version of the game
```

## What it does for you {#what-it-does}

- Logs into Steam, and stops if you already have the last version
- Downloads only the files that changed, a few MB instead of the whole game
- Tries again when a download fails
- Checks that the files aren't damaged
- Converts Valve's text format to JSON, if you want it

## Who uses it {#who}

Three repos do the same job, each one for its game. The library has what they have in common, so each repo only says its files:

| Repo | Files | Where they are in the game |
| --- | --- | --- |
| [counter-strike-file-tracker](https://bymykel.com/counter-strike-file-tracker/) | Items, and texts in 29 languages | Inside VPK archives |
| [team-fortress-file-tracker](https://bymykel.com/team-fortress-file-tracker/) | Items, texts and war paint names | Loose files |
| [dota-file-tracker](https://bymykel.com/dota-file-tracker/) | Items and texts | Inside VPK archives |

## Where to go next {#next}

- [Getting started](getting-started.html): a tracker from an empty folder
- [How it works](how-it-works.html): what happens in a run, step by step
- [Options](options.html): everything you can set

## Working with LLMs {#llms}

Everything in these docs is also in [llms-full.txt](llms-full.txt), so you can give it to your agent.
