---
title: How it works
description: What happens in a run, step by step.
---

## The steps {#steps}

1. **Checks the options.** If they can't work, it stops before the login
2. **Logs into Steam** with the account
3. **Looks at the version.** If it's the same as in the last run and no file is missing, it stops here. This is how most runs end
4. **Looks for changes.** It compares the checksum of each file with the ones of the last run
5. **Downloads and saves** only the files that changed, as JSON, as they are, or both
6. **Saves the version and the checksums**, the last thing
7. **Logs off**, also when something failed

The order matters. If a run fails halfway, the version isn't saved, so the next run does everything again.

## Only what changed {#changes}

Many updates of a game don't change your files, or change only some. Steam and the VPK index have a checksum of each file, a short text that changes when the content does. So the library knows what changed before it downloads anything big.

The checksums of the last run are in `files-checksums.json`, next to your files.

> [!IMPORTANT]
> Commit `files-checksums.json` with your files. Without it, every new version downloads everything again.

A file that didn't change is also downloaded if:

- It isn't in the folder
- `indent` is different
- There is a new version of this library, as its JSON could be different

## Some Steam words {#words}

| Word | What it is |
| --- | --- |
| App | A game. Counter-Strike 2 is `730`, Team Fortress 2 is `440` and Dota 2 is `570` |
| Depot | A group of files of the game. A game has several |
| Manifest | The list of files of a depot in one version |
| Manifest id | The number of that version. It changes with every update, so it's how a new version is found |

## The three games {#games}

The library already knows where each game has its files, so you only say its name:

| Game | App | Depots | Files |
| --- | --- | --- | --- |
| `counter-strike` | `730` | 1 | In VPK archives |
| `team-fortress` | `440` | 2 | Loose |
| `dota` | `570` | 6 | In VPK archives |

This is all in `src/games.ts`. Other games aren't supported.

## Finding a file inside the game {#vpk}

Counter-Strike 2 and Dota 2 don't have loose files. They're packed in hundreds of VPK archives, and one of them is the index:

```txt game/csgo
pak01_dir.vpk   the index
pak01_000.vpk
pak01_001.vpk
...
```

The index says in which archive each file is, where it starts and how long it is:

```txt pak01_dir.vpk
scripts/items/items_game.txt   →   archive 546, from byte 51807648, 8836960 bytes
```

So it downloads the index first, and then only [the parts of the archives](#chunks) with the files that changed.

Each file has a checksum in the index. If what comes out of the archive doesn't match, the file is damaged and the run stops.

In Team Fortress 2 the item files are loose, so there is no index, and they're downloaded one by one. Its images are packed, and their index is `tf2_textures_dir.vpk`.

## Only a part of each archive {#chunks}

Steam splits every file into chunks of around 1 MB, and each one can be downloaded alone. The manifest says where each chunk goes. The library knows where your file is inside the archive, so it only downloads the chunks that have a part of it:

```txt pak01_546.vpk
78 chunks, 72 MB   →   12 chunks for items_game.txt
```

Files that are together can share a chunk, so the last ones are kept and aren't downloaded twice.

Chunks are also compressed. This is what the trackers download when all their files change:

| Game | Whole archives | Only the chunks |
| --- | --- | --- |
| Counter-Strike 2, 30 files | 598 MB | 37 MB |
| Dota 2, 3 files | 172 MB | 15 MB |

The index is included. At the end, each run says how much it downloaded.

## Images {#images}

[`downloadImages`](images.html) follows the same steps, and converts each image when it's downloaded. Inside the game they're textures, `.vtex_c` in Counter-Strike 2 and Dota 2 and `.vtf` in Team Fortress 2, saved in different ways:

| In the game | What it does |
| --- | --- |
| A PNG or a JPEG | Saves it as it is |
| Pixels in BGRA | Changes the order of the colors and creates a PNG |
| Blocks in DXT1 or DXT5 | Decodes them and creates a PNG |
| An SVG (`.vsvg_c`) | Saves its text |

The big ones are also compressed with LZ4. If a texture has the same image in several sizes, it saves the biggest one.

## When a download fails {#retries}

It tries each chunk five times, and waits longer after each failure: 2, 8, 32 and 128 seconds. If the fifth one fails too, the run stops with an error.
