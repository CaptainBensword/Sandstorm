# Sandstorm

A top-down, pixel-art desert adventure. The repository contains a browser-playable prototype and a small custom runtime so the game systems can be developed directly in code while the art remains easy to replace.

## Run it

Open `index.html` through a local static web server or publish the repository with GitHub Pages. The game uses ES modules and fetches `assets/manifest.json` and `assets/dialogue.json`, so opening the file directly with `file://` may be blocked by the browser.

## Controls

- **WASD / Arrow keys** — move
- **E** — interact
- **M** — field map
- **I** — travel pack
- **Escape** — pause / close panels
- **Enter / Space** — advance dialogue

## Art drop-in guide

You do not need to edit the game code to add artwork. Put image files in the folders under `assets/`, then update their paths in `assets/manifest.json` if you use different names.

### Player spritesheet

`assets/characters/player.png`

- PNG with transparency
- 16 × 24 pixels per frame
- 4 columns × 4 rows
- Rows, from top to bottom: down, left, right, up
- Four animation frames per direction

### Overworld tilesheet

`assets/tiles/overworld.png`

- PNG, 16 × 16 pixels per tile
- At least 8 columns
- First eight cells: sand, sand variation, stone, grass, water, path, ruin floor, dark stone

The prototype includes fallback art until the finished spritesheets arrive.

## Current prototype systems

- Pixel-scaled canvas and camera follow
- Four-direction movement and collision
- Desert overworld with oasis, shelter, waystone, and buried landmark
- Interactions and dialogue
- Field map and travel pack
- Timed sandstorm and a post-storm discovery
- A small shrine dungeon with a key, sealed doorway, chest, and exit
- Separate exploration maps and save data for the overworld and shrine
- Local save of player position, discoveries, and puzzle progress

This is the first playable foundation, not the finished game.

## Publish the playable build

The repository includes a GitHub Pages deployment workflow. To turn on hosting once:

1. Open the repository's **Settings → Pages**.
2. Under **Build and deployment → Source**, choose **GitHub Actions**.

After that, pushes to `main` automatically publish the game. The expected site address is `https://captainbensword.github.io/Sandstorm/`.



## Writing dialogue

Edit `assets/dialogue.json` to change the speakers and lines used by the game. Each entry has a `speaker` and a `lines` array. Keep the existing entry keys (`shelter`, `waystone`, `oasis`, `stairs`, `dungeonKey`, `gateLocked`, `gateUnlocked`, `chestBlocked`, and `chest`) so the game knows when to show each conversation. You can add or remove lines inside each array without changing the JavaScript.
