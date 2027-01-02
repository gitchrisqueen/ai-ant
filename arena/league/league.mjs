#!/usr/bin/env node
// The Arena league: sort a pull request, play a new entry, write the standings. See README.md here.
//
// Entries are hostile input. Nothing from inside an entry file is printed: an entry is shown by its path,
// which must match ENTRY_PATH, and by values from fixed lists.
import { execFileSync } from "node:child_process";
import {
  appendFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";

import { checkEntryFileJson } from "../cli.mjs";
import { MAX_ENTRY_BYTES, QUICK_TOURNAMENT_SEEDS, canonicalEntryJson, checkEntry, computeRanking } from "../index.js";
import { loadArenaEngine } from "../loader.mjs";
import { readEntry } from "../scoring/rules.mjs";

const ROOT = resolve(import.meta.dirname, "..", "..");
const ENTRIES = "arena/league/entries";
// A folder is a GitHub login in lower case. 39 + "/" + 24 is the longest name the Arena takes (64).
const LOGIN = "[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?";
const NAME = "[a-z0-9][a-z0-9-]{1,22}[a-z0-9]";
const ENTRY_PATH = new RegExp(`^${ENTRIES}/(${LOGIN})/(${NAME})\\.json$`);

export const MAX_PER_FOLDER = 2;
export const MAX_OPPONENTS = 10;
// The number of the league's own rules: what a match is and how it is scored. Raise it when either changes.
// Results with another number, or from another engine, are never ranked with these. 2 was the match of issue 80.
// 3 plays every match with rules 2, so that both entry formats share one ranking; older results do not compare.
export const LEAGUE_RULES = 3;
// The engine's rules number of every league match (docs/contract.md, "Strategies with rules").
export const MATCH_RULES = 2;
export const PULL_REQUEST_SEEDS = Object.freeze([101, 202, 303]);
export const STANDINGS_SEEDS = QUICK_TOURNAMENT_SEEDS;
export const MADE_WITH = Object.freeze(["person", "ai-assisted", "ai"]);
const HOUSE = "house"; // the folder name shown for the shipped setups in arena/entries/
// The test stand-in for the engine (--fake), with the calls that rules 2 needs.
const FAKE_ENGINE = join(ROOT, "arena", "test", "fake_league.mjs");
// What a colony uses when an entry leaves a setting out (core/world.blood). A test holds these to the engine.
export const DEFAULT_SETTINGS = Object.freeze({ 5: 0.35, 6: 1, 7: 0.5 });
export const COPY_REFUSAL =
  "This setup plays exactly like one that is already in the Arena. Change something that changes how it plays.";

export class Refused extends Error {}
const refuse = (why) => {
  throw new Refused(why);
};
const ONE_PATH =
  `An Arena pull request changes exactly one file, ${ENTRIES}/<your login>/<name>.json, and nothing else.`;
const ONE_FILE = `${ONE_PATH} Split this pull request.`;

/**
 * One string for everything in a checked entry that changes play; the name, author, notes and why do not. A
 * strategy with rules is read as the engine gets it: founder genes, settings and rules. The rules brain (0) never
 * reads the network weights (genes 8 to 66) and the network brain (1) never reads genes 6 and 7. Genes left out
 * are not the same as any genes written down: the engine then varies each founder a little.
 */
export function playKey(entry) {
  const { brain, genes, settings = {}, nest = [] } = entry.format === 2 ? readEntry(canonicalEntryJson(entry)) : entry;
  const read = brain === 0 ? (i) => i < 8 : (i) => i < 6 || i >= 8;
  return JSON.stringify([
    brain,
    genes ? genes.filter((_, i) => read(i)).map(Math.fround) : null,
    Object.entries(DEFAULT_SETTINGS).map(([key, value]) => Math.fround(settings[key] ?? value)),
    nest.map(({ when, outside, hold }) => [when, Math.fround(outside), hold]),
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
  // Git would read a name that starts with a dash as one of its own options.
  if (`${base}`.startsWith("-") || `${head}`.startsWith("-")) throw new Error("A commit name cannot start with a dash.");
  const options = { cwd: root, maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] };
  const git = (...args) => execFileSync("git", args, options);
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
    const rule = 'The login is in lower case. The name is 3 to 24 characters of a-z, 0-9 and "-", ';
    // This pull request has one file, so do not tell the author to split it.
    refuse(`${ONE_PATH} ${rule}and does not start or end with "-".`);
  }
  const [, folder, name] = found;
  if (fork && folder !== String(login).toLowerCase()) {
    refuse("The folder must be your own GitHub login in lower case.");
  }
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
  const there = git("ls-tree", "-z", "--name-only", base, "--", `${ENTRIES}/${folder}/`)
    .toString("utf8")
    .split("\0")
    .filter(Boolean);
  if (there.length + 1 > MAX_PER_FOLDER) {
    refuse(`One folder holds at most ${MAX_PER_FOLDER} entries. Change one of yours instead.`);
  }
  return `${folder}/${name}`;
}

/** What the author says made the entry: a line "made-with: ai" in its notes or why. Never checked. */
export function madeWith(notes) {
  const lines = typeof notes === "string" ? notes.split("\n") : [];
  return MADE_WITH.find((value) => lines.includes(`made-with: ${value}`)) ?? "not said";
}

// The Arena needs one name per entry. The id replaces the name and author from the file.
function readSetup(file, id) {
  const stat = lstatSync(file);
  const checked = stat.isFile() && stat.size <= MAX_ENTRY_BYTES ? checkEntry(readFileSync(file)) : null;
  if (!checked?.ok) {
    throw new Error(`${id} is not a valid entry. Run: node arena/cli.mjs check ${JSON.stringify(file)}`);
  }
  const entry = { ...checked.entry, name: id, author: id.split("/")[0] };
  // The author's own words play no part in a match and are never printed.
  delete entry.notes;
  delete entry.why;
  return { id, entry, hash: checked.hash, madeWith: madeWith(checked.entry.notes ?? checked.entry.why) };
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
      if (folder === HOUSE || !ENTRY_PATH.test(path)) {
        throw new Error(`Unexpected file in ${ENTRIES}: ${JSON.stringify(`${folder}/${file ?? ""}`)}`);
      }
      league.push(readSetup(join(root, path), `${folder}/${file.slice(0, -5)}`));
    }
  }
  return { house, league };
}

