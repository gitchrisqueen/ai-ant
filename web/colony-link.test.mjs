// Sharing a living colony as a link. Needs build/ant.wasm: run ./dev wasm first.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadEngine } from "../scenarios/host.mjs";
import { createPending } from "./pending.js";
import { dropMatchAddress } from "./arena-match.js";
import {
  clockTime, howFar, keepFocus, leaveLink, linkGood, linkReplay, moduleBuild, openShared, sayCopied, tabStops,
  DIFFERS, LINK_CHECKING, LINK_STOPPED, NO_ENGINE, OTHER_VERSION, SAME_COLONY,
} from "./link-notice.js";
import { buildWorld, createCheck, decodeColonyLink, encodeColonyLink, readRecording, SETTINGS, startKeys, withDigging } from "./recording.js";
import { createReplay, createRunLog, runCommand, stepFrame } from "./runlog.js";

const engine = await loadEngine(readFileSync(new URL("../build/ant.wasm", import.meta.url)));
const size = { width: 1024, height: 640, maxAnts: 20000 };
const keys = { 1: 0.04, 2: 0.4, 3: 0.1, 4: 0.65, 5: 0.35, 6: 1, 7: 0.5, 9: 2 };
const startWith = (seed) => ({ seed, colonies: 2, brain0: 0, brain1: 1, adults: 100, keys });

function record(seed) {
  const start = startWith(seed);
  const world = buildWorld(engine, start, size);
  const log = createRunLog(start);
  // Food, a wall, then ants removed at one nest
  const commands = {
    30: { type: "input", kind: 1, x: 420.5, y: 200.25, value: 96 },
    90: { type: "input", kind: 2, x: 500, y: 320, value: 24 },
    600: { type: "input", kind: 4, x: 256, y: 320, value: 40 },
  };
  for (let tick = 0; tick < 900; tick++) {
    if (commands[tick]) assert.ok(log.apply(world, tick, commands[tick]), `seed ${seed}, tick ${tick}`);
    world.step(1);
  }
  const hash = String(world.hash());
  world.free();
  return { format: 1, start, commands: log.commands, endTick: 900, hash, strategists: [{ private: "log" }] };
}

function endsOnHash(saved) {
  const run = createCheck(engine, saved, size);
  let result;
  do result = run.step(64);
  while (!result.done);
  return result.ok;
}

test("for five seeds the link and the saved file end on the same hash", () => {
  for (const seed of [1, 1155, 2009, 31337, 4294967295]) {
    const saved = record(seed);
    const file = readRecording(JSON.stringify(saved), size).saved;
    const link = decodeColonyLink(encodeColonyLink(saved), size).saved;
    assert.equal(link.hash, file.hash);
    assert.deepEqual(link.commands, file.commands);
    assert.deepEqual(link.strategists, []);
    assert.ok(endsOnHash(file) && endsOnHash(link), `seed ${seed}`);
  }
});

test("a run too long for a link gives no link", () => {
  const saved = { format: 1, start: startWith(1), commands: [], endTick: 0, hash: "1", strategists: [] };
  const many = Array.from({ length: 200 }, () => ({ type: "set", colony: 0, key: 5, value: 0.5, tick: 0 }));
  assert.equal(encodeColonyLink({ ...saved, commands: many }), null);
  assert.equal(encodeColonyLink({ ...saved, endTick: 108001 }), null);
  assert.ok(encodeColonyLink({ ...saved, endTick: 108000 }));
});

test("a damaged or hostile link is refused with one message", () => {
  const good = { format: 1, start: startWith(1), commands: [], endTick: 0, hash: "1" };
  const link = (text) => `#colony=${Buffer.from(text).toString("base64url")}`;
  const whole = link(JSON.stringify(good));
  assert.equal(decodeColonyLink(whole, size).error, undefined);
  const bad = [
    "#colony=",
    "#colony=%%%",
    whole.slice(0, -5),
    `#colony=${"A".repeat(9000)}`,
    link("not JSON"),
    link("null"),
    link("[".repeat(5000)),
    link(JSON.stringify({ ...good, endTick: 108001 })),
    link(JSON.stringify({ ...good, start: { ...good.start, adults: 1e9 } })),
    link(JSON.stringify({ ...good, start: { ...good.start, keys: { ...keys, 9: 0 } } })),
    link(JSON.stringify({ ...good, commands: [{ type: "input", kind: 1, x: -1, y: 0, value: 1, tick: 0 }] })),
  ];
  const messages = new Set(bad.map((hash) => decodeColonyLink(hash, size).error));
  assert.equal(messages.size, 1);
  assert.match([...messages][0], /cannot be used.*Nothing was changed\.$/);
});

