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
```

## How to play

1. **Walk** around the shop. Click once to capture the mouse and look around; click the
   desk (or press **E**) to sit down and the camera zooms in on the protoboard.
2. Pick an **order** (left panel). Each one has a **parts list** you must use exactly
   (resistors and jumpers are your choice), output targets such as "lit at 4–20 mA",
   and sometimes extra rules: one resistor only, matched brightness, a filter cap,
   parts fitted by the customer, mounting holes to route around. Requirements are
   checked live, and every order keeps its own board so you can switch freely.
3. **Place** parts from the tray (pick a family, then a variant above it), then switch to
   **Wire** and *drag* across pads to draw copper. Dragging back retracts it. Copper
   can't cross itself, so use a **jumper** to hop over a trace.
4. Nothing costs money while you experiment. The **Quote** panel shows the bill of
   materials, the customer price, your profit and a star rating against par.
   Animated dots show where current flows; `!` and `?` markers flag faults and idle parts.
5. **Ship** when every requirement is green. Only then are parts, blank and copper paid
   for. The cheapest passing design for each order becomes a **blueprint**.
6. Open **Business** (top right, or **B**) to buy part licences, bigger boards, supplier
   discounts and the **assembly line**. The line mass-produces your blueprints while
   you keep designing. Upgrade its stations (pick & place, solder float, test jig,
   conveyor) to clear the bottleneck.
7. Progress saves automatically to `localStorage`, and the line keeps earning for up
   to 4 hours while you're away.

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

| Where       | Input                       | Action                                   |
| ----------- | --------------------------- | ---------------------------------------- |
| Walking     | WASD / arrows (Shift runs)  | Move                                     |
| Walking     | Click (mouse locks)         | Look around; **Esc** frees the mouse     |
| Walking     | Click desk / **E**          | Sit at the bench (aim with the crosshair)|
| Bench       | **1** / **2** / **3**       | Place / Wire / Erase                     |
| Bench       | **Q** / **E**               | Previous / next part family              |
| Bench       | **[** / **]** (Shift+Q/E)   | Previous / next variant                  |
| Bench       | **R**                       | Rotate part                              |
| Bench       | Ctrl/Cmd+**Z**              | Undo                                     |
| Bench       | Right-drag / wheel          | Orbit / zoom the board                   |
| Bench       | WASD or **Esc**             | Stand up                                 |
| Anywhere    | **H**                       | Reset camera                             |
| Anywhere    | **B**                       | Business drawer                          |

Erase: click a part to remove it, or drag along traces to cut them.
In Place mode, clicking a placed part picks it back up.

## Code map

- `src/game/`: pure game logic with no Three.js (`Circuit.ts` nodal DC solver,
  `Board.ts`, `Orders.ts` handmade puzzles + procedural order generator, `Economy.ts`,
  `Production.ts`) plus `logic.check.ts` tests with a reference layout for every
  handmade order.
- `src/scene/`: Three.js scene: camera rig, the shop room (`Shop.ts`), board view, part
  models, production line, procedural textures.
- `src/ui/`: DOM HUD and styles.
- `src/save/`: versioned save/load (migrates v2 and the old `pcb-workbench-v1` saves).