// The worlds and the scoring are the Arena page's own. They are loaded only to play, because `check` in CI
// runs from a copy of arena/ alone.
const pageRules = () => Promise.all([import("../../web/arena-rounds.js"), import("../../web/arena-worlds.js")]);
const pageTasks = () => import("../../web/arena-tasks.js");

/** Every round of the pairs: each seed, each world, and each setup once on each side. */
export function schedule(pairs, seeds, worlds) {
  return pairs.flatMap(([a, b]) =>
    seeds.flatMap((seed) => worlds.flatMap((world) => [a, b].map((left) => ({ a, b, seed, world, left })))),
  );
}

const roundName = ({ a, b, seed, world, left }) => `${a} against ${b}, seed ${seed}, ${world}, ${left} on the left`;

/**
 * Throws unless the played rounds are the schedule, each exactly once, all from one engine and one rules number.
 * A count alone is not enough: a round played twice can hide a round that is missing.
 */
export function checkSchedule(planned, rows, moduleSha256) {
  const count = new Map(planned.map((round) => [roundName(round), 0]));
  const wrong = [];
  for (const row of rows) {
    const name = roundName(row);
    const other = row.moduleSha256 !== moduleSha256 || row.rules !== LEAGUE_RULES;
    if (other) wrong.push(`another engine or rules number: ${name}`);
    else if (!count.has(name)) wrong.push(`not in the schedule: ${name}`);
    else count.set(name, count.get(name) + 1);
  }
  for (const [name, n] of count) {
    if (n !== 1) wrong.push(`${n ? `played ${n} times` : "missing"}: ${name}`);
  }
  if (wrong.length) {
    const more = wrong.length > 20 ? `, and ${wrong.length - 20} more` : "";
    throw new Error(`Not ranked. ${wrong.slice(0, 20).join("; ")}${more}.`);
  }
}

const mean = (list) => list.reduce((sum, n) => sum + n, 0) / list.length;

/**
 * One match for each pair and seed, from checked rounds. The winner is whoever wins more worlds against each
 * other (issue 80). `tally` and `matchWinner` are the Arena page's. The solo rounds never decide, so the league
 * does not play them: the two rounds against each other stand in their places, and only `lead` is read.
 */
