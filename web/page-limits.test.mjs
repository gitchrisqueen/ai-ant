// Limits of the page that only the source can show without a browser: where the fast start ends, what
// completes the third step, and that one key press of Escape closes one thing.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync(new URL("./app.js", import.meta.url), "utf8");

test("the fast start never steps past its end and stops for any pointer or key action", () => {
  assert.match(app, /ticksBudget = Math\.min\(ticksBudget, FAST_TICKS - state\.worldTick\)/);
  assert.match(app, /for \(const type of \["pointerdown", "keydown", "click"\]\)/);
  assert.match(app, /if \(location\.hash \|\| location\.search \|\| document\.hidden \|\| prefersReducedMotion\?\.matches\) return;/);
});

test("removing ants completes its step only when there are fewer ants", () => {
  assert.match(app, /const missed = ok && removes && state\.world\.readAnts\(antsBuf\) >= ants;/);
});

test("one handler answers Escape: menu, keyboard help, settings, then the selected ant", () => {
  const handlers = app.split('window.addEventListener("keydown"').filter((part) => part.slice(0, 200).includes('"Escape"'));
  assert.equal(handlers.length, 1);
  const order = ["setMenu(false)", "setKeyHelp(false)", "setSettings(false)", "state.selectedAntId = -1"];
  const at = order.map((call) => handlers[0].indexOf(call));
  assert.ok(at.every((i, n) => i > (n ? at[n - 1] : -1)), `order ${at}`);
});
