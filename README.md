<div align="center">

# steam-game-files

Get the files of Counter-Strike 2, Team Fortress 2 and Dota 2 from Steam, without installing the games.

[Docs](https://bymykel.com/steam-game-files/) · [Getting started](https://bymykel.com/steam-game-files/getting-started.html) · [Options](https://bymykel.com/steam-game-files/options.html) · [For your LLM](https://bymykel.com/steam-game-files/llms-full.txt) · [Report an issue](https://github.com/ByMykel/steam-game-files/issues)

</div>

> [!WARNING]
> This library is in early development, so expect breaking changes. The options, the names and the files it saves can change in any version.

- **Small downloads.** It gets only the parts of the game that have your files. For Counter-Strike 2, that's 37 MB instead of 598 MB
- **Only what changed.** When the game has a new version, it skips the files that are the same
- **JSON or original.** It converts Valve's [KeyValues](https://developer.valvesoftware.com/wiki/KeyValues) format to JSON, saves the files as they are, or both

## Install

```
npm install github:ByMykel/steam-game-files
```

It needs [Node.js](https://nodejs.org) 22.18 or later.

## Use it

Say the game and the files you want:

```js
import { downloadFiles } from "steam-game-files";

await downloadFiles({
    game: "team-fortress",
    files: ["scripts/items/items_game.txt", "resource/tf_english.txt"],
});
process.exit();
```

Set `STEAM_USERNAME` and `STEAM_PASSWORD` to a Steam account that has the game, and run it. Use an account only for this, not your own.

```
files/
├── items_game.json
├── tf_english.json
├── checksums.json    to download only what changes
└── version.txt       the version of the game
```

`game` can be `"counter-strike"`, `"team-fortress"` or `"dota"`. The [options](https://bymykel.com/steam-game-files/options.html) page has the rest.

## Who uses it

- [counter-strike-file-tracker](https://github.com/ByMykel/counter-strike-file-tracker)
- [team-fortress-file-tracker](https://github.com/ByMykel/team-fortress-file-tracker)
- [dota-file-tracker](https://github.com/ByMykel/dota-file-tracker)

## License

[MIT](LICENSE). Not affiliated with Valve.
