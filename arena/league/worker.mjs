// One thread of league rounds. A round is the Arena's own (web/arena-rounds.js): a world, two setups, one side each.
import { parentPort, workerData } from "node:worker_threads";

import * as arena from "../index.js";
import { loadArenaEngine } from "../loader.mjs";
import { createRound } from "../../web/arena-rounds.js";
import { WORLDS } from "../../web/arena-worlds.js";

const { modulePath, sha256, rules, matchRules, jobs } = workerData;

const loaded = await loadArenaEngine({ modulePath });
if (loaded.sha256 !== sha256) throw new Error("Engine module changed on disk while the run was in progress.");

parentPort.postMessage(
  jobs.map(({ index, entries, ...row }) => {
    const world = WORLDS.find((w) => w.id === row.world);
    const round = createRound(arena, loaded.module, entries, { seed: row.seed, world, rules: matchRules });
    while (!round.step(600).done);
    return { index, ...row, moduleSha256: loaded.sha256, rules, sides: round.result().sides };
  }),
);
