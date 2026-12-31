import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { agentTools, mountAgentTools } from "./agent-tools.js";
import { buildWorld, createCheck, readRecording, startKeys } from "./recording.js";
import { createRunLog } from "./runlog.js";

const wasm = fileURLToPath(new URL("../build/ant.wasm", import.meta.url));
const engine = existsSync(wasm)
  ? await (await import("../scenarios/host.mjs")).loadEngine(readFileSync(wasm))
  : await (await import("./standin.js")).loadEngine();
const size = { width: 1024, height: 640, maxAnts: 5000 };

// A page as app.js hands it over, with its command() cut down to what reaches the world.
function makePage(seed = 1) {
  const start = { seed, colonies: 2, brain0: 0, brain1: 0, adults: 100, keys: startKeys() };
  const world = buildWorld(engine, start, size);
  const state = { world, run: createRunLog(start), worldTick: 0, colonies: 2, paused: false, speed: 1 };
  const page = {
    state,
    dead: false,
    command: (entry) => state.run.apply(state.world, state.worldTick, entry),
    setPaused: (p) => { state.paused = p; },
    setSpeed: (s) => { state.speed = s; },
    endFastStart: () => {},
    ended: () => page.dead,
  };
  const tools = Object.fromEntries(agentTools(page).map((t) => [t.name, t]));
  page.use = (name, input) => tools[name].execute(input);
  return page;
}

// The same things as a tool call, and as app.js records a click: food's value is four times the brush.
const ACTIONS = [
  { tick: 0, name: "add_food", input: { x: 300, y: 200, amount: 96 },
    click: { kind: 1, x: 300, y: 200, value: 24 * 4 } },
  { tick: 40, name: "draw_wall", input: { x: 250.5, y: 220, radius: 24 },
    click: { kind: 2, x: 250.5, y: 220, value: 24 } },
  { tick: 120, name: "remove_ants", input: { x: 256, y: 320, radius: 80 },
    click: { kind: 4, x: 256, y: 320, value: 80 } },
];

async function run(seed, act) {
  const page = makePage(seed);
  const { state } = page;
  for (; state.worldTick < 300; state.worldTick++) {
    for (const action of ACTIONS) if (action.tick === state.worldTick) await act(page, action);
    state.world.step(1);
  }
  const { start, commands } = state.run;
  return { format: 1, start, commands, endTick: 300, hash: String(state.world.hash()), strategists: [] };
}

test("by tool and by button, the same actions end on the same world, and the file replays", async () => {
  for (const seed of [1, 2, 1155, 4096, 4294967295]) {
    const byTool = await run(seed, (page, { name, input }) => page.use(name, input));
    const byButton = await run(seed, (page, { click }) => page.command({ type: "input", ...click }));
    assert.equal(byTool.commands.length, ACTIONS.length);
    assert.deepEqual(byTool.commands, byButton.commands);
    assert.equal(byTool.hash, byButton.hash);
    const { saved, error } = readRecording(JSON.stringify(byTool), size);
    assert.equal(error, undefined);
    const check = createCheck(engine, saved, size);
    assert.equal(check.step(saved.endTick).ok, true);
  }
});

// Refused input gives one message, records nothing and leaves the world, pause and speed alone.
async function refuses(name, inputs) {
  const page = makePage();
  const hash = String(page.state.world.hash());
  for (const input of inputs) {
    assert.match(await page.use(name, input), /Nothing changed\.$/, `${name} ${JSON.stringify(input)}`);
  }
  assert.equal(page.state.run.commands.length, 0);
  assert.equal(String(page.state.world.hash()), hash);
  assert.deepEqual([page.state.paused, page.state.speed], [false, 1]);
}

const badPlace = (size) => [
  null, [], "text", {}, { x: 1, y: 1 },
  { x: -1, y: 1, ...size }, { x: 1025, y: 1, ...size }, { x: 1, y: 641, ...size },
  { x: "5", y: 1, ...size }, { x: NaN, y: 1, ...size }, { x: 1, y: 1, ...size, extra: 1 },
];

test("get_colony_counts refuses input, and otherwise reads both colonies", async () => {
  await refuses("get_colony_counts", [null, { colony: 0 }]);
  const counts = await makePage().use("get_colony_counts", {});
  assert.deepEqual(counts.colonies.map((c) => c.ants), [100, 100]);
});

test("add_food refuses bad input", async () => {
  await refuses("add_food", [...badPlace({ amount: 100 }), { x: 1, y: 1, amount: 31 }, { x: 1, y: 1, amount: 321 }]);
});

test("draw_wall refuses bad input", async () => {
  await refuses("draw_wall", [...badPlace({ radius: 20 }), { x: 1, y: 1, radius: 7 }, { x: 1, y: 1, radius: 81 }]);
});

test("remove_ants refuses bad input", async () => {
  await refuses("remove_ants", [...badPlace({ radius: 20 }), { x: 1, y: 1, radius: Infinity }]);
});

test("set_time refuses bad input", async () => {
  await refuses("set_time", [null, {}, { speed: 2 }, { speed: "4" }, { paused: "yes" }, { paused: true, speed: 3 }]);
});

test("set_time pauses and sets the speed, and remove_ants says how many went", async () => {
  const page = makePage();
  assert.equal(await page.use("set_time", { paused: true, speed: 16 }), "The simulation is paused at 16 times speed.");
  assert.match(await page.use("remove_ants", { x: 256, y: 320, radius: 80 }), /^Ants removed: [1-9]\d*\.$/);
});

test("a match on the field and a dead colony are not changed", async () => {
  for (const spoil of [(page) => { page.state.watch = {}; }, (page) => { page.dead = true; }]) {
    const page = makePage();
    spoil(page);
    for (const { name, input } of ACTIONS) assert.match(await page.use(name, input), /Nothing changed\.$/);
    assert.equal(page.state.run.commands.length, 0);
  }
});

test("the five tools are registered, and one refusal does not stop the rest", async (t) => {
  const warn = t.mock.method(console, "warn", () => {});
  const names = [];
  await mountAgentTools({
    registerTool: async (tool) => {
      if (tool.name === "add_food") throw new Error("no");
      names.push(tool.name);
    },
  }, makePage());
  assert.deepEqual(names, ["get_colony_counts", "draw_wall", "remove_ants", "set_time"]);
  assert.equal(warn.mock.callCount(), 1);
});

test("without the interface the page loads and does nothing more", () => {
  const app = readFileSync(new URL("./app.js", import.meta.url), "utf8");
  assert.equal(/from "\.\/agent-tools\.js"/.test(app), false);
  const block = app.match(/const modelContext = document\.modelContext;\n {2}if \(modelContext[\s\S]*?\n {2}\}\n/)[0];
  const calls = [];
  const handed = ["state", "command", "setPaused", "setSpeed", "endFastStart"];
  const load = new Function("document", "location", "requestAnimationFrame", ...handed, block);
  const frame = () => calls.push("frame");
  load({}, { protocol: "https:" }, frame);
  load({ modelContext: {} }, { protocol: "file:" }, frame);
  assert.deepEqual(calls, []);
  load({ modelContext: {} }, { protocol: "https:" }, frame);
  assert.deepEqual(calls, ["frame"]);
});