const blank = { format: 1, start: startWith(1), commands: [], endTick: 0, hash: "1" };
const hashLink = (saved) => `#colony=${Buffer.from(JSON.stringify(saved)).toString("base64url")}`;

test("many commands at one tick are set one at a time, so a hostile link cannot hold the page", () => {
  // The largest colonies, and as many mutation changes at tick 0 as a link holds: each one redraws every ant
  const commands = Array.from({ length: 80 }, (_, i) => ({ type: "set", colony: 0, key: 3, value: (i % 2) / 2, tick: 0 }));
  const hostile = { ...blank, start: { ...blank.start, adults: 10000 }, commands, endTick: 4 };
  const { saved } = decodeColonyLink(hashLink(hostile), size);
  assert.ok(saved, "the link is read");
  let sets = 0;
  const counted = {
    create: (spec) => {
      const world = engine.create(spec);
      return { ...world, set: (...args) => (sets++, world.set(...args)) };
    },
  };
  const run = createCheck(counted, saved, size);
  let before = sets;
  for (let i = 0; i < commands.length; i++) {
    assert.equal(run.step(4, () => true).done, false);
    assert.equal(sets - before, 1, `slice ${i}`);
    before = sets;
  }
  run.cancel();
});

test("the visitor's accepted change ends a check under way", () => {
  const busy = [];
  const pending = createPending((b) => busy.push(b));
  const line = { textContent: "", dataset: { idle: "Idle." } };
  const turn = pending.claim();
  pending.show(line);
  line.textContent = "Checking.";
  pending.edit(false); // refused by the engine: nothing to lose
  assert.ok(pending.current(turn));
  assert.equal(line.textContent, "Checking.");
  pending.edit(true);
  assert.equal(pending.current(turn), false);
  assert.match(line.textContent, /check stopped/);
  assert.equal(busy.at(-1), false);
  // cancelled without a reason: the line goes back to what it says when idle
  pending.show(line);
  pending.cancel();
  assert.equal(line.textContent, "Idle.");
  // with nothing under way, a change leaves every message alone
  line.textContent = "Kept.";
  pending.edit(true);
  assert.equal(line.textContent, "Kept.");
});

test("digging is a setting that a file may leave out, and is refused while the engine has none", () => {
  assert.deepEqual(SETTINGS[21], { lo: 0, hi: 1, whole: true, first: true, missing: 0, startOnly: true });
  const read = (saved) => readRecording(JSON.stringify(saved), size);
  assert.equal(read(blank).saved.start.keys[21], undefined);
  const digging = (value) => ({ ...blank, start: { ...blank.start, keys: { ...keys, 21: value } } });
  for (const bad of [-1, 2, 1.5, "1"]) assert.match(read(digging(bad)).error, /world settings/, String(bad));
  const set = { type: "set", colony: 0, key: 21, value: 1 };
  // as on main: digging is a start setting, never a command
  assert.match(read({ ...blank, endTick: 9, commands: [{ ...set, tick: 0 }] }).error, /setting out of range/);
  const world = buildWorld(engine, startWith(1), size);
  const engineDigs = world.set(0, 21, 1);
  world.free();
  if (engineDigs) return;
  for (const saved of [digging(1)]) {
    const result = createCheck(engine, read(saved).saved, size).step(4);
    assert.deepEqual([result.done, result.ok], [true, false]);
    assert.match(result.why, /digging/);
  }
});

test("only known fields pass, so an extra text cannot break Copy link", () => {
  const command = { type: "input", kind: 1, x: 100, y: 100, value: 8, tick: 0, note: "\u{1F41C}" };
  const saved = { ...blank, start: { ...blank.start, note: "\u{1F41C}" }, commands: [command] };
  const read = readRecording(JSON.stringify(saved), size).saved;
  assert.deepEqual(Object.keys(read.commands[0]), ["type", "kind", "x", "y", "value", "tick"]);
  assert.equal(read.start.note, undefined);
  assert.ok(encodeColonyLink(read).startsWith("#colony="));
});

