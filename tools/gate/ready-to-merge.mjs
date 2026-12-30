// Check again just before a squash merge, using the head and base printed by the full gate.
import { parseArgs } from "node:util";

import { checkMainCI, checkMerge, fetchHead, fetchMain, lookUp, openStops } from "./verify-pr.mjs";

const sha = /^[0-9a-f]{40}$/;
try {
  const { positionals, values: { head, "gate-base": gateBase } } = parseArgs({
    options: { head: { type: "string" }, "gate-base": { type: "string" } },
    allowPositionals: true,
  });
  const [number] = positionals;
  if (positionals.length !== 1 || !/^[1-9]\d*$/.test(number) || !sha.test(head) || !sha.test(gateBase)) {
    throw new Error("usage: node tools/gate/ready-to-merge.mjs <PR> --head <40 hex> --gate-base <40 hex>");
  }
  const pr = lookUp(number);
  if (pr.headRefOid !== head) throw new Error(`the head moved to ${pr.headRefOid}. Run the gate again.`);
  fetchHead(number, head);
  const stops = openStops();
  if (stops.length) throw new Error(`stopped by open issue ${stops.join(", ")}`);
  const main = fetchMain();
  checkMainCI();
  checkMerge(main, head, pr.body, { gateBase });
  console.log(`READY ${number} ${head} on ${main}`);
} catch (error) {
  console.error(`NOT READY: ${error.message.replace(/\s*\r?\n\s*/g, " ")}`);
  process.exitCode = 1;
}
