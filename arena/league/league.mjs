#!/usr/bin/env node
// The Arena league: sort a pull request, play a new entry, write the standings. See README.md here.
//
// Entries are hostile input. Nothing from inside an entry file is printed: an entry is shown by its path,
// which must match ENTRY_PATH, and by values from fixed lists.
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { Worker } from "node:worker_threads";

import { checkEntryFileJson } from "../cli.mjs";
import { DEFAULT_MATCH_OPTIONS, MAX_ENTRY_BYTES, QUICK_TOURNAMENT_SEEDS, checkEntry, computeRanking } from "../index.js";
import { loadArenaEngine } from "../loader.mjs";

const ROOT = resolve(import.meta.dirname, "..", "..");
const ENTRIES = "arena/league/entries";
// A folder is a GitHub login in lower case. 39 + "/" + 24 is the longest name the Arena takes (64).
const LOGIN = "[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?";
const NAME = "[a-z0-9][a-z0-9-]{1,22}[a-z0-9]";
const ENTRY_PATH = new RegExp(`^${ENTRIES}/(${LOGIN})/(${NAME})\\.json$`);

export const MAX_PER_FOLDER = 2;
export const MAX_OPPONENTS = 10;
export const PULL_REQUEST_SEEDS = Object.freeze([101, 202, 303]);
export const STANDINGS_SEEDS = QUICK_TOURNAMENT_SEEDS;
export const MADE_WITH = Object.freeze(["person", "ai-assisted", "ai"]);
const HOUSE = "house"; // the folder name shown for the shipped setups in arena/entries/
// What a colony uses when an entry leaves a setting out (core/world.blood). A test holds these to the engine.
export const DEFAULT_SETTINGS = Object.freeze({ 5: 0.35, 6: 1, 7: 0.5 });
export const COPY_REFUSAL = "This setup plays exactly like one that is already in the Arena. Change something that changes how it plays.";

export class Refused extends Error {}
const refuse = (why) => {
  throw new Refused(why);
};
const ONE_FILE = `An Arena pull request changes exactly one file, ${ENTRIES}/<your login>/<name>.json, and nothing else. Split this pull request.`;

/**
 * One string for everything in a checked entry that changes play. The rules brain (0) never reads the network
 * weights (genes 8 to 66) and the network brain (1) never reads genes 6 and 7. Genes left out are not the same
 * as any genes written down: the engine then varies each founder a little.
 */
export function playKey({ brain, genes, settings = {} }) {
  const read = brain === 0 ? (i) => i < 8 : (i) => i < 6 || i >= 8;
  return JSON.stringify([
    brain,
    genes ? genes.filter((_, i) => read(i)).map(Math.fround) : null,
    Object.entries(DEFAULT_SETTINGS).map(([key, value]) => Math.fround(settings[key] ?? value)),
  ]);
}

/** The play keys of the shipped setups and of every entry at `commit`. */
function takenKeys(git, commit) {
  return new Set(
    git("ls-tree", "-r", "-z", commit, "--", "arena/entries", ENTRIES)
      .toString("utf8")
      .split("\0")
      .flatMap((record) => {
        const [info, path] = record.split("\t");
        const [mode, , blob] = info.split(" ");
        if (mode !== "100644" || !path.endsWith(".json")) return [];
        const checked = checkEntry(git("cat-file", "blob", blob));
        return checked.ok ? [playKey(checked.entry)] : [];
      }),
  );
}

// A rename moves entries without changing them: each new file is one that was removed, with the same bytes and mode.
function onlyRenames(changes) {
  const removed = changes.filter((change) => change.status === "D").map((change) => change.was);
  if (removed.length * 2 !== changes.length) return false;
  return changes.every((change) => {
    if (change.status === "D") return true;
    const at = change.status === "A" ? removed.indexOf(`${change.mode} ${change.blob}`) : -1;
    return at >= 0 && removed.splice(at, 1).length === 1;
  });
}

