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

## Layout

- `packages/sim`: the rules, with no DOM: the board, player physics and the round state machine.
- `apps/client`: Vite + TypeScript + Three.js. The 3D world (board, sky lobby, skies, flags) is in `src/three`, the menu in `src/ui`, chat in `src/chat.ts`, and the game flow in `src/main.ts`. Progress is saved in localStorage.

Pushing to `main` builds and deploys the site through GitHub Actions.
