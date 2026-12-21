# Cat Interact — MEOW Cat Rescue Interactive Shelter

A Vite + React + TypeScript pixel-art cat shelter simulator automatically synced with **MEOW Cat Rescue (Kirkland, WA)**. Every real adoptable cat is automatically imported, resized by age, paired with their bonded companion, and simulated according to their exact personality, medical/special needs, and Core Keys inside a pixelated 3D first-person interaction room.

## Highlights

- **Live MEOW Cat Rescue Auto-Sync (`/api/meow-cats`):** Automatically pulls all current adoptable cats from MEOW Cat Rescue on load, every 5 minutes, and whenever the tab refocuses — adding newly arrived cats and removing adopted cats automatically.
- **Exact Cat-Only Neural AI Pixelator:** Uses on-device foreground segmentation (`@imgly/background-removal`) with automatic fallback to isolate ONLY the cat silhouette (stripping green screens, cages, blankets, and lighting glare), tightly crops while preserving natural aspect ratio, and outputs crisp palette-quantized cat-only pixel art + coat/eye colors.
- **Age-Based Cat Resizing:** Automatically computes biologically realistic sprite scales (`0.54×` tiny kittens up to `1.14×` large adults) from each cat's `age_months` across the shelter grid, profile page, 3D room, and intake portal.
- **Full Cat-Specific Needs & Bonded Pair Adaptation:** Automatically adapts to Cerebellar Hypoplasia (wobbly walk & playful tumbles), happy purr-drooling, social eating, sunny window watching, anxiety-medication boundaries, senior cat-bed comfort, kitten burst energy, deaf/low-vision cues, and mutual ear-licking/cuddling for bonded pairs.

## Quick Start

```bash
npm install
npm run dev
```

Open `http://localhost:5173`.

## Controls (3D Pixelated Interaction Room `/room/:id`)

- **Move & Turn:** `WASD` / Arrow keys, double-click floor to walk, or drag open space to turn.
- **Crouch:** Mouse scroll down, `C`, or `Shift` — lowers eye level and reduces cat startle radius by **50%**.
- **Call / Pspsps:** `Space` (deaf cats respond to close visual waves instead; low-vision cats respond warmly to voice cues).
- **Direct Manipulation Food & Toys:** Click the **3D Left Cupboard** (8 foods) or **3D Right Toy Box** (7 toys) and drag items straight onto the floor, bowl, or cat.
- **Petting & Pick Up:** Drag smoothly to **STROKE**, wiggle gently over chin/ears to **SCRATCH**, or hold 0.6s and lift to **PICK UP**.

## Scripts

- `npm run dev` — Start Vite dev server with live MEOW Cat Rescue sync middleware
- `npm run sync:meow` — Refresh the bundled MEOW Cat Rescue snapshot (`src/data/meowCatsRaw.json`)
- `npm run build` — Strict TypeScript check + production build
- `npm test` — Run Vitest simulation, MEOW adapter, auto-sync & exact pixelator tests
