---
title: From KeyValues to JSON
description: How Valve's format is converted, and what changes in each game.
---

Valve's files are in a format called [KeyValues](https://developer.valvesoftware.com/wiki/KeyValues). It's similar to JSON, without colons or commas:

```txt items_game.txt
"4041"
{
    "name"         "Taunt: Beautiful Snowangel"
    "item_rarity"  "rare"
}
```

```json items_game.json
{
    "4041": {
        "name": "Taunt: Beautiful Snowangel",
        "item_rarity": "rare"
    }
}
```

Comments are left out.

## Repeated sections {#repeated}

A file can have the same section several times. JSON can't, so the parts are merged into one:

```txt items_game.txt
"items" { "1" { "name" "Deagle" } }
"items" { "2" { "name" "Elite" } }
```

```json items_game.json
{ "items": { "1": { "name": "Deagle" }, "2": { "name": "Elite" } } }
```

With repeated values, the last one stays.

In Dota 2, a treasure can have several bonus drops with the same key. Merging them would mix one with another, so `additional_drop`, `escalating_chance_drop` and `escalating_chance_drop_by_rarity` are always an array:

```json items_game.json
{ "additional_drop": [{ "chance": "1" }, { "chance": "5" }] }
```

## Differences between games {#games}

The trackers of these games already had their own format before this library, and other projects read those files. It's kept as it was:

| In the game | Dota 2 | Counter-Strike 2 and Team Fortress 2 |
| --- | --- | --- |
| `"1.50"` | `"1.50"` | `1.5` |
| `"007"` | `"007"` | `7` |
| `"true"` | `"true"` | `true` |
| `"one\ntwo"` | A real line break | `\n`, as two characters |

> [!TIP]
> If you need the exact text of the game, save the [original](options.html#save) too.
