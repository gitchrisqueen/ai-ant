# web

The page, in plain JavaScript with no framework.

A new world has one queen in each colony: she lays every egg and workers never breed. The page has no control for this. A recording, results file or match link that says workers bred is refused. The stand-in has no queen.

| File | What it holds |
|---|---|
| `index.html`, `styles.css` | Layout and look |
| `comparison.js` | Break the colony: when the world is copied, cut, stepped and freed, and what the totals say |
| `recovery.js` | Break the colony: the circles that remove about half the ants outside, and the food of both worlds by second |
| `app.js` | Simulation loop, controls, inspector, Arena view |
| `colony-end.js` | Says that a colony died out, and stops ticks and frames when none is left |
| `arena-match.js`, `arena-view.js` | Arena sliders, watching a match, replaying a results file and match links |
| `arena-rounds.js` | Four rounds per match, the table and the winner |
| `arena-worlds.js`, `arena-route.js` | The four worlds, and the loads by gap in Two routes |
| `renderer.js`, `gl.js` | Draws the world with WebGL2 |
| `ground.js`, `food.js`, `ants.js`, `sheets.js` | What the renderer draws: ground and scent, food heaps, ants, and the baked ant pictures |
| `camera.js`, `motion.js`, `labels.js`, `stroke.js` | The view and its zoom, smooth walking, the letters beside the nests, and dragging a tool |
| `spider.js`, `visits.js` | The spider on the page, and the spiders that come by themselves |
| `fights.js` | The beetle, colonies at war and injured ants |
| `caterpillar.js` | The caterpillar: its drawing, its line on the field and its switch in Settings |
| `rain.js` | Rain and falling food: what the engine reports, the drawing, the counts and the switches |
| `surface.js`, `surface-draw.js` | How far a nest's ring reaches, which ants are inside, and the ground above the nest |
| `founding.js`, `family.js`, `family-view.js`, `nest-names.js` | A nest that splits, the family tree of nests, and what the nests are called |
| `hunger.js`, `harvest.js` | How fed a colony is, in words, and the panel of Two harvests |
| `nest.js`, `farm.js` | The panel for one nest, and the ant farm it draws while the ants dig, which every new colony does |
| `farm3d.js` | Optional tilted 3D WebGL2 view of the ant farm slab, drawn from the same live nest data |
| `nest-food.js` | The seeds in the nest's cells, and when to say there is no room for food |
| `charts.js` | Population and food chart, and the numbers behind the trait bars |
| `engine.js` | Loads the engine, or the stand-in when there is no module |
| `standin.js` | JavaScript stand-in with the same exports. It does not reproduce the engine's hashes |
| `recording.js`, `runlog.js`, `pending.js`, `link-notice.js` | Saving, reading and checking a recorded run, and what a shared link says |
| `settings.json` | Every setting in one file, for AI assistants |
| `strategy-rules.txt` | Every field and condition of a strategy entry |
| `settings.mjs`, `settings-guide.js`, `settings-measured.js` | The list of all settings, the measured numbers, and the guide made from both |
| `glossary.js` | The words the page uses, in one place |
| `ai-setup.js` | Copies the instructions for an AI assistant and uses its answer |
| `agent-tools.js` | Page tools for an AI agent in the browser ([docs/webmcp.md](../docs/webmcp.md)) |
| `arena-tasks.js` | The five timed tasks of the league and their goals |
| `standings.js` | The league table in the Arena view |
| `usage.js` | Counts a few actions and errors ([docs/usage-data.md](../docs/usage-data.md)) |
| `strategist-apply.js` | Applies a strategist's answer and records the commands that took effect |
| `home/` | The public home page, built at the site root. The simulation above is built under `simulation/` |
| `build-site.mjs` | Writes `build/site/` and `build/ai-ant.html` |
| `strategist/` | Optional scripted strategist and decision recorder for one colony |

From the repository root:

```bash
./dev site                                                # build
./play                                                    # serve build/site/ and open the simulation
node --test "web/**/*.test.js" "web/**/*.test.mjs"        # tests
```

A colony has died out when the engine counts no living ant and no egg, larva or pupa of it. When every colony has, the page runs no more ticks and asks for no more frames. It draws one frame when something changes the view. A watched match and a running replay are left to run to their own end.

The build depends on `core/` (the module), `scenarios/host.mjs` (the loader) and `arena/` (the Arena view).
The released `ai-ant.html` and the GitHub Pages site come from this build.
