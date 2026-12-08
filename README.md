# PCB Workbench

Browser-based Three.js incremental game: assemble PCBs for customer orders, unlock parts through reputation and credits, then automate a linear fab cell.

## Run

```bash
npm install
npm run dev
```

Open the printed local URL (default `http://localhost:5173`).

```bash
npm run check   # pure TS logic smoke test
npm run build   # production build
```

## How to play

1. Read the active **customer order** (left panel).
2. Choose a part in the bottom inventory strip.
3. **Place** mode: click a copper pad to seat the part.
4. **Trace** mode: click adjacent pads to route copper.
5. When validation is green, **Ship Board** for credits + reputation.
6. Spend credits in the **Shop** to unlock parts, a 2nd order slot, and the **Auto-Placer** fab cell.
7. Progress auto-saves to `localStorage` (manual Save / Reset in the top bar).

## Vertical slice contents

- 7 components, 8 order archetypes, synergy bonuses, shorts detection
- Reputation-gated shop unlocks
- Save / load
- Linear fab automation that builds Nightlight boards while you work

## Controls summary

| Mode  | Action                                      |
| ----- | ------------------------------------------- |
| Place | Click pad → place selected part             |
| Trace | Click two orthogonal neighbor pads → copper |
| Erase | Click two ends of a trace → remove it       |
