# Graphics

**Status:** partly built. [Built: steps 1 and 2](#built-steps-1-and-2) says what is in the page and what is not.

Written 2026-12-28 against `0c52914`. **Trial** means a Node script on this busy server with real engine data (seed 1155, tick 4,500), without GPU or browser. **Budgets** are targets, not measurements.

**In short:** keep WebGL2. Ants are lit sprites from sheets our own script makes; shaders draw the rest. Visitors without a GPU get Canvas 2D. `core/` doesn't change.

## 1. Art direction: a living field map

Ground is a map sheet, scent its ink, ants small lit specimens. The grid goes.

| | Light | Dark |
|---|---|---|
| Ground | `#EFE7D8` | `#151815` |
| Colony A: ant and lines, trail fill | `#7A2508`, `#E8853F` | `#FFB27A`, `#B4501A` |
| Colony B: same | `#0A3A5E`, `#4E9BD1` | `#8FD3FF`, `#1F6A9E` |
| Food: fill, edge | `#C9B24A`, `#6B5E12` | `#D8C65A`, `#4A4210` |
| Wall, predator | `#6E6A66`, `#3B2F2A` | `#85827C`, `#C9BFAE` |
| Alarm | `#A3195B` | `#FF7DB4` |

**Colonies differ in shape too.** A: plain abdomen, solid trail lines, dots, full nest ring. B: pale oval on the abdomen, dashed lines, crosses, broken ring. HTML labels "A" and "B" sit beside the nests.

| Thing | Field, 1× | Trail, 3× | Close, 8× |
|---|---|---|---|
| Ant | Silhouette, thick legs | True legs, lit | Joints, shine, shadow |
| Carrying | Yellow dot at jaws | Seed | Seed with edge |
| Resting | Under roof | Roof fading | Legs folded |
| Dying | Fades, 1 s | Curls, fades, 6 s | Same |
| Queen | Hidden | Appears | 14 units long, big abdomen, slow pulse |
| Egg, larva, pupa | Hidden | Pale dots | Oval; curved, ringed; capsule, dark end |
| Food | Heap of grains | Separate grains | Lit grains |
| Wall | Fitted stones | Cracks | Cracks, grit |
| Nest | Mound, ring, entrance | Roof fades, 2.5× to 4× | Cutaway |
| Predator | Dark, 30 units wide | Legs, back mark | Joints, shine, shadow |

- **Castes:** only workers and queens exist. The script takes head and body scale, so soldiers can follow.
- **Food:** grain `i` sits at distance `2 * sqrt(i + 0.5)`, angle `i * 2.39996`. That fills the engine's radius with one grain per unit, up to 400. Each load removes the outermost grain. A 1.5-unit gap in ground colour separates neighbours.
- **Walls** (`web/walls.js`): a row of fitted stones with a broken edge, within 1.5 units of the circles; the notch between two overlapping circles is filled. One pass stores the distance to all walls at half size, a second shades each pixel once. Stones, colours and edge are fixed to world positions, and Canvas 2D draws the same stones as polygons. In the dark theme the stones are dimmed to 80%.
- **Cutaway:** the engine counts brood but gives no places. Draw up to 40 marks per stage in fixed places and 60 resting ants, captioned "Diagram: 60 of 325 resting ants shown".
- **Ant farm:** with digging on, as every new colony on the page starts (`docs/contract.md`, "Digging"), the panel beside the field draws the slab itself: soil, heaps, tunnels and the ants in them. Under key 32 the food is real: the seeds in each cell are drawn from `ant_read_nest_food`, 0 to 8, an ant with a load holds a seed, and the store is a number beside the slab. Brood and the queen have no place in the soil: their rooms are drawings showing real counts, beside the slab or below it. Without key 32 food has a drawn room too.
- **3D nest view:** flat stays the default. A visitor can switch the nest panel to a tilted 3D WebGL2 view (`web/farm3d.js`). It draws the same live tunnels, heaps, cell seeds, ants, carried seeds, soil grains, store number and drawn Brood and Queen rooms. The slab thickness is an illustration, and the page says so. Turn and tilt work by mouse, touch and keyboard, with a Reset button back to the start angle. It starts flat with reduced motion, draws nothing while flat or closed, and falls back to flat without a GPU or WebGL2, on context loss, on the stand-in or without digging.
- **Ground:** a 512 × 512 noise tile made at load, contrast under 4%.

**Scent**

- **Food scent:** fill `0.7 * smoothstep(0.02, 0.75, s)`, with contour lines at 0.10, 0.30, 0.55 and 0.80.
- **Home scent:** marks only, growing with the square root of strength. Staggered dots 8 units apart (A), crosses 12 apart (B). Spacing halves at 2×, 4× and 8×.
- **Alarm:** magenta triangles above the trails, filled (A) or hollow (B).
- Filter cubically with four linear reads. Hide lines where the slope is under 0.0006 per unit, or 8-bit steps show.

**Defence** (rules in `docs/defence.md`)

- **Predators:** spider (eight legs, two pale bars) and ground beetle (six legs, wing line), never colony-coloured. Eight ring segments show health.
- **Fighting:** locked jaws, plus an ink burst visible at 1×.
- **Injury:** a missing leg. Sheets store a leg number per pixel, so the shader can hide one.
- **Dead ants:** curled, grey, on the ground.
- **Killed predator:** its curled body is the food heap and breaks up as it is eaten. Carriers hold dark, angular crumbs.

Only this part needs new engine records: predators, injury, food type.

## 2. Technique

| Option | Evidence | Verdict |
|---|---|---|
| Instanced sprites, WebGL2 | WebRender draws one quad per instance; its [limits are elsewhere](https://nical.github.io/drafts/gui-gpu-notes.html) | **Chosen** |
| Distance fields per frame | About 25 shapes per pixel | Offline only |
| Blender | Same output, [430 MB download](https://dev.to/fast_data_asap/how-to-render-blender-scenes-from-plain-python-on-a-server-with-no-gpu-pip-install-bpy-real-3bk) | Not now |
| 3D models | At an assumed 1,500 triangles, 30 million for 20,000 ants | Reject |
| WebGPU | [88% of users, WebGL2 97%](https://levelui.com/resources/webgpu-vs-webgl) | Reject |

**Blender returns only if** the owner rejects step 1's close-ups. Then Blender 5.2 LTS (Cycles, processor) fills the same cells.

**Each ant is 8 floats:** old x, y; new x, y; old heading; turn; walk phase; flags (state, colony, selected, pose, load, injury). Keep old values at `id & 65535` and check the id. Skip ants off camera. Packing 20,000 took 0.5 ms (trial).

- **Movement:** at 1× speed the GPU blends the last two ticks, 33 ms late. At 4× and 16×, draw the newest.
- **Walking:** phase grows by `distance / (0.53 * length)`, at most 0.35 per frame, so feet don't slide. `i = floor(phase * 16)`; use cell `i % 8`, mirrored when `i >= 8`. Mirroring swaps the leg groups, giving 16 steps from 8 cells.
- **Size:** 12 units long at 1×, falling with `log2(zoom)` to 8 at 8×, so crowded trails separate. From 2,000 to 6,000 ants, shrink to 75%. Never under 10 device pixels.
- **Detail, by ant length in device pixels:** under 24, field sheet; 24 to 64, close sheet, lit; above 64, shine and shadow. Blend sheets between 20 and 28.
- **Light:** sheets hold surface direction, not colour. Light stays top left, and one sheet serves both themes and colonies.
- **Death:** when an id disappears, draw its last position curled. Keep 256.
- **Scent upload:** one RGBA texture for four layers, once per copied tick. Four textures would need four times the reads. Alarm and no-entry share a second.
- **Camera:** `render(frame)` takes `{ x, y, scale }` from the one place in `web/app.js`; all shaders share it.
- **Edges:** `antialias: false`. Shapes smooth themselves, and multisampling is ["quite slow on intel hardware"](https://nical.github.io/drafts/gui-gpu-notes.html).

## 3. Assets

`assets/bake.mjs` builds animals from ellipsoids and tapered rods, seen from above, without packages or random numbers. `assets/parts.mjs` has one function per animal; a new predator adds one function and one table row.

Files are opaque, to avoid alpha damage. **Left half:** direction x, direction y, shade, in 32 steps. **Right half:** coverage, material, leg number, spread 4 pixels past edges.

| File | Cells | Contents |
|---|---|---|
| `field.webp` | 8 × 64 px | Walking, legs twice as thick |
| `close.webp` | 16 × 256 px | 8 walking, resting, dead, 2 grappling, 2 queen, 2 spare |
| `small.webp` | 8 × 128 px | Egg, larva, pupa, seed, crumb, burst, 2 spare |
| `predators.webp` | 16 × 256 px | Each animal: 6 walking, strike, dead |

- **Scale:** a 256 px cell spans 16 ant units, so an ant is 192 px. At 8× on a 1920-wide, double-density screen it needs about 194.
- **Format:** `cwebp -lossless` in `assets/Dockerfile`; commit the results. It is [23% smaller than a strong PNG tool](https://developers.google.com/speed/webp/docs/webp_lossless_alpha_study). A KTX2 decoder is [about 264 kB](https://github.com/jeex-org/jeex-player/pull/24), more than the art.
- **Loading:** base64 inside the page, no colour conversion, mipmaps to 1/8, 8 empty pixels round each cell.
- **Trial, as PNG:** 12 close cells including both predators, 141 kB in 39 s; field sheet, 17 kB.

Ant parts as centre; radii (x forward, y side, z up):

```
abdomen -3.5,0,1.9; 2.5,1.7,1.6    waist -0.75,0,1.5; 0.5,0.4,0.5
chest 0.6,0,1.8; 1.55,0.75,0.85    head 3,0,1.9; 1.2,1.1,0.85
hips x 1.4, 0.6, -0.3              knees z 3.1
feet 3.9,3.3  0.5,4.3  -3.6,4.0    swing 1.6 each way, three legs at a time
```

## 4. Budgets

Intel UHD 630, 1920 × 1080, density 1, whole field:

| Ants | Processor + GPU | Software level |
|---|---|---|
| 1,000 | 0.5 + 2.5 ms | 25 ms |
| 5,000 | 1 + 3.5 ms | 60 ms |
| 20,000 | 2 + 6 ms | 150 ms |

Download: page at most 700 kB, 800 with predators. GPU memory: art 25 MB, total 100 MB. Start-up: 150 ms more, field sheet first.

| Level | Density limit | Drops |
|---|---|---|
| Full (default) | 2 | Nothing |
| Light | 1 | Shadows of walls, ants and food; shine; close sheet |
| Software (no GPU) | 1 | WebGL (uses the existing Canvas 2D drawing) |

Contours, marks and colony shapes always stay.

**A manual setting, no automatic switching.** Settings → Graphics → **Drawing** offers Full and Light. Full is the default,
and the browser remembers the choice. Automatic switching was tried twice and left out: both attempts took engine cost or
browser jitter for slow drawing. Scent at half size was tried too and left out: it was not faster, and it drew the
contour lines twice as thick.

Milliseconds to draw one picture at 1× / 3× / 8× zoom: a 2019 laptop (AMD Radeon Pro 560X), Chrome 159, light theme, a
screen of density 2, commit `918ce7a`. Each number is the average of two runs, and each run gives the median of 15 samples.
The commands are `node tools/draw-bench.mjs --dpr 2 --quality full` and the same with `light`. The time between two
pictures at 60 a second is 16.7 ms.

| Ants | Field, Full | Field, Light | Nest, Full | Nest, Light |
|---|---|---|---|---|
| 200 | 2.8 / 2.9 / 3.0 | 0.7 / 0.7 / 0.8 | 5.7 / 5.7 / 5.4 | 5.4 / 4.2 / 4.1 |
| 1,000 | 3.1 / 4.0 / 3.9 | 0.8 / 0.9 / 0.9 | 8.9 / 5.6 / 4.7 | 7.1 / 6.1 / 4.7 |
| 5,000 | 4.0 / 6.2 / 7.2 | 1.2 / 1.3 / 1.4 | 8.2 / 7.0 / 4.7 | 7.1 / 5.8 / 5.2 |

So Light draws the field 3 to 5 times as fast on this laptop. In the nest it helps little, and in some views not at all.
Slower computers were not measured.

**No GPU.** Chrome says software WebGL [will soon fail](https://chromium.googlesource.com/chromium/src/+/main/docs/gpu/swiftshader.md), and one project measured it at [15 µs per instance](https://github.com/tilework-tech/opencoaster/pull/375). Test a spare canvas with `failIfMajorPerformanceCaveat: true` and check the renderer name. If either says software, use the existing Canvas 2D drawing.

## 5. Measuring

`./dev bench` builds `build/bench.html`, never published, holding both renderers.

1. **Scenes:** 1,000, 5,000 and 20,000 seeded ants, 35% outside, three zooms, both themes, density 1 and 2. The old renderer runs at 1× only.
2. **Cost without the 60 fps cap:** draw a frame 8 times, then read one pixel, which [waits for the GPU](https://developer.mozilla.org/en-US/docs/Web/API/WebGL_API/WebGL_best_practices). Repeat with 24. Cost is `(T24 - T8) / 16`.
3. **Repeat** 30 times: old, new, new, old. Report median, 95th percentile and renderer name. Rerun if halves differ by over 10%.
4. **Cross-check** with `EXT_disjoint_timer_query_webgl2`, in [70% of Chrome, almost no Firefox or Safari](https://web3dsurvey.com/webgl2/extensions/EXT_disjoint_timer_query_webgl2).
5. **Pictures:** seed 1155, ticks 1,800 and 5,400, three zooms, both themes, 390, 1440 and 1920 wide.

Run it on the UHD 630 laptop, not on a machine without a graphics card.

## 6. Accessibility

- **Reduced motion:** no blending, pulses, bursts or fades; legs hold one pose.
- **Flashing:** at most twice a second.
- **Contrast, calculated:** ants 8.1:1 or more on ground, 4.3:1 on full trails; the stones of a wall 3.1:1 or more, before light and shade (`web/wall-stones.test.mjs`). Light trail fills reach only 1.7:1, so contour lines carry them.
- **Colour blindness, simulated:** colonies stay far apart in all three types. Food and colony A come closest; edges and grains separate them.

## 7. Build order

| Step | Build | Passes when |
|---|---|---|
| **1. Ants** | Benchmark, sheets, walking, seeds, smooth movement, camera. Software uses today's Canvas 2D | Legs move at 1×; a stranger tells A from B in grey; 1,000 ants within 3 ms |
| **2. Trails, ground** | Contours, marks, tile | In grey, 4 of 5 people name colony and scent; at most 1 ms more |
| **3. Food, walls** | Grains, gaps, slabs | Heaps of 3, 40 and 200 show that many grains; touching heaps look separate |
| **4. Nest, life** | Mound, cutaway, queen, brood, deaths | Marks match counts up to 40; removing 10 ants leaves 10 bodies |
| **5. Levels** | Manual Full / Light setting | Light lowers backing size, drops shadows, shine and the close sheet; Full matches `main` pixel for pixel; simulation hash unchanged |
| **6. Defence** | Predators, fights, injury, alarm, carcasses | A fight shows at 1×; adding a test animal's art touches only `assets/` |

Every step also meets its budget, opens from disk and makes no requests.

## Not confirmed

- All budgets and any GPU or browser cost.
- WebP sizes: only PNG was measured.
- Queen and brood were tried as single pictures. Grappling, crumbs, alarm marks and the 1.6 swing were not tried.
- Blender, WebGPU and decoder figures are second-hand.

## Built: steps 1 and 2

`./dev bench` writes `build/bench.html`. Open it from disk and press **Run full**. It times `web/` against a frozen copy of the renderer at `38495aa`.

Changes from the plan above:

- **Sheets use 16 steps, not 32,** for surface direction, shade and coverage. With 32 the page passed 700 kB.
- **Crowded ants** get a ground-coloured rim, drawn from a blurred mip level of their own shape.
- **Resting ants** fade in from 3× to 4×, not 2.5× to 4×, until step 4 draws the roof.
- **Home marks** stop halving at 4×. At 8× they made a dense screen tone. Dots are small and faint at 1×. Crosses are 16 units apart, not 12, keep one size and darken with strength, because at 1× they looked like dots. On a phone A's dots were 1 pixel wide and could not be seen, so where the whole field is under 820 CSS pixels wide they are larger, darker and as far apart as the crosses.
- **Predators** are baked (`assets/predators.webp`) but not carried by the page until step 6.
- **Cells for later steps** (dead, grappling, queen, egg, larva, pupa, crumb, burst) are left empty. Raise `BUILT_STEP` in `assets/bake.mjs` to bake them.
- **Legs** have three parts with round joints (close sheet). The field sheet keeps two thick parts.
- `?draw=webgl` in the address uses WebGL2 even where there is no GPU.

Food grains (the food part of step 3), the A and B nest labels, the manual Drawing setting (`Full` / `Light`), and `node tools/draw-bench.mjs` are built too.

`node bench/capture.mjs` takes the launch pictures. It needs Node 22 and Google Chrome, and refuses to run without a graphics card.

Not built yet: nest roof and cutaway on the field, queen and brood on the field, dead ant bodies, and the remaining parts of step 6 (predator art, alarm, carcasses). Fights, injured ants and the beetle are
drawn simply, over the field (`web/fights.js`), not with the sprite art designed here. Automatic level switching and a Canvas 2D rewrite were deliberately left out (see section 4).

## Measured: steps 1 and 2

At `ab68a73`, AMD Radeon Pro 560X (Metal), WebGL2, 30 samples. Median milliseconds per frame, before / now. **The medians come from one run, and 24 of the 36 rows were marked unstable**, so treat differences under about 30% as noise. Food grains and nest labels were added after this run.

| Ants | Density | 1× | 3× | 8× |
|---|---|---|---|---|
| 1,000 | 1 | 4.77 / 2.44 | 4.92 / 2.51 | 4.30 / 2.03 |
| 5,000 | 1 | 4.13 / 2.20 | 4.50 / 2.29 | 4.45 / 4.05 |
| 20,000 | 1 | 5.02 / 3.58 | 6.99 / 4.44 | 5.18 / 8.95 |
| 1,000 | 2 | 18.14 / 8.10 | 15.52 / 9.07 | 12.20 / 11.27 |
| 5,000 | 2 | 16.04 / 3.81 | 16.56 / 10.62 | 12.76 / 11.33 |
| 20,000 | 2 | 17.26 / 12.80 | 23.54 / 25.34 | 22.84 / 30.34 |

The table is the light theme. Dark was similar; at 20,000 ants and density 2 it measured 15.04 / 15.91, 19.14 / 25.12 and 24.47 / 30.98.

- Up to 5,000 ants, the Arena's limit, the new drawing was faster in every case. The colony tab now allows 20,000.
- 1,000 ants at density 1 is under the 3 ms target of step 1.
- It was slower only at 20,000 ants. No work on that is needed for the launch.
