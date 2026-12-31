// The match length was chosen on an older engine. Seed 1 was played again on the engine that has every feature
// of the world, with those features off, as the league plays. Every game must be the same.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';

const read = (name) =>
  gunzipSync(readFileSync(new URL(name, import.meta.url)))
    .toString()
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));

// The processor time and the engine's own hash may differ. Nothing else may.
const played = ({ cpu, engine, ...game }) => game;

test('seed 1 plays the same on the engine with every feature', () => {
  const before = new Map(read('match-length-games.jsonl.gz').map((game) => [game.key, game]));
  const again = read('match-length-repeat/seed-1.jsonl.gz');
  assert.equal(new Set(again.map((game) => game.key)).size, 400);
  assert.deepEqual([...new Set(again.map((game) => game.engine.slice(0, 12)))], ['39acf5011897']);
  for (const game of again) assert.deepEqual(played(game), played(before.get(game.key)), game.key);
});