function matchesOf(rows, { tally, matchWinner }) {
  const matches = new Map();
  for (const row of rows) {
    const key = `${row.a} ${row.b} ${row.seed}`;
    if (!matches.has(key)) matches.set(key, []);
    matches.get(key).push(row);
  }
  return [...matches.values()].map((rounds) => {
    const { a, b, seed } = rounds[0];
    const worlds = [...new Set(rounds.map((r) => r.world))];
    const leads = worlds.map((world) => {
      const [first, second] = [a, b].map((left) => rounds.find((r) => r.world === world && r.left === left));
      return tally([first, second, first, second], first).lead;
    });
    const won = matchWinner(leads);
    const scoreA = won.side === "a" ? 1 : won.side === "b" ? 0 : 0.5;
    // A setup is the first of the two sides of a round when it is on the left.
    const of = (id, key) => rounds.map((r) => r.sides[r.left === id ? 0 : 1][key]);
    return {
      seed, a, b, scoreA, scoreB: 1 - scoreA, worldsA: won.a, worldsB: won.b, worldsDrawn: won.draws,
      foodA: mean(of(a, "food")), foodB: mean(of(b, "food")),
      aliveA: of(a, "ants").every((n) => n > 0), aliveB: of(b, "ants").every((n) => n > 0),
    };
  });
}

/** Plays a list of rounds on `jobs` threads and returns their rows in the order of the list. */
async function onThreads(list, engine, { jobs, fake, root }) {
  const count = Math.max(1, Math.min(jobs, list.length));
  const parts = await Promise.all(
    Array.from({ length: count }, (_, k) =>
      new Promise((done, fail) => {
        const worker = new Worker(new URL("./worker.mjs", import.meta.url), {
          workerData: {
            modulePath: fake ? FAKE_ENGINE : join(root, "build", "ant.wasm"),
            sha256: engine.sha256,
            rules: LEAGUE_RULES,
            matchRules: MATCH_RULES,
            jobs: list.filter((_, i) => i % count === k),
          },
        });
        worker.on("message", done);
        worker.on("error", fail);
        worker.on("exit", (code) => code && fail(new Error(`A match worker stopped with code ${code}.`)));
      }),
    ),
  );
  return parts.flat().sort((a, b) => a.index - b.index);
}

/**
 * Every setup alone in every world of the five tasks, on every seed. Returns, for each setup in the order given,
 * one `{ taskId: { time, reached } }` for each seed.
 */
export async function playAlone(setups, seeds, engine, { jobs = 2, fake = false, root = ROOT } = {}) {
  const { TASKS } = await pageTasks();
  const worlds = [...new Set(TASKS.map((task) => task.world))];
  const list = setups.flatMap(({ id, entry }) =>
    seeds.flatMap((seed) => worlds.map((world) => ({ id, entry, seed, world }))),
  ).map((job, index) => ({ index, ...job }));
  const rows = await onThreads(list, engine, { jobs, fake, root });
  const whole = rows.length === list.length && rows.every((row, i) =>
    row.index === i && row.moduleSha256 === engine.sha256 && row.rules === LEAGUE_RULES);
  if (!whole) throw new Error("Not ranked. A solo round is missing or came from another engine or rules number.");
  return setups.map((_, s) => seeds.map((__, n) => {
    const from = (s * seeds.length + n) * worlds.length;
    return Object.assign({}, ...rows.slice(from, from + worlds.length).map((row) => row.times));
  }));
}

/** Plays each pair's rounds on `jobs` threads, checks them against the schedule, and returns the matches. */
export async function playPairs(pairs, seeds, engine, { jobs = 2, fake = false, root = ROOT } = {}) {
  const [{ tally, matchWinner }, { WORLDS }] = await pageRules();
  const byId = new Map(pairs.flat().map((setup) => [setup.id, setup.entry]));
  const planned = schedule(pairs.map(([a, b]) => [a.id, b.id]), seeds, WORLDS.map((w) => w.id));
  const list = planned.map((round, index) => {
    const right = round.left === round.a ? round.b : round.a;
    return { index, ...round, entries: [byId.get(round.left), byId.get(right)] };
  });
  const rows = await onThreads(list, engine, { jobs, fake, root });
  checkSchedule(planned, rows, engine.sha256);
  return matchesOf(rows, { tally, matchWinner });
}

