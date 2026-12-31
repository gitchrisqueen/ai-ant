// One thread of league rounds. A round is the Arena's own (web/arena-rounds.js): a world with two setups, one side
// each, or with one setup alone for the times of the five tasks (web/arena-tasks.js).
import { parentPort, workerData } from "node:worker_threads";

import * as arena from "../index.js";
import { loadArenaEngine } from "../loader.mjs";
import { createRound } from "../../web/arena-rounds.js";
import { worldTimes } from "../../web/arena-tasks.js";
import { WORLDS } from "../../web/arena-worlds.js";

const { modulePath, sha256, rules, matchRules, jobs } = workerData;

const loaded = await loadArenaEngine({ modulePath });
if (loaded.sha256 !== sha256) throw new Error("Engine module changed on disk while the run was in progress.");

parentPort.postMessage(
  jobs.map(({ index, entries, entry, ...row }) => {
    const done = { index, ...row, moduleSha256: loaded.sha256, rules };
    if (entry) return { ...done, times: worldTimes(arena, loaded.module, entry, row) };
    const world = WORLDS.find((w) => w.id === row.world);
    const round = createRound(arena, loaded.module, entries, { seed: row.seed, world, rules: matchRules });
    while (!round.step(600).done);
    return { ...done, sides: round.result().sides };
  }),
);
