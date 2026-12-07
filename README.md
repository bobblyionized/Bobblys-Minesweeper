# Bobbly's Minesweeper

A 3D walk-on Minesweeper in the browser, inspired by bLockerman's Minesweeper on Roblox. You drop onto the board with your team, step on tiles to open them and click to plant flags. One wrong step takes everyone down. Between rounds you hang out on a floating sky island.

Play it: https://bobblyionized.github.io/Bobblys-Minesweeper/

Current version: **v0.9**

## Controls

- W A S D to walk, Space to jump
- Left click a tile to plant or remove a flag; press 1 to put the flag away
- Hold right mouse, or use the arrow keys, to turn and tilt the camera; scroll to zoom
- Shift toggles shift lock: the mouse turns the camera and you aim with a crosshair
- Settings > Camera has a top-down mode (straight down, north up)
- Stand on a START pad in the lobby for 3 seconds to begin a round
- `/` to chat (`/help` lists commands), Esc or M for the menu, Y / N to vote in a votekick

## Run locally

```
npm install
npm run dev        # http://localhost:5190
npm test           # sim and room unit tests (Vitest)
npm run typecheck
npm run build      # apps/client/dist
```

On Windows PowerShell, if `npm` is blocked by the script policy, use `npm.cmd` instead.

## Multiplayer

Opening the game joins the busiest public server that still has room (up to 6 players), or starts a new one. Menu > Servers can start a new public server, make a private server with a code, or join one by code. Private servers never appear in the list. If the rooms server can't be reached, the game falls back to playing on its own.

Rounds use a 26 x 26 board with 100 mines whatever the player count. When anyone steps on a mine (or falls to their death), the whole team goes down: the camera shows the mine, everyone shatters, and the rest of the mines go off left to right. Votekick needs 3 or more players and a majority of everyone else; a kicked player can't rejoin that server for 10 minutes.

Rooms run on a Cloudflare Worker with one Durable Object per room (`apps/server`). The server owns the board, so mines are never sent to players until they blow up. The same room rules (`packages/sim/src/room.ts`) run in the page when offline.

## Cloud save

Menu > Account signs you up or logs you in with a username and password, and your progress then saves to the cloud after each round and once a minute. Accounts live in a Cloudflare D1 database; passwords are stored as salted PBKDF2 hashes, and logins are rate-limited.

```
npm run deploy:server   # wrangler deploy (needs a Cloudflare login)
cd apps/server && npx wrangler d1 migrations apply bobbly-accounts --remote   # database tables
npm run dev -w @bobbly/server   # local server on :8787; open the game with ?server=http://localhost:8787
```

## Layout

- `packages/sim`: the rules, with no DOM: the board, player physics, the round state machine and the room rules.
- `apps/client`: Vite + TypeScript + Three.js. The 3D world (board, sky island, skies, flags, pixel textures) is in `src/three`, the menu in `src/ui`, chat in `src/chat.ts`, cloud save in `src/account.ts`, generated music and sounds in `src/audio.ts`, and the game flow in `src/main.ts`.
- `apps/server`: the Cloudflare Worker (rooms, server list, accounts).

Pushing to `main` builds and deploys the site through GitHub Actions.