test("many commands on the last tick end the replay on that tick and its hash, not a step later", () => {
  const endTick = 40;
  const source = buildWorld(engine, startWith(3), size);
  const log = createRunLog(startWith(3));
  source.step(endTick);
  for (let i = 0; i < 30; i++) assert.ok(log.apply(source, endTick, { type: "set", colony: 0, key: 5, value: (i % 10) / 10 }));
  const hash = String(source.hash());
  source.free();

  const world = buildWorld(engine, startWith(3), size);
  let replay = createReplay(log.commands, endTick);
  let tick = 0;
  let frames = 0;
  // One command a turn, as when each takes longer than the page's 12 ms
  const advance = () => {
    if (!replay?.settle(tick, (command) => assert.ok(runCommand(world, command)), () => true)) return;
    replay = null;
  };
  const paused = () => replay === null;
  const room = () => (replay ? replay.room(tick) : Infinity);
  const step = (ticks) => {
    world.step(ticks);
    tick += ticks;
  };
  while (replay) {
    stepFrame(4, { advance, paused, room, step });
    assert.ok(++frames < 200, "the replay ends");
  }
  assert.ok(frames > 20, "the last tick was spread over frames");
  assert.equal(tick, endTick);
  assert.equal(String(world.hash()), hash);
  world.free();
});

test("an accepted change ends a turn that has no status line yet, as while a file is being read", () => {
  const pending = createPending();
  const turn = pending.claim();
  pending.edit(false);
  assert.ok(pending.current(turn));
  pending.edit(true);
  assert.equal(pending.current(turn), false);
});

test("a check that throws is freed and leaves nothing under way", async () => {
  const busy = [];
  const pending = createPending((b) => busy.push(b));
  const turn = pending.claim();
  let freed = 0;
  const check = { cancel: () => freed++ };
  const line = { textContent: "" };
  const slice = () => {
    throw new Error("unreachable");
  };
  await assert.rejects(pending.run(turn, line, check, { slice, progress() {}, rest() {} }), /unreachable/);
  assert.equal(freed, 1);
  assert.equal(busy.at(-1), false);
  assert.equal(pending.line, null);
  // an abandoned turn is freed too, and gives no result
  const old = pending.claim();
  pending.claim();
  assert.equal(await pending.run(old, line, check, { slice, progress() {}, rest() {} }), null);
  assert.equal(freed, 2);
});

test("a new world starts without digging, which the page adds by the visitor's choice", () => {
  assert.deepEqual(Object.keys(startKeys()), ["1", "2", "3", "4", "5", "6", "7", "9"]);
  assert.equal(withDigging(startKeys(), true)[21], 1);
  assert.equal(21 in withDigging(startKeys(), false), false);
  for (const dig of [false, true]) {
    const world = buildWorld(engine, { ...startWith(1), keys: withDigging(startKeys(), dig) }, size);
    assert.ok(world);
    world.free();
  }
});

test("an oversized link that is otherwise a good recording is refused", () => {
  const good = JSON.stringify({ format: 1, start: startWith(1), commands: [], endTick: 0, hash: "1" });
  const link = (text) => `#colony=${Buffer.from(text).toString("base64url")}`;
  assert.equal(decodeColonyLink(link(good), size).error, undefined);
  // Spaces change nothing in the JSON, so only the length can refuse it
  assert.match(decodeColonyLink(link(good + " ".repeat(6000)), size).error, /too long/);
});

test("the link's message and its Stop button are outside Settings and every view, and said once", () => {
  const html = readFileSync(new URL("./index.html", import.meta.url), "utf8");
  // Between the header and <main>: nothing there is hidden with a view or with Settings, or made inert by the sheet
  const outside = html.slice(html.indexOf("</header>"), html.indexOf("<main>"));
  assert.match(outside, /<p id="link-status" role="status"><\/p>/);
  assert.match(outside, /id="btn-link-stop"/);
  // The tick count changes many times a second, so it stays out of what a screen reader is told
  assert.match(outside, /<span id="link-progress" aria-hidden="true">/);
});

test("the notice tells a visitor in plain words what goes on and what Stop does", () => {
  assert.match(LINK_CHECKING, /^Rebuilding the shared colony out of sight.* will appear here when ready\. If you stop, what you see now stays\.$/);
  assert.match(source("app.js"), /if \(status === linkStatus\) status\.textContent = LINK_CHECKING;/);
  assert.match(source("app.js"), /btnLinkStop\.addEventListener\("click", \(\) => pending\.cancel\(LINK_STOPPED\)\)/);
  assert.match(source("index.html"), /id="btn-link-stop" class="hidden">Stop opening the link<\/button>/);
  for (const said of [LINK_CHECKING, LINK_STOPPED, NO_ENGINE, OTHER_VERSION, DIFFERS, SAME_COLONY]) {
    assert.doesNotMatch(said, /engine|world|hash|stand-in/i);
  }
});

