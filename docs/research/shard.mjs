// The arguments a research script takes to run on GitHub's runners. See README.md here.
import { parseArgs } from "node:util";

/** Reads --shard i/n, --out file and --seeds 101,102. `mine` picks this shard's jobs from the full list. */
export function shardArgs(args = process.argv.slice(2)) {
  const options = { shard: { type: "string" }, out: { type: "string" }, seeds: { type: "string" } };
  const { values } = parseArgs({ args, options, strict: false });
  const shard = String(values.shard ?? "1/1");
  const [i, n] = shard.split("/").map(Number);
  if (!/^\d+\/\d+$/.test(shard) || i < 1 || i > n) throw new Error(`--shard takes i/n with 1 <= i <= n, not ${shard}`);
  const seeds = values.seeds ? String(values.seeds).split(",").map(Number) : null;
  return { i, n, out: values.out, seeds, mine: (jobs) => jobs.filter((_, at) => at % n === i - 1) };
}