/**
 * Returns the id of the entry to play if the pull request adds one new entry and changes nothing else. A pull
 * request that adds no file under entries/, or only renames entries, is ordinary: null, and it gets the full checks.
 * Every other pull request that adds a file there is refused.
 * `fork` means the branch is in another repository, so the author may only add to their own folder. A branch
 * here was pushed by someone with write access, who may make a fork's pull request again.
 */
export function sortPullRequest(base, head, { login = "", fork = false, root = ROOT } = {}) {
  const git = (...args) => execFileSync("git", args, { cwd: root, maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });
  const raw = git("diff", "--no-renames", "--ignore-submodules=none", "--raw", "--abbrev=40", "-z", `${base}...${head}`)
    .toString("utf8")
    .split("\0");
  const changes = [];
  for (let i = 0; i + 1 < raw.length; i += 2) {
    const [oldMode, mode, oldBlob, blob, status] = raw[i].slice(1).split(" ");
    changes.push({ mode, blob, was: `${oldMode} ${oldBlob}`, status, path: raw[i + 1] });
  }
  const inEntries = ({ path }) => /^arena\/league\/entries\//i.test(path);
  const added = changes.find((change) => inEntries(change) && change.status === "A");
  if (!added || (changes.every(inEntries) && onlyRenames(changes))) return null;
  if (changes.length !== 1) refuse(ONE_FILE);

  const { mode, blob, path } = added;
  const found = ENTRY_PATH.exec(path);
  if (!found || found[1] === HOUSE) {
    refuse(`${ONE_FILE} The login is in lower case. The name is 3 to 24 characters of a-z, 0-9 and "-", and does not start or end with "-".`);
  }
  const [, folder, name] = found;
  if (fork && folder !== String(login).toLowerCase()) refuse("The folder must be your own GitHub login in lower case.");
  if (mode !== "100644") refuse("An entry is a plain file: not a link, not a submodule, not executable.");

  if (Number(git("cat-file", "-s", blob)) > MAX_ENTRY_BYTES) refuse(`An entry is at most ${MAX_ENTRY_BYTES} bytes.`);
  const work = mkdtempSync(join(tmpdir(), "ai-ant-entry-"));
  try {
    // The bytes come from git, so nothing on disk is followed.
    writeFileSync(join(work, "entry.json"), git("cat-file", "blob", blob));
    const checked = checkEntryFileJson(join(work, "entry.json"));
    if (!checked.ok) {
      const codes = checked.errors.map(({ code, field }) => (field ? `${code} (${field})` : code)).join(", ");
      refuse(`The entry checker refused the file: ${codes}. Run: node arena/cli.mjs check <your file>`);
    }
    const mine = checkEntry(readFileSync(join(work, "entry.json"))).entry;
    if (takenKeys(git, base).has(playKey(mine))) refuse(COPY_REFUSAL);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  // The merged folder is what the base branch has now, plus the new file.
  const there = git("ls-tree", "-z", "--name-only", base, "--", `${ENTRIES}/${folder}/`).toString("utf8").split("\0").filter(Boolean);
  if (there.length + 1 > MAX_PER_FOLDER) refuse(`One folder holds at most ${MAX_PER_FOLDER} entries. Change one of yours instead.`);
  return `${folder}/${name}`;
}

/** What the author says made the entry: a line "made-with: ai" in its notes. Never checked. */
export function madeWith(notes) {
  const lines = typeof notes === "string" ? notes.split("\n") : [];
  return MADE_WITH.find((value) => lines.includes(`made-with: ${value}`)) ?? "not said";
}

// The Arena needs one name per entry. The id replaces the name and author from the file.
function readSetup(file, id) {
  const stat = lstatSync(file);
  const checked = stat.isFile() && stat.size <= MAX_ENTRY_BYTES ? checkEntry(readFileSync(file)) : null;
  if (!checked?.ok) throw new Error(`${id} is not a valid entry. Run: node arena/cli.mjs check ${JSON.stringify(file)}`);
  const entry = { ...checked.entry, name: id, author: id.split("/")[0] };
  delete entry.notes;
  return { id, entry, hash: checked.hash, madeWith: madeWith(checked.entry.notes) };
}

/** The shipped setups and every league entry, as two sorted lists. Anything unexpected in the folder stops the run. */
export function readSetups(root = ROOT) {
  const house = readdirSync(join(root, "arena", "entries"))
    .filter((file) => file.endsWith(".json"))
    .sort()
    .map((file) => readSetup(join(root, "arena", "entries", file), `${HOUSE}/${file.slice(0, -5)}`));
  const league = [];
  const dir = join(root, ENTRIES);
  for (const folder of existsSync(dir) ? readdirSync(dir).sort() : []) {
    const inside = join(dir, folder);
    const files = lstatSync(inside).isDirectory() ? readdirSync(inside).sort() : [null];
    for (const file of files) {
      const path = `${ENTRIES}/${folder}/${file}`;
      if (folder === HOUSE || !ENTRY_PATH.test(path)) throw new Error(`Unexpected file in ${ENTRIES}: ${JSON.stringify(`${folder}/${file ?? ""}`)}`);
      league.push(readSetup(join(root, path), `${folder}/${file.slice(0, -5)}`));
    }
  }
  return { house, league };
}

/** Plays each pair on each seed with both sides, on `jobs` threads. The order of the result is fixed. */
export async function playPairs(pairs, seeds, engine, { jobs = 2, fake = false, root = ROOT } = {}) {
  const list = [];
  for (const [a, b] of pairs) {
    for (const seed of seeds) {
      for (const [x, y] of [[a, b], [b, a]]) {
        const { width, height, maxAnts, ticks } = DEFAULT_MATCH_OPTIONS;
        const matchOptions = { seed, width, height, maxAnts, ticks };
        list.push({ index: list.length, entryA: x.entry, entryB: y.entry, hashA: x.hash, hashB: y.hash, matchOptions });
      }
    }
  }
  const count = Math.max(1, Math.min(jobs, list.length));
  const parts = await Promise.all(
    Array.from({ length: count }, (_, k) =>
      new Promise((done, fail) => {
        const worker = new Worker(new URL("../worker.mjs", import.meta.url), {
          workerData: {
            useFake: fake,
            modulePath: fake ? undefined : join(root, "build", "ant.wasm"),
            sha256: engine.sha256,
            jobs: list.filter((_, i) => i % count === k),
          },
        });
        worker.on("message", done);
        worker.on("error", fail);
        worker.on("exit", (code) => code && fail(new Error(`A match worker stopped with code ${code}.`)));
      }),
    ),
  );
  return parts.flat().sort((a, b) => a.index - b.index).map(({ durationMs: _ignored, ...match }) => match);
}

function loadEngineAt(root, fake) {
  return loadArenaEngine(fake ? { useFake: true } : { modulePath: join(root, "build", "ant.wasm"), repoRoot: ROOT });
}

/** The standings file, or null if it is missing or cannot be used. It only decides who is played. */
export function readRanking(root = ROOT) {
  try {
    const data = JSON.parse(readFileSync(join(root, "arena", "league", "standings.json"), "utf8"));
    // One bad row, and the file is not used at all.
    const good = (row) => typeof row?.entry === "string" && row.entry !== "";
    return Array.isArray(data?.rows) && data.rows.every(good) ? data : null;
  } catch {
    return null;
  }
}

/** Up to MAX_OPPONENTS: the top of the standings for this engine, then the shipped setups, then other entries. */
export function opponents(id, setups, standings, sha256) {
  const all = new Map([...setups.house, ...setups.league].map((setup) => [setup.id, setup]));
  const ranked = standings?.engine?.moduleSha256 === sha256 ? standings.rows.map((row) => row.entry) : [];
  return [...new Set([...ranked, ...all.keys()])]
    .filter((other) => other !== id && all.has(other))
    .slice(0, MAX_OPPONENTS)
    .map((other) => all.get(other));
}

/** The matches of one entry pull request, as Markdown. */
export async function playEntry(id, { root = ROOT, jobs = 2, fake = false } = {}) {
  const setups = readSetups(root);
  const mine = setups.league.find((setup) => setup.id === id);
  if (!mine) throw new Error(`No such league entry: ${JSON.stringify(id)}`);
  const engine = await loadEngineAt(root, fake);
  const others = opponents(id, setups, readRanking(root), engine.sha256);
  if (!others.length) throw new Error(`There is no setup to play against ${JSON.stringify(id)}.`);
  const matches = await playPairs(others.map((other) => [mine, other]), PULL_REQUEST_SEEDS, engine, { jobs, fake, root });

  const rows = others.map((other) => {
    const row = { other: other.id, wins: 0, draws: 0, losses: 0, food: 0, theirs: 0, games: 0 };
    for (const match of matches) {
      if (match.a !== other.id && match.b !== other.id) continue;
      const first = match.a === id;
      const score = first ? match.scoreA : match.scoreB;
      row[score === 1 ? "wins" : score === 0 ? "losses" : "draws"] += 1;
      row.food += first ? match.foodA : match.foodB;
      row.theirs += first ? match.foodB : match.foodA;
      row.games += 1;
    }
    return row;
  });
  const sum = (key) => rows.reduce((total, row) => total + row[key], 0);
  return [
    `### Arena: ${id}`,
    "",
    `Engine defaults ${defaultsVersion(root)}, module \`${engine.sha256}\`. ${matches.length} matches: seeds ${PULL_REQUEST_SEEDS.join(", ")}, both sides.`,
    `Made with (self-reported): ${mine.madeWith}.`,
    "",
    "| Against | Won | Drawn | Lost | Your mean food | Their mean food |",
    "|---|---|---|---|---|---|",
    ...rows.map((r) => `| ${r.other} | ${r.wins} | ${r.draws} | ${r.losses} | ${Math.round(r.food / r.games)} | ${Math.round(r.theirs / r.games)} |`),
    "",
    `Total: ${sum("wins")} won, ${sum("draws")} drawn, ${sum("losses")} lost. A few matches are a first look, not a rank.`,
    "",
  ].join("\n");
}

function defaultsVersion(root) {
  return JSON.parse(readFileSync(join(root, "core", "defaults.json"), "utf8")).defaultsVersion;
}

/** Plays everyone against everyone from scratch, so no result of another engine can be mixed in. */
export async function standings({ root = ROOT, jobs = 2, fake = false, seeds = STANDINGS_SEEDS, date } = {}) {
  const made = date ?? new Date().toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(made)) throw new Error("A date looks like 2026-01-31.");
  const setups = readSetups(root);
  const all = [...setups.house, ...setups.league];
  const engine = await loadEngineAt(root, fake);
  const pairs = all.flatMap((a, i) => all.slice(i + 1).map((b) => [a, b]));
  const matches = await playPairs(pairs, seeds, engine, { jobs, fake, root });
  const { ranking } = computeRanking(all, matches, seeds, { anchorName: `${HOUSE}/default-rules` });
  const byId = new Map(all.map((setup) => [setup.id, setup]));
  const { width, height, maxAnts, ticks } = DEFAULT_MATCH_OPTIONS;
  const data = {
    date: made,
    engine: { defaultsVersion: defaultsVersion(root), moduleSha256: engine.sha256 },
    match: { width, height, maxAnts, ticks, seeds: [...seeds], sidesPerSeed: 2, played: matches.length },
    confidence: 0.95,
    rows: ranking.map((r, i) => ({
      rank: i + 1,
      rankRange: r.rankRange,
      entry: r.name,
      entrySha256: byId.get(r.name).hash,
      elo: r.elo,
      eloCi: r.eloCi,
      wins: r.wins,
      draws: r.draws,
      losses: r.losses,
      meanFood: r.meanFoodDelivered,
      madeWith: byId.get(r.name).madeWith,
    })),
  };
  const table = [
    "# Arena league standings",
    "",
    "Made by `node arena/league/league.mjs standings`. Do not edit by hand.",
    "",
    `Made on ${made} (UTC). Engine defaults ${data.engine.defaultsVersion}, module \`${engine.sha256}\`.`,
    `Every setup played every other: seeds ${seeds.join(", ")}, both sides, ${ticks} ticks, ${matches.length} matches.`,
    "",
    "| Rank | Range (95%) | Entry | Rating (95% interval) | Won-drawn-lost | Mean food | Made with (self-reported) |",
    "|---|---|---|---|---|---|---|",
    ...data.rows.map(
      (r) =>
        `| ${r.rank} | ${r.rankRange[0]} to ${r.rankRange[1]} | ${r.entry} | ${Math.round(r.elo)} (${Math.round(r.eloCi[0])} to ${Math.round(r.eloCi[1])}) | ${r.wins}-${r.draws}-${r.losses} | ${Math.round(r.meanFood)} | ${r.madeWith} |`,
    ),
    "",
    "The range is the places a setup cannot be told apart from, pair by pair. `house/` setups ship with the Arena.",
    "",
  ].join("\n");
  return { json: `${JSON.stringify(data, null, 2)}\n`, markdown: table };
}

