// The end of the last nest with New nests on (key 45): an empty place writes no stats, so the page must not
// keep the last living values, and must not stop the world while a daughter nest lives.
import test from "node:test";
import assert from "node:assert/strict";
import { createColonyEnd } from "./colony-end.js";
import { NEST_RECORD_LEN } from "./engine.js";

const LIVE = [60, 30, 0, 0, 0, 114];

// One place 0, filled or empty; `nests` are the slots that still hold a nest.
function world({ place0, nests }) {
  return {
    readStats(colony, out) {
      if (colony !== 0 || !place0) return 0;
      out.set(place0);
      return 1;
    },
    readNests(buf) {
      nests.forEach((slot, i) => { buf[i * NEST_RECORD_LEN] = slot; buf[i * NEST_RECORD_LEN + 1] = slot + 1; });
      return nests.length;
    },
  };
}

function page() {
  const said = [];
  const el = () => ({ textContent: "", hidden: true, addEventListener() {} });
  const status = { set textContent(v) { if (v) said.push(v); } };
  const end = createColonyEnd({
    box: el(), text: el(), button: el(), field: el(), events: el(), status,
    loop() {}, formatTime: (tick) => `T${tick}`, statsLength: 24, onStop() {}, onResume() {}, onRestart() {},
    request() {},
  });
  return { end, said };
}

test("an empty first place while a daughter nest lives does not stop the world", () => {
  const { end, said } = page();
  assert.equal(end.check(world({ place0: LIVE, nests: [0] }), 1, true, 100), false);
  const later = world({ place0: null, nests: [2] });
  assert.equal(end.check(later, 1, true, 5000), false);
  assert.deepEqual(said, []);
});

test("the end of the last nest is said, in the tick that the world stopped at", () => {
  const { end, said } = page();
  const w = world({ place0: LIVE, nests: [0] });
  assert.equal(end.check(w, 1, true, 100), false);
  w.readStats = () => 0;
  w.readNests = () => 0;
  assert.equal(end.check(w, 1, true, 6810), true);
  assert.deepEqual(said, [
    "Every nest has died out. No ants, eggs or young were left by T6810. The simulation has stopped.",
  ]);
});

test("a world that never had a nest and no tick is not the end", () => {
  const { end } = page();
  const w = world({ place0: null, nests: [] });
  assert.equal(end.check(w, 1, true, 0), false);
});
