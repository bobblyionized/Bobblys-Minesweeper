# Bobbly's Minesweeper

A 3D walk-on Minesweeper in the browser, inspired by bLockerman's Minesweeper on Roblox. You drop onto the board, step on tiles to open them and click to plant flags. Between rounds you hang out in a floating sky lobby.

Play it: https://bobblyionized.github.io/Bobblys-Minesweeper/

## Controls

- W A S D to walk, Space to jump
- Left click a tile to plant or remove a flag; press 1 to put the flag away
- Hold right mouse to turn the camera, scroll to zoom
- Stand on a START pad in the lobby to begin a round
- `/` to chat (`/help` lists commands), Esc or M for the menu

## Run locally

```
npm install
npm run dev        # http://localhost:5190
npm test           # sim unit tests (Vitest)
npm run typecheck
npm run build      # apps/client/dist
```

On Windows PowerShell, if `npm` is blocked by the script policy, use `npm.cmd` instead.

## Multiplayer

The game joins an online server automatically (up to 5 players each). Menu > Servers lists public servers and lets you Quick Play, make a private server with a code, join one by code, or play solo. If the rooms server can't be reached, it falls back to solo.

Rooms run on a Cloudflare Worker with one Durable Object per room (`apps/server`). The server owns the board, so mines are never sent to players until they blow up. Solo play runs the same room rules (`packages/sim/src/room.ts`) inside the page.

```
npm run deploy:server   # wrangler deploy (needs a Cloudflare login)
npm run dev -w @bobbly/server   # local rooms server on :8787; open the game with ?server=http://localhost:8787
```

## Layout

- `packages/sim`: the rules, with no DOM: the board, player physics and the round state machine.
- `apps/client`: Vite + TypeScript + Three.js. The 3D world (board, sky lobby, skies, flags) is in `src/three`, the menu in `src/ui`, chat in `src/chat.ts`, and the game flow in `src/main.ts`. Progress is saved in localStorage.

Pushing to `main` builds and deploys the site through GitHub Actions.
