# Tools for AI agents (WebMCP)

The simulation page offers five tools to an AI agent that works inside the visitor's browser, through
[WebMCP](https://developer.chrome.com/docs/ai/webmcp). **Few agents can use this today.** It needs a Chrome
setting that is off by default, and the interface is still changing.

## What an agent can do

| Tool | What it does | Limits |
|---|---|---|
| `get_colony_counts` | Reads each colony's counts, the tick, pause and speed | Changes nothing |
| `add_food` | Puts one heap of food on the field | Amount 32 to 320 |
| `draw_wall` | Draws one round piece of wall | Radius 8 to 80, not over a nest |
| `remove_ants` | Removes the ants in a circle | Radius 8 to 80 |
| `set_time` | Pauses, resumes or changes the speed | Speed 1, 4 or 16 |

The field is 1024 wide and 640 high. A number outside its limits is refused, not rounded into them. Refused
input changes nothing and returns one message.

Food, walls and removals go through the same function as a click, so they are in the saved file and the
colony link, and replay like a visitor's. As with a click, a change stops a replay that is running. Pause and
speed are not part of a recording.

## What an agent cannot do

It cannot restart the colony, change settings, erase walls or food, wipe scent, release a spider, save, load
or share a run, or change an Arena match. It cannot change the field after the colony has died out. The tools
send nothing anywhere, and their use is not counted ([usage data](usage-data.md)).

## How to try it

1. In Chrome, open `chrome://flags/#enable-webmcp-testing`, set it to **Enabled** and relaunch.
2. Open the [simulation](https://gitchrisqueen.github.io/ai-ant/simulation/), or run `./play` here.
3. Use an agent or extension that reads WebMCP tools. Without one, run this in the DevTools console:

```js
const tools = await document.modelContext.getTools();
tools.map((tool) => tool.name);
await document.modelContext.executeTool(tools.find((t) => t.name === "add_food"), { x: 300, y: 200, amount: 200 });
```

The downloaded single-file page (`ai-ant.html`) has no tools.

## Which interface

The page uses `document.modelContext.registerTool`, as in
[Chrome's imperative API page](https://developer.chrome.com/docs/ai/webmcp/imperative-api) (last updated
2026-11-26) and Chrome 156. The [draft](https://webmachinelearning.github.io/webmcp/) of 2026-12-29 names it
`window.toolManager` and shapes a tool differently. The page does not support that. If Chrome renames the
interface, change one line in `web/app.js`; if it also changes the shape of a tool, change `web/agent-tools.js`.
Both pages were read on 2026-12-31.

## How it is tested

`web/agent-tools.test.mjs` runs the same actions at the same ticks on five seeds, once by tool and once as a
button records them, and compares the world hashes. It also gives each tool bad input, and checks that
nothing is loaded in a browser without the interface. It uses a stand-in for the browser's interface. On
2026-12-31 (UTC) the page was also opened in Chrome 159 with the setting on: the five tools were listed, and four
of them answered a call from a script. No AI agent has been tried with the page yet.

## How to switch it off

In your browser, leave the flag at its default. On the site, remove the block in `web/app.js` that loads
`agent-tools.js`, the file itself, its test, and its line in `tools/release/published.txt`.

## Open step

- [ ] Chrome's trial would give visitors the tools without the flag. It needs a token registered for the site's
  address. None is registered and the page holds none.
