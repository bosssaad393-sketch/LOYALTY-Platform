# The Orbyn showcase at pos.orbyn.co

The whole restaurant system in Orbyn's name, with made-up data in memory. Open for a few hours, then closed. Only when Saad asks.

1. **Pack.** The Vercel project `orbyn-showcase` builds `scripts/show-pack.mjs` from this branch. The result is one file, `pack.tgz`, behind the Vercel login.
2. **Server.** A Vercel Sandbox in `bom1` (4 vCPU, port 3000, a timeout longer than the opening hours). Unpack to `/tmp/<folder>`, copy `run.sh` and `watch.sh` to `/tmp`, then `run.sh <folder> <closing time>` and `watch.sh <folder> <closing time>` in the background. A restart gives a fresh restaurant.
3. **Front door.** Deploy `door/` to the Vercel project `orbyn-pos` (production). In `middleware.js` set `CLOSES` to the same time and `SYSTEM` to the sandbox's address. `/closed` shows the closing page at any time.
