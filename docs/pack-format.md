# Pack format, version 1

A remaster is a zip with a `pack.json` and its pictures and music. The Studio writes it for you; this page is for people who want to build their own tools. `checkPack` in `app/hd/pack.js` is the exact definition.

A pack only changes what you see and hear. It can't contain scripts, and it never contains original graphics: the game's art is recognised by fingerprints.

```json
{
  "format": 1,
  "id": "my-game-my-remaster", "name": "My remaster", "version": "1.0.0",
  "game": "MY GAME", "author": "Me", "licence": "CC BY 4.0", "style": "Faithful", "credits": "",
  "scale": 4,
  "coverage": 42,
  "roms": [{ "label": "Europe, Rev A", "sha256": "64 hex digits" }],
  "objects": [], "scenes": [], "tiles": {}, "music": []
}
```

- **scale**: how many HD pixels stand for one game pixel, 1 to 8.
- **roms**: the versions it was made for. The hash is taken after bringing the dump to one layout (no header, not interleaved, not byte-swapped). On another revision the art still works, but rules that read memory are off.
- **area** (optional): the parts of the screen that the game uses, up to 8. See [below](#area).
- **cpu** (optional): how fast the main processor of the console runs in HD and Compare, from 1.1 to 2 in steps of 0.1. For games that slow down when a lot goes on. Without it, or with Less slowdown switched off by the player, the game runs as on the console. Classic always does. Only on the exact ROMs in `roms`, and only when this remaster is the first one that is on. See [how it works](how-it-works.md#slowdown).
- Files live in `img/` (PNG or WebP) and `music/` (OGG, MP3, M4A or WAV).

## area

```json
"area": [
  { "of": [320, 224], "show": [0, 0, 320, 200] },
  { "of": [320, 224], "show": [0, 12, 320, 200] }
]
```

For games that leave part of the screen empty. **of** is the size of the picture that this is about, and **show** the part that is used: x, y, width and height, in game pixels. The player takes the area whose outside is empty (one colour). When the game draws outside of all of them, the whole picture is shown, fitted into the same frame. With `"always": true` an area also stays then, for games that leave rubbish at an edge. The pixels keep their shape, so a lower area gives a wider screen. It counts for Classic and Compare as well while the remaster is on, and only for the exact ROMs in `roms`.

## objects

```json
{
  "id": "hero", "name": "Hero",
  "frames": [{
    "pieces": [["a91f0c2be4417d05", 4, 4, 0, 0, 0]],
    "size": [48, 48], "at": [-8, -8],
    "colors": [null, "a02233", "..."],
    "hd": [["img/hero.webp", 0, 0, 256, 256]],
    "ticks": 6, "loop": false
  }]
}
```

- **pieces**: the hardware sprites that make up this frame: fingerprint, width and height in tiles, x and y in the frame, flips (1 horizontal, 2 vertical). All must be present, except those that would be off the screen. Mirrored frames are recognised by themselves.
- **size**: of the original frame, in game pixels. **at**: where the top left of the HD picture goes. Negative values give room for glow and flowing hair.
- **colors**: the 16 palette colours the art was made for, `null` when unused. When the game fades, flashes or tints the palette, the same change is applied to the HD art. Two frames with the same pieces and other colors are variants; the nearest one is used.
- **hd**: one or more pictures: file, x, y, width, height. Several are spread over **ticks** game frames. If the game moves on earlier, the picture does too. With **loop** they repeat.

## effects

Particles that go with a sprite: they are drawn by the player and need no pictures.

```json
{ "object": ["fireball 1-4", "flash"], "effect": "explosion", "size": 1.2, "time": 50, "colors": ["fff6cf", "ff9126", "6d1d0b"], "hide": true }
```

- **object**: the id of an object, or a list. `"hero 1-4"` means its first four frames, `"hero 3"` only the third. Everything in one list counts as one event, so a flash that turns into a fireball gives a single explosion.
- **effect**: `explosion`, `trail`, `flame` or `glow`.
- **on**, for an explosion: `appear` (when the sprite shows up, the default) or `gone` (when it disappears, but not when it leaves the screen).
- **size**: 1 is about as large as the sprite. **time**: how long it lasts, in game frames. For a glow, how fast it pulses. **strength**: how bright a glow is, 0 to 2.
- **angle**, for a trail: which way it always leaves the sprite. For an engine, use a flame. 0 is up, 90 right, 180 down. Without it, the trail goes against the direction of flight. With `"smoke": false` it is only a flame. **rough**, for a trail: 1 is a wild fire (the default), 0 an even streak of light, which suits small things such as bullets. Below 1, a trail is drawn along the way the thing went, so it is as bright in every frame, also when the game moves things only now and then. **square**, for a trail: 0 is a drop with a round head and a pointed tail (the default), 1 a bar with a flat head that stays as wide as it is, for laser beams.
- **stage**, for a trail: with `"stage": true` the trail stays in the stage. When the player makes the stage scroll, shot and trail move as one. That is right for most shots of enemies, which the game moves along with the stage. Leave it out for shots that fly the same way on the screen however the stage moves, such as most shots of the player.
- For a **flame**: **angle** (0 up, 90 right, 180 down; 180 without it) is the way it goes on the picture as it is in `pieces`. When the game flips the sprite, the flame is flipped along. **long** and **wide** are its size in pixels of the game, **rough** how much it flickers (0 to 1, 0.5 without it), and **bend** how much it leans back when its object moves (0 to 1, 0.15 without it; 0 is stiff). A trail stays behind in the air, a flame stays on its object. With `"fill": true` it is as long as the sprite, plus **long**, and starts at the back edge of it: for a flamethrower that the game builds from pieces.
- **x** and **y**: move the effect, in pixels of the game. Without them it comes from the middle of what is drawn in the sprite, or from `"center": [x, y]` of its frame, for the few that need another point. To the right and down are positive, and a flipped sprite flips them too.
- **colors**: hot, middle and cool. **hide**: don't show the sprite itself.

An object that is only there for its effect needs no `hd` in its frames: the game's own sprite stays, or the art of a remaster further down when several are in use. Effects are drawn on the layer of their sprite, so scenery in front stays in front. They follow the frame counter of the game, so they stop when the game does. When there are more than the device can take, the oldest go first.

## atmosphere

What surrounds the game in a stage: drawn by the player between the layers of the game, only in HD, without pictures.

```json
{
  "name": "Stage 5",
  "when": [{ "ram": "096F", "value": 5 }, { "ram": "7E64", "value": 0 }],
  "sky": { "colors": ["401a6a", "16406e", "6a5aff"], "stars": 0.4, "speed": 2 },
  "fog": { "color": "6a5a9a", "strength": 0.5, "front": 0.3, "rise": 0.9 },
  "storm": {}, "shadow": {}
}
```

A list. The player takes the first one whose **when** fits (written as for [music](#music)); without `when` it always fits. All conditions in it have to be true, so a second one can leave out a shop. **free** keeps lines clean: `[top, bottom]`. The window layer, where games draw their status panel, stays clean by itself. Every part is optional, and `{}` means: with the usual settings.

| Part | What it does | Settings |
|---|---|---|
| `sky` | Clouds and stars where the game leaves its background black | `colors` (first, second, where they meet), `strength` 0 to 2, `stars` 0 to 1.3, `speed` |
| `planet` | Passes by behind everything | `colors` (colour, bands), `size`, `x`, `y` in pixels of the game, `speed` |
| `fog` | Between the far layer and the near one | `color`, `strength` 0 to 1.5, `front` (how much of it is also in front) 0 to 1, `speed`, `rise` (0 down, 0.5 sideways, 1 up) |
| `beams` | Light from above | `color`, `strength` 0 to 2, `from` (x of where they come from), `speed` |
| `specks` | Small things in the air, behind the sprites | `kind`: `spores`, `fireflies`, `embers`, `dust` or `bubbles`; `color`, `strength`, `size`, `speed` |
| `storm` | Lightning behind the far layer | `color`, `strength`, `every` (seconds, on average, 1 or more), `lit` 0 to 3 (how much it lights up the far layer) |
| `sun` | Rises behind the planet when there is one, and lights the far layer around it | `color`, `strength` 0 to 2; `x`, `y` without a planet |
| `meteors` | Faint ones, behind everything | `color`, `strength` 0 to 2, `every` (seconds, on average) |
| `lava` | Glowing streams where the background is black, and light from below on the layers | `colors` (colour, hottest), `strength` 0 to 2, `speed` |
| `sway` | The far layer moves gently, as in water. The near layer never does: players have to see where it is | `strength` 0 to 3, `speed` |
| `pulse` | Waves of light run through the far layer | `color`, `strength` 0 to 2, `every` (pixels from one to the next, 60 to 500), `speed` |
| `glow`, `glow2` | All places in one colour shine by themselves | `of` (that colour, in its brightest shade), `near` 0.02 to 1.5 (how different a colour may be), `on`: `scenery` (near layer), `background` (far layer) or `both`; `color` of the light, `strength` 0 to 3, `beat` 0 to 1 (gets dim and bright), `speed` |
| `wormhole` | A hole to another sky. It bends the stars and the far layer around it, and nothing of the far layer is in front of it | `colors` (sky behind it, its second colour, light around it), `strength` 0 to 1.5, `x`, `y`, `size` in pixels of the game, `speed` |
| `waves` | Waves of time: everything that drifts slows down and breaks loose, and a ring runs out from the wormhole, or the middle. Behind it the background is in another age: the first colour, then the second, then as it was | `colors` (two ages), `strength` 0 to 1.5, `every` (seconds, 5 or more), `front` 0 to 1.5 (how much the ring moves ships and walls too, only in the picture) |
| `echo` | Whatever moves leaves three ghosts of where it was. Shots and particles don't, so that nobody has to avoid a ghost | `color`, `strength` 0 to 1.5, `length` (pictures of the game from one to the next, 2 to 15) |
| `lamps` | Small lamps on the far layer, where it is solid. Some blink | `colors` (three), `strength` 0 to 2, `amount` 0 to 2, `speed` |
| `steam` | Comes out of the near layer now and then, where there is room | `color`, `strength` 0 to 1.5, `every` (seconds, on average) |
| `light` | [Effects](#effects) light up the layers around them | `dark` (how dark it is without) 0 to 0.95, `strength` 0 to 3 |
| `glitter` | The brightest spots of the near layer flash up | `strength` 0 to 1 |
| `shadow` | The near layer casts a soft shadow on what is behind it | `strength` 0 to 1 |

When another one in the list fits, for example because a guardian is there, the first turns into it within one and a half seconds: what both have changes little by little, the rest fades. Fades of the game fade it too. Players can switch it off under HD options. When remasters are stacked, the first one that has an atmosphere counts.

## scenes

List backgrounds in the order of the game. The player gets the next ones in the list ready before they are needed. The Studio does this by itself.

A whole area as one picture. `map` has `w * h` entries, each `tile * 4 + flips` pointing into `tiles`, `-1` for places that were never seen and `-2` for places that change during the game. The player finds the screen on this map by comparing tiles, so no level data is needed. `plane` is `A` (near), `B` (far) or `W` (fixed panel). `colors` has all four palettes. `scale` may be lower than the pack's for very large areas. With `"part": true` the picture is only something that stands in the background, such as a guardian: everything around it is `-1` in the map and stays as the game has it.

## tiles

Single 8 by 8 pieces, for text and animated spots: `list` holds fingerprint, x and y on the sheet, and an index into `colors`. On a `-2` spot they are drawn over the scene's picture.

## music

```json
{ "name": "Level 1", "file": "music/level1.ogg", "when": { "ram": "F600", "size": 1, "op": "==", "value": 5 }, "mute": ["fm1", "fm2"], "volume": 1, "loop": true }
```

`when` compares a byte or a big-endian word in the console's 64 KB of work memory. Several rules can be given as a list; all must hold. Objects and scenes accept `when` too. Channels: `fm1` to `fm6`, `psg1` to `psg3`, `noise`.

## addon

```json
"addon": { "name": "Level 5", "file": "addon/level-5.addon" }
```

Something extra for the game itself, such as another level. Players need nothing but their own ROM. It works only on the exact ROMs in `roms`. An add-on decides for itself whether it is there in Classic too: when a part has `"hd"` in its `when`, it is there in HD and Compare, and in Classic the game stays as it was. Without any `"hd"`, Classic and HD play the same game, for as long as the remaster is in use.

The file is `RMADDON1`, then zlib data: the length of a list (four bytes, big-endian), the list as JSON, and the data of all parts one after the other. The list can have [`stages`](#stages). It has the `size` of the cartridge with the add-on (up to 4 MB, in steps of 64 KB) and `parts`, each with `at`, `len` and, for places in the game that change, `when`: a list of `"hd"` and rules about the game's memory as under [music](#music). One of them is enough. The rules are looked at before every frame, and a part goes back to what it was when none holds. Parts with a rule may be 4 KB together at most, so an add-on can't hold the game. `writeAddon` in `app/hd/pack.js` makes the file.

An add-on can also become a ROM of its own, for flash cartridges and other emulators. Then its list has `rom`, with the `name` of the cartridge (48 capitals at most) and the name of the `file`, and `addon` in `pack.json` gets `"rom": true`. The site shows **Download extended ROM**, and makes it in the browser from the player's own ROM. Nothing helps the game there, so parts with a `when` are in it all the time: their code has to look at the rule itself. Parts that are only for this ROM, such as a menu to choose a level, have `"rom": true`. `buildRom` in `app/hd/pack.js` puts it together and corrects the size and the checksum.

People who play on the site get the same: the game starts as that ROM, with its menu, in Classic and in HD, so they can try everything before they download it. The Studio and old recordings keep the game without the parts for the ROM. `rom` can hold [`stages`](#stages) of its own, the way to every level through its menu, for the Start at button.

Recordings always run as in HD. Add-ons that leave the timing of the game alone keep old recordings valid. Only publish what you made yourself or have permission for: an add-on is part of the public remaster.

## stages

```json
"stages": { "pads": [128, 8, 0, 148], "at": 300, "until": 560, "to": 600, "ram": "096E", "size": 2, "list": [{ "name": "Level 1", "value": 1 }] }
```

What the **Start at** button offers. `pads` holds the button presses from power-on that start a new game, as pairs: the buttons and for how many frames (up 1, down 2, left 4, right 8, B 16, C 32, A 64, Start 128). While the game loads, from frame `at` up to `until`, the stage number at `ram` gets the `value` of the chosen stage. At frame `to` the player takes over. `size` is 1 or 2 bytes. `set` can hold more memory changes, each as first frame, frame after the last, address and value.

The Studio writes this by itself when it found the stages. In the packs repo it can also be a file `stages.json` next to a `starter.json`, for every remaster of that game. An add-on can bring its own, for what is new in it.

## cheats

```json
"cheats": [{ "name": "Unlimited lives", "codes": ["FF7E54:FF"], "off": ["FF7E54:00"] }, { "name": "Unlimited money", "codes": ["FF0808:0001", "FF080A:869F"] }]
```

What the **Cheats** button offers. `codes` are written as in lists for the Action Replay: an address and what to keep there. An address that starts with FF is in the work memory of the console. A lower one is in the cartridge, which is as it was again as soon as the cheat is off. Four digits set two bytes, two digits set one. `off` is optional and is written once when the cheat is switched off, for a switch in memory that would otherwise stay on. Codes of the Game Genie are written differently and don't work.

Under Finish in the Studio you choose which ones go along. The packs repo also has a list for each game, as `cheats/<game>.json`, for everyone who plays it, with or without a remaster: `{ "game": "...", "roms": [{ "label": "...", "sha256": "..." }], "cheats": [...] }`. Codes only fit one version of a game, so another version needs a file of its own.

## Fingerprints

See `hash_tile` in `core/capture.inc` for one tile and `blockHash` in `app/capture.js` for a sprite. They depend on the pixels only, not on where the game keeps them, so compressed and streamed graphics work.
