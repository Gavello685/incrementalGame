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

1. **Walk** around the workshop. Click the desk or press **E** to sit down: the camera
   zooms in on the protoboard.
2. Pick an **order** (left panel). Its requirements are checked live as you build.
3. **Place** parts from the tray, then switch to **Wire** and *drag* across pads to
   draw copper. Dragging back over a trace you just drew retracts it.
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

### Circuit rules

- Current flows from the battery's **+** pin back to its **−** pin through parts.
- LEDs are polarised and need a **resistor** in their loop, or they burn out.
- A loop with no resistance is a **short**, and nothing on the board will work.
- Switches gate whatever is behind them; capacitors across the rail filter it.
- Microcontroller IO pins can drive LEDs and buzzers like a little battery.

## Controls

| Where       | Input                       | Action                                   |
| ----------- | --------------------------- | ---------------------------------------- |
| Walking     | WASD / arrows (Shift runs)  | Move                                     |
| Walking     | Hold right mouse, or **V**  | Look around (V toggles mouse lock)       |
| Walking     | **E** / click desk          | Sit at the bench                         |
| Bench       | **1** / **2** / **3**       | Place / Wire / Erase                     |
| Bench       | **Q** / **E**               | Previous / next part                     |
| Bench       | **R**                       | Rotate part                              |
| Bench       | Ctrl/Cmd+**Z**              | Undo                                     |
| Bench       | Right-drag / wheel          | Orbit / zoom the board                   |
| Bench       | WASD or **Esc**             | Stand up                                 |
| Anywhere    | **H**                       | Reset camera                             |
| Anywhere    | **B**                       | Business drawer                          |

Erase: click a part to remove it, or drag along traces to cut them.
In Place mode, clicking a placed part picks it back up.

## Code map

- `src/game/`: pure game logic with no Three.js (`Circuit.ts` simulator, `Board.ts`,
  `Orders.ts`, `Economy.ts`, `Production.ts`) plus `logic.check.ts` tests.
- `src/scene/`: Three.js scene: camera rig, board view, part models, production line,
  procedural textures.
- `src/ui/`: DOM HUD and styles.
- `src/save/`: versioned save/load (migrates the old `pcb-workbench-v1` save).
