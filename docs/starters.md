# Exploring, sheets and starters

## Exploring

**Explore this game for me** plays the game in the background, on up to four emulators at once (`app/studio/helper.js`, led by `finder.js`). It knows nothing about the game. Each of them plays at roughly 30 times the normal speed on a computer.

### Rounds

Exploring goes in rounds, and a round gives the same result on every computer. That is what makes the sheets the same for everybody.

- A round is always four explorations ("lanes") with fixed seeds. Each plays for a fixed number of frames, not seconds. How many emulators share the work makes no difference.
- In between, the lanes search together for the energy counter and for a way into the other levels, and tell each other what they found. These searches have a limit in frames too.
- At the end the finds are gone through in a fixed order, whichever came in first.
- A round starts from the set as the round before left it, never from what somebody played. A round that is stopped leaves nothing behind.
- `explore.js` and `scan.js` may not use the clock, `Math.random`, or functions that browsers may round in their own way, such as `Math.hypot` and `**`.

`npm test` compares a round with one helper and with three. We also compared full rounds in the engines of Chrome, Firefox and Safari. If you change anything that affects the outcome, raise `ROUNDS` in `finder.js`: projects that were explored with the old version then keep their set and put new finds on extra sheets. Published sets aren't affected, because a starter holds the plan of its sheets.

### What it does

- **Trying things out** (`explore.js`). It keeps exact copies of moments that led to something new, goes back to them, and tries something else. Ways of playing that find more get more turns. **Explore from where I played** does the same from the moments somebody played, so a person can get past a hard part and leave the rest to the machine. What that finds goes on extra sheets.
- **Energy.** After a few sudden endings it looks for bytes in memory that only went down in nearly all of them. It tries each one: does the game go on if this can't go down?
- **Levels.** While a level loads, it notes which small numbers the game reads from memory, and tries other values. A value counts when another picture appears in which neighbouring tiles fit together the way they do in the rest of the game. Random memory fails that test.

This works well for games that scroll along or let you wander. Puzzles, long menus, passwords and games that need a plan are harder: play those parts yourself. Some games keep no simple level number, and then the level count isn't shown.

### The percentages

They are estimates. A ROM has no list of contents.

- **Graphics** (`rommap.js`): areas of the cartridge that look like pictures, ticked off when a tile from them was on the screen. Art that is stored in another way counts once the game has read it. When nearly all art is packed, it is the share of the cartridge that was used so far. In Xenon 2, a run through everything we know of gives 93%.
- **Levels**: how many of the levels it found a way into were visited.
- **Animations**: how fast new pictures still turn up. Only for the parts that were visited.

## Sheets

`app/studio/pages.js` puts a project on square sheets with a plain magenta background: sprites, moving scenery, parts of levels, and small pieces.

- **The set** (`project.set`) is what everybody with this ROM has. It comes from exploring rounds (`growSet` in `project.js`) or from an official starter (`openStarter` in `starter.js`). `planPages` only ever adds sheets to it.
- **Extra sheets**, named `extra-...`, hold what only this project found by playing. As long as nobody saved or painted them, they may be put together again when more is found.
- When the set grows or is replaced, `rebuild` puts the project on top of it: painted art comes along, and what the set lacks goes on extra sheets. Sheets of before that are in use stay valid. If the set has everything that is on them they are marked `spare`: still recognised, but not shown.

A file name such as `sprites-01-k3x9a.png` holds the kind, a number and a code. The code (`codeOf`) is made from what is on the sheet and where, so the same sheet has the same code everywhere. Names of objects, maps and moving scenery follow from their content as well.

A painted sheet is found by its code. Without one, it is recognised by its outline, its light and dark, and its colours. When two sheets look nearly the same, the Studio asks instead of guessing. A code that isn't in the project is never matched by its looks. The Studio then finds each picture by its place, at any size, removes the magenta, corrects small shifts, copies the art to mirrored and identical pictures, and blends the overlapping level parts.

**Paint automatically** (`painter.js`) sends the sheets to Google's image generator with the person's own key, straight from their browser. The first result is sent along as the style for the next ones. The key stays in that browser. Prices and model names are at the top of the file.

## Starters

A starter saves people the exploring, and it is the official set of sheets for a game. It lists what is in there: every sprite and animation, the levels, moving scenery, and the plan for the sheets. It contains no graphics. **Share my sheets** under Finish writes one, and the Studio loads it by itself for everyone who opens the same ROM.

- **objects, scenes, tiles, walls**: which pieces, by fingerprint, make up each sprite, map and animated spot, with their colours (see [pack-format.md](pack-format.md)).
- **sheets**: what goes where, with the name and code of each sheet. Maps and scenery with `old` are only there because an older sheet shows them.
- **recordings**: a tree of button presses. A recording goes on where recording number `from` ended, or starts when the console is switched on. `clock` is the speed of the processor when that wasn't 1 (a remaster can ask for that). `set` lists memory changes, such as endless energy or a cheat that was on (`[first frame, frame after the last, address, value]`; an address in the cartridge has 16777216 added), and `look` the frames at which something new is on the screen.
- **levels**, **energy**: how many levels there are, and the address that keeps the energy up. Optional.

The Studio replays the recordings on the player's own ROM, looks at those frames, and takes the pictures from there. That takes about a minute, and goes on in the background (`fetchOfficial` in `explorepanel.js`). Until it is done, nothing that was played is collected, so every project starts from the same list.

Every ROM has one starter, as `starters/<game>/starter.json` in the packs repository. For another version of a game, use another folder, such as `starters/<game>-usa/`. 

### A published starter only grows

To add to one, open the game in the Studio, find more, and use the button under Finish. `growStarter` in `starter.js` takes the newest published file and adds to it: every list (objects, scenes, tiles, walls, palettes, recordings, sheets) keeps what it has, letter for letter and in the same place, and new entries come at the end. New frames of a known object come after its other frames. Only `old` may be set on a map that became part of a larger one, and names can be added to `author`.

`checkGrown` in `app/hd/pack.js` checks exactly that. It also refuses a version without a new sheet, unless only `game` or `about` is different, and new sheets with nothing new on them. The check in the packs repository compares with the starters on the site, not with an earlier commit, so a file that was refused never becomes the measure for the next one. Nothing is published while it fails. The owner can let a repair through from the Actions page.

A starter can also be opened as a file, by dropping it on the page or with **Open a starter file**. Recordings that begin with a saved game are left out, because a saved state holds parts of the game. `checkStarter` refuses pictures and states.