const USAGE = `Usage, from the repository root. play and standings need build/ant.wasm (./dev wasm).
  node arena/league/league.mjs check <base> <head>      which lane is this change in, and is the entry accepted?
  node arena/league/league.mjs play <login>/<name>      the matches a pull request plays
  node arena/league/league.mjs standings [--out <dir>]  everyone against everyone
  --date <YYYY-MM-DD>  the date written in the standings (default today, UTC)
  --jobs <n>   matches at once (default 2)
In CI, check reads PR_LOGIN and PR_FORK.`;

async function main(argv) {
  const args = [...argv];
  const take = (flag) => {
    const at = args.indexOf(flag);
    return at < 0 ? undefined : (args.splice(at, 2)[1] ?? "");
  };
  const out = take("--out") ?? join(ROOT, "arena", "league");
  const jobs = Number(take("--jobs") ?? 2);
  const date = take("--date");
  const fake = args.includes("--fake"); // the test stand-in engine
  const [command, ...rest] = args.filter((a) => a !== "--fake");
  if (command === "check" && rest.length === 2) {
    // The repository it is run in, so that CI can run the copy of this file from the base commit.
    const options = { root: process.cwd(), login: process.env.PR_LOGIN, fork: process.env.PR_FORK === "true" };
    const entry = sortPullRequest(rest[0], rest[1], options);
    console.log(entry ? `Arena pull request accepted: ${entry}` : "Not a new Arena entry: the full checks apply.");
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `entry=${entry ?? ""}\n`);
  } else if (command === "play" && rest.length === 1 && Number.isInteger(jobs) && jobs > 0) {
    const report = await playEntry(rest[0], { jobs, fake });
    console.log(report);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, report);
  } else if (command === "standings" && rest.length === 0 && Number.isInteger(jobs) && jobs > 0) {
    const made = await standings({ jobs, fake, date });
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, "standings.json"), made.json);
    writeFileSync(join(out, "STANDINGS.md"), made.markdown);
    console.log(made.markdown);
  } else {
    console.error(USAGE);
    process.exitCode = 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).catch((err) => {
    // Every message here is fixed text or has been through JSON.stringify.
    const message = err instanceof Refused ? err.message : String(err?.message ?? err).replace(/[\x00-\x1f\x7f]/g, " ");
    console.error(process.env.GITHUB_ACTIONS ? `::error::${message}` : message);
    process.exitCode = 1;
  });
}
