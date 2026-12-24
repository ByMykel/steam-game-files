---
title: Images
description: How to download the images of a game with downloadImages.
---

## downloadImages {#download-images}

The images of these games are compiled, so they can't be opened as they are. `downloadImages` converts them back, so you get normal images:

```js index.ts
import { downloadImages } from "steam-game-files";

await downloadImages({
    game: "counter-strike",
    images: ["panorama/images/econ/tools"],
});
process.exit();
```

```txt Result
images/
├── panorama/images/econ/tools/
│   ├── tag.png
│   └── ...
├── images-checksums.json    to save only what changes
└── version.txt              the version of the game
```

It uses the same account as `downloadFiles`.

## Options {#options}

| Option | Default | What it is |
| --- | --- | --- |
| `game` | Required | `"counter-strike"`, `"team-fortress"` or `"dota"` |
| `images` | Required | [Folders or images](#which) of the game |
| `output` | `"images"` | Folder for the images. It's created if it doesn't exist |
| `ignore` | None | [Folders or images](#ignore) to leave out |
| `versionFile` | `"version.txt"` | File in that folder with the version of the game |
| `checksumsFile` | `"images-checksums.json"` | File in that folder to know [what changed](#when) |

You can use the same `output` as in `downloadFiles`. Each one has its own checksums, and the version is the same for both.

## Which images {#which}

You can mix folders and images:

```js index.ts
images: [
    "panorama/images/econ/stickers",
    "panorama/images/econ/tools/tag.png",
],
```

A folder includes the ones inside it, and a `*` is any text. This is where each game has the images of its items:

| Game | Folder |
| --- | --- |
| `counter-strike` | `panorama/images/econ` |
| `team-fortress` | `materials/backpack` |
| `dota` | `panorama/images/econ` |

The path of each one is in its `image_inventory`, in `items_game.txt`:

```txt From the item to its image
Counter-Strike 2, Dota 2   econ/tools/tag           →   panorama/images/econ/tools/tag.png
Team Fortress 2            backpack/crafting/null   →   materials/backpack/crafting/null.png
```

In Team Fortress 2 they have 128x128 pixels, and there is a bigger one with 512x512 that ends in `_large.png`.

> [!WARNING]
> `panorama/images/econ` has almost 35,000 images in Counter-Strike 2, around 6.7 GB. Ask only for the folders you need.

## Images you don't want {#ignore}

A folder can have images that you don't use. The ones in `ignore` aren't downloaded:

```js index.ts
images: ["panorama/images/econ/weapon_cases"],
ignore: [
    "*_small.png",
    "panorama/images/econ/weapon_cases/crate_community_default.png",
],
```

It works like `images`, with folders, images and `*`.

## Formats {#formats}

Almost all of them are saved as PNG. The others keep the format they had before Valve compiled them:

| The image was | It's saved as |
| --- | --- |
| `tag.png` | `tag.png` |
| `set.svg` | `set.svg` |
| `photo.jpg` | `photo.jpg`, or `photo.jpg.png` if Valve converted it |
| `icon.psd`, `icon.tga` | `icon.psd.png`, `icon.tga.png` |

In `images` you use the name on the left. `changed` has the one on the right.

## When it saves them {#when}

The first run saves all of them. After that, when the game has a new version, it saves only the new images and the ones that changed. To know which ones, it compares them with `images-checksums.json`.

> [!IMPORTANT]
> Commit `images-checksums.json` with your images. Without it, the next version downloads all of them again.

It doesn't look at the images in the folder. If you delete one, for example because you already have it somewhere else, it only comes back when it changes in the game. To get everything again, delete `images-checksums.json`.

If you change `images` or `ignore`, the next run looks for what's missing without waiting for a new version. That's what `options` is for in `images-checksums.json`: a code that changes when they do.

Images that Valve removes from the game stay in your folder.

## What it returns {#result}

```js index.ts
const { version, updated, changed, missing } = await downloadImages({ /* ... */ });
```

| Value | What it is |
| --- | --- |
| `version` | Version of the game, the same as in `downloadFiles` |
| `updated` | `true` if the game has a new version, or you asked for images that weren't in the last run |
| `changed` | Paths of the images it has saved in this run, new or changed |
| `missing` | Images you asked for that the game doesn't have |

An image that doesn't exist isn't an error, as some items have the path of one that Valve never added. A folder without images is.
