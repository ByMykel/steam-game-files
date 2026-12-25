<div align="center">

<img src="https://bymykel.com/steam-game-files/favicon.svg" alt="" width="112" height="112">

# steam-game-files

Get the files and images of Counter-Strike 2, Team Fortress 2 and Dota 2 from Steam, without installing the games.

[Docs](https://bymykel.com/steam-game-files/) · [Getting started](https://bymykel.com/steam-game-files/getting-started.html) · [Files](https://bymykel.com/steam-game-files/files.html) · [Images](https://bymykel.com/steam-game-files/images.html) · [For your LLM](https://bymykel.com/steam-game-files/llms-full.txt) · [Report an issue](https://github.com/ByMykel/steam-game-files/issues)

</div>

> [!WARNING]
> This library is in early development, so expect breaking changes. The options, the names and the files it saves can change in any version.

- **Small downloads.** It gets only the parts of the game that have your files. For Counter-Strike 2, that's 37 MB instead of 598 MB
- **Only what changed.** When the game has a new version, it skips the files that are the same
- **Files as JSON.** It converts Valve's [KeyValues](https://developer.valvesoftware.com/wiki/KeyValues) format, saves the files as they are, or both
- **Images as PNG.** It converts the ones of the three games, like the icons of the items

## Install

```
npm install steam-game-files
```

It needs [Node.js](https://nodejs.org) 22.18 or later.

## Use it

Say the game, and the files or images you want:

```js
import { downloadFiles, downloadImages } from "steam-game-files";

await downloadFiles({
    game: "team-fortress",
    files: ["scripts/items/items_game.txt", "resource/tf_english.txt"],
});

await downloadImages({
    game: "team-fortress",
    images: ["materials/backpack/crafting"],
});
```

Set `STEAM_USERNAME` and `STEAM_PASSWORD` to a Steam account that has the game and doesn't use Steam Guard, and run it. Use an account only for this, not your own.

```
files/
├── items_game.json
├── tf_english.json
├── files-checksums.json    to download only what changes
└── version.txt             the version of the game
images/
├── materials/backpack/crafting/pile_of_junk.png
├── ...
├── images-checksums.json
└── version.txt
```

`game` can be `"counter-strike"`, `"team-fortress"` or `"dota"`. The pages of [files](https://bymykel.com/steam-game-files/files.html) and [images](https://bymykel.com/steam-game-files/images.html) have all the options.

## Who uses it

- [counter-strike-file-tracker](https://github.com/ByMykel/counter-strike-file-tracker)
- [team-fortress-file-tracker](https://github.com/ByMykel/team-fortress-file-tracker)
- [dota-file-tracker](https://github.com/ByMykel/dota-file-tracker)
- [counter-strike-image-tracker](https://github.com/ByMykel/counter-strike-image-tracker)
- [dota-image-tracker](https://github.com/ByMykel/dota-image-tracker)

## Credits

Steam doesn't document how to log in or download its files. This library can do it thanks to [steam-user](https://github.com/DoctorMcKay/node-steam-user) and [steam-session](https://github.com/DoctorMcKay/node-steam-session), by [DoctorMcKay](https://github.com/DoctorMcKay).

Both do a lot more than logging in and downloading files, which is all we need here. So we wrote our own small version of that part, instead of adding bigger dependencies.

## License

[MIT](LICENSE). Not affiliated with Valve.
