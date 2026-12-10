# Blinky Bench

A cozy small-business puzzle game about building tiny circuits, built with Three.js.
Walk around your workshop, sit at the bench to design boards for customer orders,
then grow into a little electronics business with an assembly line, pick-and-place
machines, a solder float and in-house PCB etching.

## Run

```bash
npm install
npm run dev
```

Open the printed local URL (default `http://localhost:5173`).

```bash
npm run check   # logic tests: circuit sim, reference solutions, economy
npm run build   # type-check + production build
npm run itch    # build, then zip dist/ into release/blinky-bench-web.zip
```

## Releasing on itch.io

1. Fill in `src/config.ts`: `PATREON_URL` (the menu's Patreon button shows "soon"
   until it's set), optionally `ITCH_URL`, and bump `GAME_VERSION`. To put Patreon's
   logo on the button, download the official mark from patreon.com/brand, drop it in
   `public/` and set `PATREON_ICON` to its path (e.g. `'./patreon-symbol-white.svg'`).
   Patreon allows creators to use it to promote their page, unaltered.
2. `npm run itch` builds with relative paths and writes `release/blinky-bench-web.zip`.
3. On itch.io create a project with **Kind of project: HTML**, upload the zip and tick
   **This file will be played in the browser**. A viewport of 1280×720 or larger
   works well; turn on **Fullscreen button**. Leave "Mobile friendly" off, since the
   game needs a mouse.

The game opens on a title card: browsers only start audio after a click, and inside
itch's iframe that click also gives the game focus. Saves and settings live in the
player's browser (`localStorage`).

## Menu and settings

**Esc** (or **P**, or the ☰ button) pauses the game: the shop stops, parcels in the
post wait, and the menu opens. It has tabs for:

- **Game**: back to work, read the bench manual, save, start over (click twice), and
  the weather outside: **sunny** or **rainy**. Rain greys the sky and street, takes
  the sun off the floor, streaks past the windows, beads and runs down the glass,
  and brings its own sound (hiss, patter on the glass, gutter drips, the odd roll of
  distant thunder).
- **Sound**: master, music, effects, and shop, street & rain ambience, plus muting
  when the tab is hidden.
- **Graphics**: quality (Auto steps down on slow frames; Low, Medium, High and Ultra
  are fixed render resolutions), shadows, anti-aliasing (after a reload), walking
  field of view, and an FPS counter.
- **Controls**: mouse sensitivity, invert vertical look, and a key reference.

Settings are stored apart from the save, so starting over keeps them.

### Sound and music

Everything you hear is synthesised with Web Audio, so there are no audio files:

- `src/audio/Sound.ts`: effects through a small room reverb, with slight random pitch
  and stereo placement from where on screen things happen; room tone, street
  ambience (cars, birds) and rain. Per-effect trims were set by metering every sound
  against the others.
- `src/audio/Music.ts`: generative music. A soft electric piano over a warm pad and
  bass plays slow four-chord progressions (I–vi–IV–V, I–iii–IV–iv and others) in
  16-bar pieces, with a sparse pentatonic melody, then rests for 20–40 s before the
  next piece in another key. The same piano plays the shop's chimes. Switching to
another tab pauses the game too.

## How to play

Almost everything happens in the world rather than in menus.

1. **Walk** around the shop. Click once to capture the mouse and look around; click the
   desk (or press **E**) to sit down. The first time, sign the **registration form** on
   the desk to name your business. The name goes on every PCB, the shop sign and the
   parcel labels.
2. **Order notes** lie on the desk. Drag one to move it, click it to read it close up.
   Each note lists the parts you must use (resistors and jumpers are your choice), the
   output targets ("lit at 4–20 mA"), any extra rules, a live checklist and the profit
   tally. Click a note's *Work on this job* stamp to swap jobs, or *Pass* (twice) to
   decline one. Every order keeps its own board.
3. **Grab parts from the bins** behind the board. Drag one onto a pad, or click a bin and
   then a pad. **R** or the wheel turns the part in your hand; right-click, **Esc**, or
   clicking a bin puts it back. Click a placed part to pick it up again.
4. **Drag between pads** (part pins included) to lay copper. Dragging back retracts it.
   Copper can't cross itself, so use a **jumper** to hop over a trace. The **craft
   knife** (**X**) cuts copper and pulls parts back into their bins.
5. **Readout tags** float over the board: battery volts and current out, each
   resistor's current and drop, each LED's current and a brightness bar with a ✓ when
   it is inside the order's band. Hover a part for the full story.
6. **Board size.** Each order suggests a blank, but most don't care which one you use.
   Click a blank stack to switch, if your layout fits. Smaller blanks are cheaper, and
   that saving repeats on every copy the assembly line makes. Orders with fixed parts
   or mounting holes are locked to their board.
7. **Stock.** Parts come out of the bins, and an empty bin means no more of that part.
   Order packs from the **Sparks & Sons catalogue** on the desk (press **C** to pick it
   up). They arrive a few seconds later, and the supplier runs a tab down to −$20.
   The catalogue also sells licences for new part families (new bins appear), bigger
   blanks, discounts and the **assembly line**.
8. **Ship.** When every requirement is green, pick the board up (**Space**, the note's
   READY stamp, or click the board's edge), walk to the **packing table** by the
   right-hand window and click the open box. It folds, tapes and labels the parcel,
   then the customer pays. The blank and copper are charged at ship time. The cheapest
   passing design for each order becomes a **blueprint**.
9. The **assembly line** mass-produces your blueprints while you keep designing. Read
   its **clipboard** by the line to choose what it builds.
10. Progress saves automatically to `localStorage`, and the line keeps earning for up to
    4 hours while you're away.

### Parts

| Family     | Variants                                                         |
| ---------- | ---------------------------------------------------------------- |
| Battery    | 3V coin cell (≈10Ω inside), 4.5V 3×AAA pack, 9V                   |
| Resistor   | 47Ω, 100Ω, 220Ω, 470Ω, 1kΩ, 2.2kΩ (colour-banded)                  |
| LED        | Red 1.8V, Yellow 2.0V, Green 2.1V, Blue 2.9V, White 3.0V          |
| Capacitor  | 0.1µF ceramic (either way), 100µF electrolytic (polar)            |
| Other      | Jumper wire, tact switch, active buzzer, tiny MCU                 |

### Circuit rules

- The board is solved as a real DC circuit: batteries sag under load, LEDs drop their
  forward voltage, current ≈ (battery V − LED V) ÷ resistance.
- A **red ring** around a pad marks the pin that faces **+** (battery +, LED anode,
  electrolytic +, MCU V); a dark ring faces **−**.
- LEDs light from ~2 mA and burn out above 30 mA. A loop with no resistance is a short.
- Switches are tested pressed and released, so "while pressed", AND and OR wiring all count.
- A running MCU (2.4–5.5V) blinks its pins 0 and 1; the 9V will fry it.

## Controls

| Where       | Input                       | Action                                    |
| ----------- | --------------------------- | ----------------------------------------- |
| Walking     | WASD / arrows (Shift runs)  | Move                                      |
| Walking     | Click (mouse locks)         | Look around; **Esc** frees the mouse      |
| Walking     | Click desk / **E**          | Sit at the bench (aim with the crosshair) |
| Walking     | Click box (carrying)        | Pack and ship the board                   |
| Bench       | Drag from a bin             | Place a part                              |
| Bench       | Drag between pads           | Lay copper                                |
| Bench       | **R** / Shift+**R** / wheel | Turn the part in your hand                |
| Bench       | **X** (or **3**) / **1**    | Pick up / put down the craft knife        |
| Bench       | **C**                       | Read the catalogue                        |
| Bench       | **Space**                   | Pick up the finished board                |
| Bench       | Ctrl/Cmd+**Z**              | Undo                                      |
| Bench       | Drag bare desk / WASD       | Slide the view around the desk            |
| Bench       | Middle-drag                 | Slide the view (from anywhere)            |
| Bench       | Wheel                       | Zoom toward the cursor                    |
| Bench       | Right-drag                  | Orbit                                     |
| Bench       | **Esc**                     | Put down paper / part / knife, then menu  |
| Bench       | **E**                       | Stand up                                  |
| Anywhere    | **H**                       | Recentre the camera                       |
| Anywhere    | **Esc** / **P** / ☰         | Pause menu (Esc first frees a captured mouse, or puts down what you hold) |

## Code map

- `src/game/`: pure game logic with no Three.js (`Circuit.ts` nodal DC solver,
  `Board.ts`, `Orders.ts` handmade puzzles + procedural order generator, `Economy.ts`,
  `Production.ts`) plus `logic.check.ts` tests with a reference layout for every
  handmade order.
- `src/scene/`: Three.js scene: camera rig, the shop room (`Shop.ts`), board view, part
  models, production line, procedural textures, desk papers (`Paper.ts`), part bins
  and blank stacks (`PartBins.ts`), the packing table (`PackingStation.ts`) and the
  weather (`Weather.ts`).
- `src/audio/`: procedural sound effects, ambience, rain and generative music.
- `src/config.ts`, `src/settings.ts`: release links and version; player settings.
- `src/ui/`: the pause menu (`PauseMenu.ts`), the slim DOM HUD, readout tags (`Readouts.ts`) and what is printed on
  each paper (`paperContent.ts`).
- `src/save/`: versioned save/load (migrates v2 and the old `pcb-workbench-v1` saves).