test("focus is handed on only when the notice's button that holds it goes away", () => {
  const page = { activeElement: null };
  const button = (shown) => {
    const el = { shown, disabled: false, getClientRects: () => (el.shown ? [1] : []), focus: () => (page.activeElement = el) };
    return el;
  };
  const [stop, close, field] = [button(true), button(false), button(true)];
  const notice = { contains: (el) => el === stop || el === close };
  const next = [close, null, field];
  stop.focus();
  keepFocus(notice, next, () => {}, page);
  assert.equal(page.activeElement, stop, "still there: nothing moves");
  keepFocus(notice, next, () => ([stop.shown, close.shown] = [false, true]), page);
  assert.equal(page.activeElement, close);
  keepFocus(notice, next, () => (close.shown = false), page);
  assert.equal(page.activeElement, field);
  keepFocus(notice, next, () => (field.shown = false), page);
  assert.equal(page.activeElement, field, "focus outside the notice is left alone");
});

const source = (name) => readFileSync(new URL(`./${name}`, import.meta.url), "utf8");

test("a heavy link is checked one tick at a time, so a slice is at most one tick over its time", () => {
  // The largest colonies, digging on and an hour long: under 300 characters of address
  const start = { ...startWith(1), adults: 10000, keys: { ...keys, 21: 1 } };
  const { saved } = decodeColonyLink(encodeColonyLink({ format: 1, start, commands: [], endTick: 108000, hash: "1" }), size);
  const ticks = [];
  const counted = { create: (spec) => ({ ...engine.create(spec), set: () => true, step: (n) => ticks.push(n) }) };
  const check = createCheck(counted, saved, size);
  assert.deepEqual([check.step(4, () => true).tick, check.step(4, () => true).tick], [1, 2]);
  assert.deepEqual(ticks, [1, 1]);
  check.cancel();
});

