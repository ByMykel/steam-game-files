---
title: Errors
description: What each error means and how to fix it.
---

Any error stops the run without saving the version, so you can fix it and run it again.

## Options {#options}

| Error | What to do |
| --- | --- |
| `Set STEAM_USERNAME and STEAM_PASSWORD` | One of the two variables is empty |
| `game has to be one of these: ...` | The game isn't supported, or its name is wrong |
| `files is empty` | Add at least one file |
| `save has to be a list with some of these: ...` | `save` is empty, or has something else |
| `Two files would be saved as x.json` | Two files have the same name, or one is repeated |
| `images is empty` | Add at least one folder or image |

## Steam {#steam}

| Error | What to do |
| --- | --- |
| `Login: InvalidPassword` | Check the username and the password. In a terminal, a `$` or a quote inside it can change it |
| `Login: the account asks for a Steam Guard code...` | Use an account without Steam Guard |
| `Login: RateLimitExceeded`, `Login: AccountLoginDeniedThrottle` | Too many logins. Wait some time before you run it again |
| `Depot 1: Steam doesn't give access to its files`, `Key of the depot 1: AccessDenied` | The account doesn't have the game. |
| `x isn't in the depots 1, 2` | Check the path. If it's right, Valve moved the file |
| `App 1: Steam has no data of the app 1`, `The depot 1 has no public version` | Valve changed something in the game. The library needs an update |
| `x: ...` after five tries | The download failed. It's usually Steam, so run it again later |

## Files {#files}

| Error | What to do |
| --- | --- |
| `x isn't in pak01_dir.vpk` | The path is wrong, or the game doesn't have that file anymore |
| `x is damaged, its CRC is different` | The archive didn't download well, run it again |
| `x isn't a VPK of version 2` | Valve changed the format of the archives. The library needs an update |
| `x has no images` | The path of the folder is wrong. A single image needs its extension, like `tag.png` |
| `x: Unknown texture format 1` | That image has a format that isn't supported. The images of the items don't have this problem |
| `x: The texture is cut`, `x: The LZ4 data is damaged`, `x: It isn't a VTF` | Valve changed the format of the textures. The library needs an update |
| `KeyValues: ... on line 1` | The file isn't in Valve's text format, or it's cut. Use `save: ["original"]` for other files |
