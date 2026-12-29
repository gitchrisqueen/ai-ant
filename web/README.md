# web

The page, in plain JavaScript with no framework.

<<<<<<< HEAD
A new world has one queen in each colony: she lays every egg and workers never breed. The page has no control for this. A recording or match link from when workers bred is refused. The stand-in has no queen.
=======
A new world has one queen in each colony: she lays every egg and workers never breed. The page has no control for this. A recording, results file or match link that says workers bred is refused. The stand-in has no queen.
>>>>>>> origin/main

| File | What it holds |
|---|---|
| `index.html`, `styles.css` | Layout and look |
| `app.js` | Simulation loop, controls, inspector, Arena view |
| `arena-match.js`, `arena-view.js` | Arena sliders, watching a match, replaying a results file and match links |
| `renderer.js` | Draws the world with WebGL2 |
| `charts.js` | Population, food and gene charts |
| `engine.js` | Loads the engine, or the stand-in when there is no module |
| `standin.js` | JavaScript stand-in with the same exports. It does not reproduce the engine's hashes |
| `strategist-apply.js` | Applies a strategist's answer and records the commands that took effect |
| `home/` | The public home page, built at the site root. The simulation above is built under `simulation/` |
| `build-site.mjs` | Writes `build/site/` and `build/ai-ant.html` |
| `strategist/` | Optional AI model that steers one colony |

From the repository root:

```bash
./dev site                                                # build
./play                                                    # serve build/site/ and open the simulation
node --test "web/**/*.test.js" "web/**/*.test.mjs"        # tests
```

The build depends on `core/` (the module), `scenarios/host.mjs` (the loader) and `arena/` (the Arena view).
The released `ai-ant.html` and the GitHub Pages site come from this build.
