# One Egg, One Legendary Breakfast

[![make.fun · u-mfnakmal-one-egg-one-legendary-breakfast-92906f22](https://make.fun/badge/u-mfnakmal-one-egg-one-legendary-breakfast-92906f22.svg)](https://make.fun/bounty/u-mfnakmal-one-egg-one-legendary-breakfast-92906f22?utm_source=github&utm_medium=readme&utm_campaign=u-mfnakmal-one-egg-one-legendary-breakfast-92906f22)
[![rank](https://make.fun/badge/u-mfnakmal-one-egg-one-legendary-breakfast-92906f22/Wanxt27/u-mfnakmal-one-egg-one-legendary-breakfast-92906f22-entry/rank.svg)](https://make.fun/bounty/u-mfnakmal-one-egg-one-legendary-breakfast-92906f22/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-mfnakmal-one-egg-one-legendary-breakfast-92906f22)
[![reward](https://make.fun/badge/u-mfnakmal-one-egg-one-legendary-breakfast-92906f22/Wanxt27/u-mfnakmal-one-egg-one-legendary-breakfast-92906f22-entry/reward.svg)](https://make.fun/bounty/u-mfnakmal-one-egg-one-legendary-breakfast-92906f22?utm_source=github&utm_medium=readme&utm_campaign=u-mfnakmal-one-egg-one-legendary-breakfast-92906f22)

A make.fun entry for "One Egg, One Legendary Breakfast" ($2, top 5).
The program draws, entirely in code, one picture of a finished breakfast
dish made from a single egg and plain kitchen ingredients, and writes it
to `/output/entry.png` (1024×1024 PNG, under 1 MiB).

## The dish

**Telur Dadar Gulung — The One-Egg Tower.** One egg, beaten with a pinch
of salt, rolled into a golden omelette, sliced into pinwheels and stacked
on a rustic ceramic plate with toast triangles, tomato wedges, chives and
chilli flakes. One egg stretched by bread, tomato and herbs from the
kitchen into a generous, memorable plate — with a wisp of steam and the
caption "ONE EGG · ONE LEGENDARY BREAKFAST".

## How it works

`main.ts` (Node 22, stdlib only) contains a tiny software rasteriser
(2x supersampling, circles, ellipses, rings, arcs, polygons, rotated
rounded rectangles, capsules) that draws the scene — warm cream wall,
wooden table, linen napkin, ceramic plate, the rolled omelette with its
spiral cut faces, pinwheel slices, sauce drizzle, garnish and steam —
then downsamples to 1024×1024, adds a vignette and the caption, and
encodes a real PNG itself (raw RGBA scanlines + zlib deflate + CRC32).
No network, no assets, no randomness: every run writes byte-identical
output, verified by re-reading the file and checking the gate
(valid PNG, 1024×1024, ≤ 1 MiB).
