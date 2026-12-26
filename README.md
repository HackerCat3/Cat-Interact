# Cat Interact — Multi-Shelter Interactive Cat Rescue

A Vite + React + TypeScript pixel-art cat shelter simulator that automatically syncs live adoptable cats from **MEOW Cat Rescue (Kirkland, WA)** and other real cat shelters (including **Seattle Area Feline Rescue**, **Kitsap Humane Society**, **SPOT**, **Humane Society for Tacoma & Pierce County**, **SpokAnimal**, plus any custom Petfinder shelter you add). Every real adoptable cat is automatically imported, resized by age, paired with their bonded companion, and simulated according to their exact personality, medical/special needs, and Core Keys inside a pixelated 3D first-person interaction room.

## Highlights

- **Multi-Shelter Switcher & Custom Shelters:** Choose which cat shelter displays (or browse **All Shelters** together) via the shelter dropdown or quick-switch pills, or click **Add Any Shelter** to pull live cats from any Petfinder shelter by ID (e.g. `WA40`, `OR20`) or Petfinder URL.
- **Live Auto-Sync Everywhere (Dev + Production):** Automatically syncs live adoptable cats on load, when switching shelters, every 5 minutes, on tab refocus, and on network reconnect — working both locally via `/api/shelter-cats` and directly on static hosts (GitHub Pages) via Petfinder GraphQL, with bundled snapshots refreshed every 6 hours via GitHub Actions.
- **Exact Cat-Only Neural AI Pixelator:** Uses on-device foreground segmentation (`@imgly/background-removal`) with automatic fallback to isolate ONLY the cat silhouette (stripping green screens, cages, blankets, and lighting glare), tightly crops while preserving natural aspect ratio, and outputs crisp palette-quantized cat-only pixel art + coat/eye colors.
- **Age-Based Cat Resizing:** Automatically computes biologically realistic sprite scales (`0.54×` tiny kittens up to `1.14×` large adults) from each cat's `age_months` across the shelter grid, profile page, 3D room, and intake portal.
- **Full Cat-Specific Needs & Bonded Pair Adaptation:** Automatically adapts to Cerebellar Hypoplasia (wobbly walk & playful tumbles), happy purr-drooling, social eating, sunny window watching, anxiety-medication boundaries, senior cat-bed comfort, kitten burst energy, deaf/low-vision cues, and mutual ear-licking/cuddling for bonded pairs.

## Quick Start

```bash
npm install
npm run dev
```

Open `http://localhost:5173`.

## Scripts

- `npm run dev` — Start Vite dev server with live multi-shelter sync middleware (`/api/shelter-cats`, `/api/shelter-lookup`)
- `npm run sync:shelters` — Refresh bundled snapshots for all built-in shelters (`src/data/sheltersSnapshot.json`)
- `npm run sync:meow` — Refresh the MEOW Cat Rescue snapshot (`src/data/meowCatsRaw.json`)
- `npm run build` — Strict TypeScript check + production build
- `npm test` — Run Vitest simulation, multi-shelter, auto-sync & exact pixelator tests
