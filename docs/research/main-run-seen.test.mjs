import test from "node:test";
import assert from "node:assert/strict";

import { isCopy, unfenced } from "./main-run-seen.mjs";

const setup = (more = {}) => ({
  format: 2, name: "a", body: { speed: 0.5, scent: 1, sense_distance: 0.5 }, start: { outside: 0.4 },
  nest: [{ if: ["hungry_larvae > 0.3", "losses < 4"], do: { outside: 0.2 }, for: 20, why: "x" }], ...more,
});
const rule = (more) => ({ nest: [{ ...setup().nest[0], ...more }] });

test("a copy has the same rules, and every number within 2% of its range", () => {
  assert.ok(isCopy(setup(), setup({ name: "b", why: "other words" })));
  assert.ok(isCopy(setup(), setup({ body: { speed: 0.52, scent: 1.04, sense_distance: 0.48 } })));
  assert.ok(!isCopy(setup(), setup({ body: { speed: 0.53, scent: 1, sense_distance: 0.5 } })));
  assert.ok(!isCopy(setup(), setup({ body: { speed: 0.5, scent: 1.05, sense_distance: 0.5 } })));
  assert.ok(!isCopy(setup(), setup({ start: { outside: 0.43 } })));
});

test("another rule, sense, sign or number in a rule is no copy", () => {
  assert.ok(!isCopy(setup(), setup({ nest: [] })));
  assert.ok(!isCopy(setup(), setup(rule({ if: ["hungry_larvae < 0.3", "losses < 4"] }))));
  assert.ok(!isCopy(setup(), setup(rule({ if: ["losses < 4", "hungry_larvae > 0.3"] }))));
  assert.ok(!isCopy(setup(), setup(rule({ if: ["hungry_larvae > 0.35", "losses < 4"] }))));
  assert.ok(isCopy(setup(), setup(rule({ for: 21 }))));
  assert.ok(!isCopy(setup(), setup(rule({ for: 22 }))));
});

test("a value that is not given is the default one", () => {
  const bare = { format: 2, name: "a", body: {}, start: { outside: 0.35 }, nest: [] };
  const full = { ...bare, body: { speed: 0.6, scent: 1, sense_distance: 0.55 } };
  assert.ok(isCopy(bare, full));
  assert.ok(isCopy(setup(rule({ for: undefined })), setup(rule({ for: 10 }))));
});

test("only a whole fence around the setup is cut", () => {
  assert.equal(unfenced('```json\n{"a": 1}\n```'), '{"a": 1}');
  assert.equal(unfenced('\n```\n{"a": 1}\n```\n'), '{"a": 1}');
  assert.equal(unfenced('{"a": 1}'), '{"a": 1}');
  assert.equal(unfenced('Here it is:\n```json\n{}\n```'), 'Here it is:\n```json\n{}\n```');
});
