import assert from "node:assert/strict";
import { test } from "node:test";

import { shardArgs } from "./shard.mjs";

test("the shards share the jobs out: each job to exactly one", () => {
  const jobs = [...Array(23).keys()];
  const got = [1, 2, 3, 4].flatMap((i) => shardArgs(["--shard", `${i}/4`]).mine(jobs));
  assert.deepEqual(got.sort((a, b) => a - b), jobs);
});

test("without arguments a script does everything, and a bad shard is refused", () => {
  assert.deepEqual(shardArgs([]).mine([1, 2]), [1, 2]);
  assert.equal(shardArgs([]).seeds, null);
  const asked = shardArgs(["--shard", "2/2", "--out", "x.json", "--seeds", "101,102", "--report"]);
  assert.deepEqual([asked.i, asked.n, asked.out, asked.seeds], [2, 2, "x.json", [101, 102]]);
  for (const bad of ["0/2", "3/2", "1", "1/2/3", "a/b"]) {
    assert.throws(() => shardArgs(["--shard", bad]), /--shard/, bad);
  }
});
