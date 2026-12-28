# Exploring, sheets and starters

## Exploring

**Explore this game for me** plays the game in the background, on up to four emulators at once (`app/studio/helper.js`, led by `finder.js`). It knows nothing about the game. Each of them plays at roughly 50 times the normal speed on a computer.

- **Trying things out** (`explore.js`). It keeps exact copies of moments that led to something new, goes back to them, and tries something else. Ways of playing that find more get more turns. When somebody plays the game with the Studio open, those moments count too, so a person can get past a hard part and leave the rest to the machine.
- **Energy.** After a few sudden endings it looks for bytes in memory that only went down in nearly all of them. It tries each one: does the game go on if this can't go down?
- **Levels.** While a level loads, it notes which small numbers the game reads from memory, and tries other values. A value counts when another picture appears in which neighbouring tiles fit together the way they do in the rest of the game. Random memory fails that test.

This works well for games that scroll along or let you wander. Puzzles, long menus, passwords and games that need a plan are harder: play those parts yourself. Some games keep no simple level number, and then the level count isn't shown.

### The percentages

They are estimates. A ROM has no list of contents.

- **Graphics** (`rommap.js`): areas of the cartridge that look like pictures, ticked off when a tile from them was on the screen. Art that is stored in another way counts once the game has read it. When nearly all art is packed, it is the share of the cartridge that was used so far. In Xenon 2, a run through everything we know of gives 93%.
- **Levels**: how many of the levels it found a way into were visited.
- **Animations**: how fast new pictures still turn up. Only for the parts that were visited.

## Sheets

`app/studio/pages.js` puts a project on square sheets with a plain magenta background: sprites, moving scenery, parts of levels, and small pieces. The sheets that make up most of what players see come first. When more of the game is found later, sheets that were saved or painted stay as they are and the new things go on new ones.

A painted sheet is recognised by its outline, its light and dark, and its colours, so file names don't matter. When two sheets look nearly the same, the Studio asks instead of guessing. It then finds each picture by its place, at any size, removes the magenta, corrects small shifts, copies the art to mirrored and identical pictures, and blends the overlapping level parts.

**Paint automatically** (`painter.js`) sends the sheets to Google's image generator with the person's own key, straight from their browser. The first result is sent along as the style for the next ones. The key stays in that browser. Prices and model names are at the top of the file.

## Starters

A starter saves people the exploring. It lists what is in a game: every sprite and animation, the levels, moving scenery, and the plan for the sheets. It contains no graphics. **Save starter** under Finish writes one, and **Ready to paint** offers it to everyone who opens the same ROM.

- **objects, scenes, tiles, walls**: which pieces, by fingerprint, make up each sprite, map and animated spot, with their colours (see [pack-format.md](pack-format.md)).
- **sheets**: what goes where, so that painted sheets fit for everyone who uses the same starter.
- **recordings**: a tree of button presses. A recording goes on where recording number `from` ended, or starts when the console is switched on. `set` lists memory changes such as endless energy (`[first frame, frame after the last, address, value]`), and `look` the frames at which something new is on the screen.
- **levels**, **energy**: how many levels there are, and the address that keeps the energy up. Optional.

The Studio replays the recordings on the player's own ROM, looks at those frames, and takes the pictures from there. That takes about a minute on a computer and longer on a phone.

A game can have several, as `starters/<game>/<name>.json` in the packs repository. The Studio combines them, so everyone can add the parts they found. A starter can also be opened as a file, by dropping it on the page or with **Open a starter file**. Either way it is added to the project that is there (`useStarters` in `explorepanel.js`), and painted art stays. Recordings that begin with a saved game are left out, because a saved state holds parts of the game. `checkStarter` in `app/hd/pack.js` refuses pictures and states.