test("a check says how far it is, and a good link the time it replays to, as the page's clock shows it", () => {
  assert.equal(howFar(0, 108000, 0), "0.0% checked");
  // 300 ticks in 12 s: the other 107,700 take about 72 minutes
  assert.equal(howFar(300, 108000, 12000), "0.2% checked, about 72 min left");
  assert.equal(howFar(54000, 108000, 20000), "50% checked, about 20 s left");
  assert.equal(clockTime(470), "0:15");
  assert.equal(linkGood(108000), "The link is good. Replaying this colony up to 60:00.");
  assert.match(source("app.js"), /metricTime\.textContent = `\$\{clockTime\(tick\)\}/);
});

test("ending a watched match takes only a match link out of the address", () => {
  const dropped = (hash) => {
    const addresses = [];
    const history = { replaceState: (_state, _title, url) => addresses.push(url) };
    dropMatchAddress({ hash, pathname: "/simulation/", search: "" }, history);
    return addresses;
  };
  assert.deepEqual(dropped("#match=abc"), ["/simulation/"]);
  assert.deepEqual(dropped("#colony=abc"), []);
  assert.deepEqual(dropped(""), []);
  assert.match(source("arena-view.js"), /function end\(\) \{[^}]*dropMatchAddress\(location, history\);\s*\}/);
});

test("a late answer from the clipboard does not replace a newer link's message", async () => {
  const pending = createPending();
  const line = { textContent: "", dataset: {} };
  let answer;
  const copy = sayCopied(pending, () => new Promise((done) => (answer = done)), line);
  pending.claim(); // another link is followed
  line.textContent = "The newer link.";
  answer();
  await copy;
  assert.equal(line.textContent, "The newer link.");
  await sayCopied(pending, async () => {}, line);
  assert.equal(line.textContent, `Link copied. ${SAME_COLONY}`);
  await sayCopied(pending, () => Promise.reject(new Error("no clipboard")), line);
  assert.match(line.textContent, /^The link is in the address bar now/);
});

test("leaving a link's address clears its message and ends its check", () => {
  const pending = createPending();
  const line = { textContent: "", dataset: {} };
  for (const said of ["The link is good.", "This colony link cannot be used."]) {
    line.textContent = said;
    assert.equal(leaveLink(pending, line, "#colony=abc"), false);
    assert.equal(line.textContent, said);
    assert.equal(leaveLink(pending, line, ""), true);
    assert.equal(line.textContent, "");
  }
  const turn = pending.claim();
  pending.show(line);
  leaveLink(pending, line, "");
  assert.equal(pending.current(turn), false);
  // a file being loaded is not a link, and goes on
  const file = { textContent: "Checking the recording.", dataset: {} };
  const loading = pending.claim();
  pending.show(file);
  leaveLink(pending, line, "");
  assert.ok(pending.current(loading));
});

test("Tab goes round the notice's buttons as well as the sheet's controls", () => {
  const control = (name, shown = true) => ({ name, disabled: false, getClientRects: () => (shown ? [1] : []) });
  const root = (...controls) => ({ querySelectorAll: () => controls });
  const folded = { ...control("folded"), checkVisibility: () => false }; // in a closed section: a box, no focus
  const stops = tabStops(root(control("speed"), folded), root(control("Stop"), control("Close", false)));
  assert.deepEqual(stops.map((el) => el.name), ["speed", "Stop"]);
  assert.match(source("app.js"), /tabStops\(settings, document\.getElementById\("link-notice"\)\)/);
});

test("the line follows a link's replay to its end, or to the change that stopped it", () => {
  const line = { textContent: "" };
  const replay = linkReplay(470, line);
  assert.equal(line.textContent, "The link is good. Replaying this colony up to 0:15.");
  replay.finished(true);
  assert.equal(line.textContent, "This colony was replayed up to 0:15, as in the link.");
  linkReplay(470, line).stopped();
  assert.equal(line.textContent, "The replay stopped because the colony was changed.");
  linkReplay(470, line).finished(false);
  assert.match(line.textContent, /did not end with the colony in the link/);
  // A replay of no ticks is over as soon as it starts: nothing is left saying that it runs
  linkReplay(0, line).finished(true);
  assert.doesNotMatch(line.textContent, /Replaying/);
});

test("a closed or replaced line is not brought back by the replay's end", () => {
  const line = { textContent: "" };
  const replay = linkReplay(470, line);
  line.textContent = "";
  replay.finished(true);
  replay.stopped();
  assert.equal(line.textContent, "");
});

// Follows a link as the page does, with the real engine: the colony is shown only if the replay ends on its world
async function follow(saved, here) {
  const read = decodeColonyLink(encodeColonyLink(saved), size);
  const line = { textContent: "" };
  let shown = false;
  let replay;
  await openShared({
    read,
    here,
    line,
    replay(kept, how) {
      const check = createCheck(engine, kept, size);
      let result;
      do result = check.step(64);
      while (!result.done);
      if (!result.ok) return void (line.textContent = how.refusal);
      shown = true;
      replay = linkReplay(kept.endTick, line, how.note);
    },
  });
  const said = line.textContent;
  replay?.finished(true);
  return { shown, said, after: line.textContent };
}

test("a link from another engine version says so, and never shows another colony as the shared one", async () => {
  const here = "1111111111111111";
  const good = { ...record(1155), strategists: [] };
  const ours = await follow({ ...good, build: here }, here);
  assert.deepEqual([ours.shown, ours.said], [true, linkGood(good.endTick)]);
  assert.doesNotMatch(ours.after, /another version/);
  // Another version that runs it differently ends on another world
  const wrong = { ...good, hash: "1", build: "2222222222222222" };
  assert.deepEqual(await follow(wrong, here), { shown: false, said: OTHER_VERSION, after: OTHER_VERSION });
  // Another version whose settings this one does not know: the same message, not "damaged"
  const unknown = { ...good, start: { ...good.start, keys: { ...good.start.keys, 99: 1 } }, build: "2222222222222222" };
  assert.deepEqual(await follow(unknown, here), { shown: false, said: OTHER_VERSION, after: OTHER_VERSION });
  // Another version that happens to give the same world: that colony is the shared one, and the line says both
  const same = await follow({ ...good, build: "2222222222222222" }, here);
  assert.equal(same.shown, true);
  assert.match(same.said, /^It was made with another version of the simulation, and still gives the same colony\. The link is good/);
  // Still said when the replay is over, which for a short one is at once
  assert.match(same.after, /^It was made with another version .* This colony was replayed up to .*, as in the link\.$/);
  // The same version and another world: the link was altered
  assert.deepEqual(await follow({ ...good, hash: "1", build: here }, here), { shown: false, said: DIFFERS, after: DIFFERS });
  // A link that names no engine claims nothing about one
  assert.deepEqual(await follow({ ...good, hash: "1" }, here), { shown: false, said: DIFFERS, after: DIFFERS });
});

test("the digest a link carries names the module's bytes", async () => {
  const one = await moduleBuild(new Uint8Array([1, 2, 3]));
  assert.match(one, /^[0-9a-f]{16}$/);
  assert.notEqual(one, await moduleBuild(new Uint8Array([1, 2, 4])));
  assert.equal(await moduleBuild(new Uint8Array([1]), undefined), await moduleBuild(new Uint8Array([1])));
  assert.equal(await moduleBuild(new Uint8Array([1]), null), "");
});