function loadEngineAt(root, fake) {
  return loadArenaEngine({ modulePath: fake ? FAKE_ENGINE : join(root, "build", "ant.wasm"), repoRoot: ROOT });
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

/**
 * Up to MAX_OPPONENTS: the top of the standings for this engine and these rules, then the shipped setups, then
 * other entries.
 */
export function opponents(id, setups, standings, sha256) {
  const all = new Map([...setups.house, ...setups.league].map((setup) => [setup.id, setup]));
  const same = standings?.engine?.moduleSha256 === sha256 && standings.engine.rules === LEAGUE_RULES;
  const ranked = same ? standings.rows.map((row) => row.entry) : [];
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
  const pairs = others.map((other) => [mine, other]);
  const matches = await playPairs(pairs, PULL_REQUEST_SEEDS, engine, { jobs, fake, root });

  const rows = others.map((other) => {
    const row = { other: other.id, wins: 0, draws: 0, losses: 0, worlds: 0, lost: 0, food: 0, theirs: 0, games: 0 };
    for (const match of matches) {
      if (match.b !== other.id) continue; // the new entry is always the first of the pair
      row[match.scoreA === 1 ? "wins" : match.scoreA === 0 ? "losses" : "draws"] += 1;
      row.worlds += match.worldsA;
      row.lost += match.worldsB;
      row.food += match.foodA;
      row.theirs += match.foodB;
      row.games += 1;
    }
    return row;
  });
  const sum = (key) => rows.reduce((total, row) => total + row[key], 0);
  const times = await timesTable(mine, setups, engine, { jobs, fake, root });
  return [
    `### Arena: ${id}`,
    "",
    `League rules ${LEAGUE_RULES} (every match with rules ${MATCH_RULES}), ` +
      `engine defaults ${defaultsVersion(root)}, module \`${engine.sha256}\`.`,
    `${matches.length} matches: seeds ${PULL_REQUEST_SEEDS.join(", ")}. ` +
      "A match is every world, with each setup once on each side.",
    `Made with (self-reported): ${mine.madeWith}.`,
    "",
    "| Against | Won | Drawn | Lost | Worlds won-lost | Your mean food | Their mean food |",
    "|---|---|---|---|---|---|---|",
    ...rows.map((r) => {
      const food = [r.food, r.theirs].map((total) => Math.round(total / r.games));
      return `| ${r.other} | ${r.wins} | ${r.draws} | ${r.losses} | ${r.worlds}-${r.lost} | ${food.join(" | ")} |`;
    }),
    "",
    `Total: ${sum("wins")} won, ${sum("draws")} drawn, ${sum("losses")} lost. ` +
      "A few matches are a first look, not a rank.",
    "",
    ...times,
  ].join("\n");
}

const oneDecimal = (n) => `${Math.round(n * 10) / 10}`;

/** The five times of a new entry beside those of the default colony, on the pull request's seeds. */
async function timesTable(mine, setups, engine, options) {
  const { TASKS } = await pageTasks();
  const base = setups.house.find((setup) => setup.id === `${HOUSE}/default-rules`);
  const both = base ? [mine, base] : [mine];
  const runs = await playAlone(both, PULL_REQUEST_SEEDS, engine, options);
  const cell = (seeds, id) => {
    const reached = seeds.filter((times) => times[id].reached).length;
    const time = `${oneDecimal(mean(seeds.map((times) => times[id].time)))} s`;
    if (reached === seeds.length) return time;
    return `${reached ? time : "not in time"} (${reached ? "not in time: " : ""}${reached} of ${seeds.length} reached)`;
  };
  return [
    "#### Five tasks, alone",
    "",
    `Each setup plays alone: seeds ${PULL_REQUEST_SEEDS.join(", ")}. Mean seconds, and less is better. ` +
      "A time not reached counts as all the time there was.",
    "",
    `| Task | ${both.map((setup) => setup.id).join(" | ")} |`,
    `|---|${both.map(() => "---|").join("")}`,
    ...TASKS.map((task) => `| ${task.name} | ${runs.map((seeds) => cell(seeds, task.id)).join(" | ")} |`),
    "",
    "Three seeds are a first look, not a rank. The five times are never added up, and they decide no match.",
    "",
  ];
}

/** The five rankings, each on its own, for standings.json. */
async function taskRankings(setups, seeds, engine, options) {
  const { TASKS, ranking } = await pageTasks();
  const runs = await playAlone(setups, seeds, engine, options);
  return TASKS.map(({ id, name, world, goal }) => ({
    id,
    name,
    world,
    goal,
    rows: ranking(setups.map((setup, s) => ({ entry: setup.id, times: runs[s].map((times) => times[id]) }))),
  }));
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
  const [, { WORLDS, WORLD_WIDTH, WORLD_HEIGHT, WORLD_TICKS }] = await pageRules();
  const worlds = WORLDS.map((w) => w.id);
  const tasks = await taskRankings(all, seeds, engine, { jobs, fake, root });
  const data = {
    date: made,
    engine: {
      rules: LEAGUE_RULES,
      matchRules: MATCH_RULES,
      defaultsVersion: defaultsVersion(root),
      moduleSha256: engine.sha256,
    },
    match: {
      width: WORLD_WIDTH,
      height: WORLD_HEIGHT,
      ticks: WORLD_TICKS,
      worlds,
      seeds: [...seeds],
      sidesPerWorld: 2,
      played: matches.length,
    },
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
    tasks,
  };
  const table = [
    "# Arena league standings",
    "",
    "Made by `node arena/league/league.mjs standings`. Do not edit by hand.",
    "",
    `Made on ${made} (UTC). League rules ${LEAGUE_RULES} (every match with rules ${MATCH_RULES}), ` +
      `engine defaults ${data.engine.defaultsVersion}, module \`${engine.sha256}\`.`,
    `Every setup played every other: ${matches.length} matches, seeds ${seeds.join(", ")}. ` +
      `A match is ${worlds.length} worlds, each on both sides. More worlds won wins it.`,
    "",
    "| Rank | Range (95%) | Entry | Rating (95% interval) | Won-drawn-lost | Mean food | Made with (self-reported) |",
    "|---|---|---|---|---|---|---|",
    ...data.rows.map((r) => {
      const [low, high] = r.eloCi.map(Math.round);
      const cells = [
        r.rank,
        `${r.rankRange[0]} to ${r.rankRange[1]}`,
        r.entry,
        `${Math.round(r.elo)} (${low} to ${high})`,
        `${r.wins}-${r.draws}-${r.losses}`,
        Math.round(r.meanFood),
        r.madeWith,
      ];
      return `| ${cells.join(" | ")} |`;
    }),
    "",
    "The range is the places a setup cannot be told apart from, pair by pair. `house/` setups ship with the Arena.",
    "",
    ...(await taskTables(tasks, seeds)),
  ].join("\n");
  return { json: `${JSON.stringify(data, null, 2)}\n`, markdown: table };
}

/** The five rankings as Markdown: one short table for each task. */
async function taskTables(tasks, seeds) {
  const { TASKS } = await pageTasks();
  return [
    "## Five tasks, each ranked by time",
    "",
    `Each setup played alone, on seeds ${seeds.join(", ")}. Seconds are the mean over the seeds, and less is better. ` +
      "A time not reached counts as all the time there was.",
    "The five times are never added up, and they decide no match.",
    "",
    ...tasks.flatMap(({ id, name, rows }) => {
      const first = rows.filter((row) => row.place === 1);
      const mark = first.some((row) => row.reached > 0) ? (first.length > 1 ? "shared fastest" : "fastest") : "";
      return [
        `### ${name}`,
        "",
        TASKS.find((task) => task.id === id).text,
        "",
        "| Place | Entry | Seconds | Reached |",
        "|---|---|---|---|",
        ...rows.map(({ place, entry, seconds, reached }) => {
          const time = reached ? oneDecimal(seconds) : "not in time";
          const at = place === 1 && mark ? `${place} (${mark})` : `${place}`;
          return `| ${at} | ${entry} | ${time} | ${reached} of ${seeds.length} |`;
        }),
        "",
      ];
    }),
    "Setups share a place when the difference is smaller than the noise between the seeds " +
      "(95% range of the difference from the leader of the group, paired by seed).",
    "A shared place does not mean equally fast: these seeds can't tell the setups apart. The leader is picked by its own " +
      "mean, and nothing is corrected for the number of setups or tasks, so some small gaps are chance. " +
      "The seeds are public and fixed, and other seeds can give another order.",
    "",
  ];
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
  } else if (command === "standings" && rest.length === 0 && Number.isInteger(jobs) && jobs > 0 && out) {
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

// Compared as real paths: Node resolves links in import.meta.url, and a macOS temp folder is behind one. A mismatch
// would make every command do nothing and exit 0.
if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  main(process.argv.slice(2)).catch((err) => {
    // Every message here is fixed text or has been through JSON.stringify.
    const plain = () => String(err?.message ?? err).replace(/[\x00-\x1f\x7f]/g, " ");
    const message = err instanceof Refused ? err.message : plain();
    console.error(process.env.GITHUB_ACTIONS ? `::error::${message}` : message);
    process.exitCode = 1;
  });
}
