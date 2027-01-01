#!/usr/bin/env node
// What the main run needs after the blind answers of ask.mjs (docs/research/main-run-plan.md).
//   node arena/bench/tries.mjs tries --dir <folder> --models <file.json> --practice-key-file <file>
//     --test-fingerprint <sha256> --max-usd <dollars> [--per-world 6] [--matches build/bench-practice] [--hours 24]
//     [--timeout 600] [--retry-wait 5]                                             (needs ./dev wasm first)
//   node arena/bench/tries.mjs estimate --dir <folder> --models <file.json> --answers <n> --max-usd <dollars>
//   node arena/bench/tries.mjs join --dir <folder> --models <file.json> --answers <n> --scores <file>
//     --without-rules <file> --out <file>            or, for the repeat: --blind-only --scores <file> --out <file>
//   node arena/bench/tries.mjs publish --dir <folder> --out <new folder> [--models <file.json>]
// Exit codes: 2, an error or a model that is out; 4 (tries), the next call could pass --max-usd.
//
// THE TEST KEY IS NEVER READ HERE. `tries` gets its fingerprint, which is public, to refuse it as the practice key.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { WORLDS } from "../../web/arena-worlds.js";
import {
  ANSWER_FILE, Stop, TEXT_FILE, answer, checkFolder, entryOf, json, keyOf, locked, pad, positive, readJson, readModels,
  readReply, scorer, scoresOf, spentIn, whole, whyOut,
} from "./ask.mjs";
import { MAX_SEEDS_PER_WORLD, USED_SEEDS, fingerprint, readKeyFile, seedsFromKey } from "./worlds.mjs";

export const TRIES = [2, 3, 4];
export const PRACTICE_PER_WORLD = 6;
const MEAL = 1;
const WORDS = { 3: "three", 6: "six" };
const ASK_AGAIN = "You may answer again. Of all your answers, the one with the best average counts.\n"
  + "Reply with one JSON object and nothing else.";
/** Stands for a reply without text in the conversation: some services refuse an empty message. */
export const NO_TEXT = "(empty reply)";

const sha256 = (data) => createHash("sha256").update(data).digest("hex");
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const usd = (x) => `$${x.toFixed(4)}`;

const need = (args, command, names) => {
  for (const name of names) if (args[name] === undefined) throw new Error(`${command} needs --${name}`);
};
const within = (parent, path) => {
  const inside = relative(resolve(parent), resolve(path));
  return !isAbsolute(inside) && inside !== ".." && !inside.startsWith(`..${sep}`);
};
const blindName = (model, i) => `${model.slug}-${pad(i)}`;
const tryName = (model, i, k) => `${blindName(model, i)}-try${k}`;
/** The numbers of the saved blind answers of a model, lowest first. */
const numbers = (dir, model) => readdirSync(dir).map((f) => ANSWER_FILE.exec(f))
  .filter((m) => m?.[1] === model.slug).map((m) => Number(m[2])).sort((a, b) => a - b);

// ---- tries ----

/** The message after an answer. `of` is its record, with `practice` and, if accepted, `practiceWorlds`. */
export function message(of, perWorld) {
  if (!of.accepted) {
    return `The checker refused your setup: ${of.checkerMessage.replace(/\.$/, "")}. It scores 0.\n${ASK_AGAIN}`;
  }
  const worlds = WORLDS.map((w) => `${w.name}: ${Math.round(of.practiceWorlds[w.id])}.`).join(" ");
  return `Your setup played ${perWorld * WORLDS.length} practice rounds, ${WORDS[perWorld] ?? perWorld} in each `
    + `world. A default colony gets about 1,000. More is better.\n${worlds} Average: ${Math.round(of.practice)}.\n`
    + ASK_AGAIN;
}

export async function tries(args, env = process.env, log = console.log) {
  need(args, "tries", ["dir", "models", "practice-key-file", "test-fingerprint", "max-usd"]);
  const testPrint = args["test-fingerprint"].toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(testPrint)) throw new Error("--test-fingerprint is 64 hex characters");
  const key = readKeyFile(args["practice-key-file"]);
  const print = fingerprint(key);
  if (print === testPrint) throw new Error("that is the TEST key. Tries take the practice key. Nothing was sent");

  const models = readModels(readFileSync(args.models, "utf8"));
  const perWorld = whole(args["per-world"] ?? PRACTICE_PER_WORLD, "--per-world", 1, MAX_SEEDS_PER_WORLD);
  const retryWait = Number(args["retry-wait"] ?? 5);
  if (!(retryWait >= 0)) throw new Error("--retry-wait is 0 or more seconds");
  const bytes = readFileSync(new URL(`../../${TEXT_FILE}`, import.meta.url));
  const o = { dir: args.dir, maxUsd: positive(args["max-usd"], "--max-usd"), retryWait, log, keys: {},
    seconds: positive(args.timeout ?? 600, "--timeout"), text: bytes.toString("utf8"), textSha: sha256(bytes) };

  const blind = models.flatMap((m) => numbers(o.dir, m)
    .map((i) => ({ model: m, i, record: readJson(join(o.dir, `${blindName(m, i)}.json`)) })));
  if (!blind.length) throw new Error("--dir holds no blind answer of these models: run ask.mjs first");
  const limits = [...new Set(blind.map((a) => a.record.request.maxOutput))];
  if (limits.length > 1) throw new Error("the blind answers have different output limits");
  const efforts = [...new Set(blind.map((a) => a.record.request.effort))];
  if (efforts.length > 1) throw new Error("the blind answers have different efforts");
  o.maxOutput = limits[0];
  o.effort = efforts[0];
  checkFolder(o.dir, models, o.textSha, o.maxOutput, o.effort);
  if (blind.some((a) => a.record.textSha256 !== o.textSha)) throw new Error("the blind answers are to another text");

  const seeds = seedsFromKey(key, USED_SEEDS, perWorld);
  const places = WORLDS.flatMap((w) => seeds[w.id].map((seed) => [w.id, seed]));
  const { sha, matches } = await scorer(args.matches ?? "build/bench-practice",
    { meal: MEAL, hours: positive(args.hours ?? 24, "--hours") });
  const practiceOf = (content) => {
    const entry = entryOf(content);
    if (!entry) return { practice: 0 };
    const [values] = scoresOf(matches, [entry], places);
    const practiceWorlds = Object.fromEntries(WORLDS.map((w, n) =>
      [w.id, mean(values.slice(n * perWorld, (n + 1) * perWorld))]));
    return { practice: mean(values), practiceWorlds };
  };
  // A try saved with another practice key, number of seeds or engine would mix two scales.
  const same = { practiceFingerprint: print, practiceSeeds: seeds, engineSha256: sha };
  for (const file of readdirSync(o.dir).filter((f) => /-\d{3}-try[234]\.json$/.test(f))) {
    const saved = readJson(join(o.dir, file));
    if (Object.entries(same).some(([k, v]) => JSON.stringify(saved[k]) !== JSON.stringify(v))) {
      throw new Error(`${file} was made with another practice key, --per-world or engine`);
    }
  }
  const content = (r) => (r.status === "reply" ? readReply(r.rawReply).content : "");

  /** One try of one blind answer, if it is still to be asked. */
  async function one({ model, i, record }, k) {
    const name = tryName(model, i, k);
    if (record.status === "no-answer" || existsSync(join(o.dir, `${name}.json`)) || whyOut(o.dir, model)) return;
    // The conversation so far, from the saved files alone.
    let last = { ...record, ...practiceOf(content(record)) };
    const messages = [{ role: "user", content: o.text }];
    const say = () => messages.push({ role: "assistant", content: content(last) || NO_TEXT },
      { role: "user", content: message(last, perWorld) });
    say();
    for (let j = 2; j < k; j++) {
      const before = readJson(join(o.dir, `${tryName(model, i, j)}.json`));
      // A try without a reply adds nothing: the next one asks with the same conversation.
      if (before.status === "no-answer") continue;
      last = before;
      say();
    }
    o.keys[model.keyEnv] ??= keyOf(model, env);
    await answer(model, i, o, {
      name,
      messages,
      more: (reply) => ({
        try: k, shown: { practice: last.practice, message: messages.at(-1).content }, ...practiceOf(reply), ...same,
      }),
    });
    const why = whyOut(o.dir, model);
    if (why) gone.push(`${model.name} is out: ${why}. Nothing more was sent to it.`);
  }

  const gone = [];
  for (const m of models) {
    const why = whyOut(o.dir, m);
    if (why) log(`${m.name} is out: ${why}. Nothing is sent to it`);
  }
  await locked(o.dir, async () => {
    // Round by answer number: a stop for money leaves whole chains, about as many for each model.
    for (const i of [...new Set(blind.map((a) => a.i))].sort((a, b) => a - b)) {
      for (const k of TRIES) {
        for (const a of blind.filter((x) => x.i === i)) await one(a, k);
      }
    }
  });
  log(`done. Counted as spent in this folder: ${usd(spentIn(o.dir))}`);
  if (gone.length) throw new Stop(2, gone.join("\n"));
}

// ---- the check after two answers ----

/** Input tokens that each earlier answer with its message adds to a try (main-run-plan.md, an estimate). */
const EARLIER = 500;
/** The cost of the whole run from the mean cost of the blind answers so far: four calls for each answer. */
export function estimate(args, log = console.log) {
  need(args, "estimate", ["dir", "models", "answers", "max-usd"]);
  const count = whole(args.answers, "--answers", 1, 999);
  const line = positive(args["max-usd"], "--max-usd");
  let all = 0;
  for (const m of readModels(readFileSync(args.models, "utf8"))) {
    const costs = numbers(args.dir, m).map((i) => readJson(join(args.dir, `${blindName(m, i)}.json`)))
      .filter((r) => r.status !== "no-answer").map((r) => r.costUsd);
    if (costs.length < 2) throw new Error(`${m.name}: two blind answers are needed first`);
    // The three tries carry one, two and three earlier answers.
    const cost = count * (4 * mean(costs) + (1 + 2 + 3) * EARLIER * m.priceInPerMillion / 1e6);
    all += cost;
    log(`${m.name}: ${costs.length} blind answers, ${usd(mean(costs))} each, ${usd(cost)} for the run`);
  }
  log(`all models, ${count} answers each: ${usd(all)}. ${all > line ? "ABOVE" : "Not above"} ${usd(line)}`);
  return all;
}

// ---- join ----

/** The file that `docs/research/main-run.mjs verdict` reads. It never fills a gap: it stops and names it. */
export function joinRun(args, log = console.log) {
  const blindOnly = Boolean(args["blind-only"]);
  need(args, "join", ["dir", "models", "answers", "scores", "out", ...(blindOnly ? [] : ["without-rules"])]);
  if (within(args.dir, args.out)) throw new Error("--out must be outside --dir");
  const count = whole(args.answers, "--answers", 1, 999);
  const test = readJson(args.scores);
  const bare = blindOnly ? null : readJson(args["without-rules"]);
  if (test.practice) throw new Error("--scores used the public practice key, not the test key");
  if (test.withoutRules) throw new Error("--scores is a result made with --without-rules");
  if (!test.reference) throw new Error("--scores has no reference: run score with --fixed");
  if (bare) {
    if (!bare.withoutRules) throw new Error("--without-rules is not a result made with --without-rules");
    if (test.meal !== MEAL) throw new Error("the claims are judged at meal price 1");
    for (const k of ["engineSha256", "fingerprint", "meal", "seeds"]) {
      if (JSON.stringify(bare[k]) !== JSON.stringify(test[k])) throw new Error(`the two results differ in ${k}`);
    }
  }
  const rowsOf = (result) => new Map(result.answers.map((r) => [r.file, r]));
  const testRows = rowsOf(test), bareRows = bare && rowsOf(bare);
  const testSeeds = new Set(Object.values(test.seeds).flat());
  const saved = (name) => {
    const file = join(args.dir, `${name}.json`);
    if (!existsSync(file)) throw new Error(`missing: ${name}.json in --dir`);
    return readJson(file);
  };
  const scored = (rows, name, record, what) => {
    const row = rows.get(`${name}.json`);
    if (!row || row.accepted !== record.accepted || (record.accepted && !row.scores)) {
      throw new Error(`missing: the score of ${name}.json ${what}. Run score again`);
    }
    return record.accepted ? row.scores : null;
  };
  let practicePrint;
  const answers = [];
  for (const m of readModels(readFileSync(args.models, "utf8"))) {
    const why = whyOut(args.dir, m);
    if (why) throw new Error(`${m.name} is out: ${why}. Take it out of --models`);
    const chosen = numbers(args.dir, m).map((i) => ({ i, record: saved(blindName(m, i)) }))
      .filter((a) => a.record.status !== "no-answer").slice(0, count);
    if (chosen.length < count) throw new Error(`missing: ${m.name} has ${chosen.length} of ${count} blind answers`);
    for (const { i, record } of chosen) {
      const name = blindName(m, i);
      const row = { name: m.name, answer: i, accepted: record.accepted,
        scores: scored(testRows, name, record, "on the test worlds") };
      if (record.modelMismatch) log(`${name}: the service reported another model ID`);
      if (!blindOnly) {
        row.withoutRules = scored(bareRows, name, record, "without rules");
        const later = TRIES.map((k) => [tryName(m, i, k), saved(tryName(m, i, k))]);
        for (const [file, t] of later) {
          practicePrint ??= t.practiceFingerprint;
          if (t.practiceFingerprint !== practicePrint) throw new Error(`${file}.json has another practice key`);
          if (t.engineSha256 !== test.engineSha256) throw new Error(`${file}.json is from another engine`);
          if (Object.values(t.practiceSeeds).flat().some((s) => testSeeds.has(s))) {
            throw new Error("a practice seed is a test seed: the run starts again with a new practice key");
          }
          if (t.modelMismatch) log(`${file}: the service reported another model ID`);
        }
        row.practice = later[0][1].shown.practice;
        row.tries = later.map(([file, t]) => ({ accepted: t.accepted, practice: t.practice,
          scores: scored(testRows, file, t, "on the test worlds") }));
      }
      answers.push(row);
    }
  }
  if (practicePrint === test.fingerprint) throw new Error("the practice key is the test key");
  const out = { engineSha256: test.engineSha256, fingerprint: test.fingerprint,
    ...(practicePrint && { practiceFingerprint: practicePrint }), reference: test.reference, answers };
  writeFileSync(args.out, json(out));
  log(`wrote ${args.out}: ${answers.length} answers`);
}

// ---- publish ----

const HIDDEN = ["data", "signature"];
/** A long run of the characters that keys, hashes and encrypted blocks are made of. */
const BLOCK = /[A-Za-z0-9+/=_.-]{100,}/;
const API_KEY = /\bsk-[A-Za-z0-9_-]{16,}|\bBearer\s+[A-Za-z0-9._-]{16,}/;
const note = (value) => `[cut: ${value.length} characters, SHA-256 ${sha256(value)}]`;
const isNote = (value) => /^\[cut: \d+ characters, SHA-256 [0-9a-f]{64}\]$/.test(value);
const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const parsed = (text) => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};
const hidden = (body) => (body?.choices ?? []).flatMap((c) => c?.message?.reasoning_details ?? [])
  .flatMap((d) => HIDDEN.map((k) => d?.[k]).filter((v) => typeof v === "string" && v && !isNote(v)));
const texts = (value) => typeof value === "string" ? [value]
  : value && typeof value === "object" ? Object.entries(value).flatMap(([k, v]) => [k, ...texts(v)]) : [];

/** A reply body with its encrypted blocks replaced by notes; every other byte stays. */
export function cutReply(raw) {
  let out = raw;
  for (const value of hidden(parsed(raw))) {
    const plain = JSON.stringify(value).slice(1, -1);
    for (const form of [plain, plain.replaceAll("/", "\\/")]) {
      const field = new RegExp(`("(?:${HIDDEN.join("|")})"\\s*:\\s*")${escaped(form)}"`, "g");
      out = out.replace(field, (_, start) => `${start}${note(value)}"`);
    }
  }
  return out;
}

export function publish(args, env = process.env, log = console.log) {
  need(args, "publish", ["dir", "out"]);
  if (within(args.dir, args.out)) throw new Error("--out must be outside --dir");
  if (existsSync(args.out) && readdirSync(args.out).length) throw new Error("--out is not empty");
  const keys = args.models === undefined ? []
    : readModels(readFileSync(args.models, "utf8")).map((m) => keyOf(m, env));
  const files = readdirSync(args.dir).filter((f) => f.endsWith(".json")).sort().map((file) => {
    let text = readFileSync(join(args.dir, file), "utf8");
    const no = (what) => {
      throw new Error(`${file}: ${what}. Nothing was written`);
    };
    const record = JSON.parse(text);
    if (record.rawReplyBase64 !== undefined) no("it holds a reply as base64, which can't be checked");
    if (typeof record.rawReply === "string") {
      const reply = cutReply(record.rawReply);
      const body = parsed(reply);
      if (hidden(body).length) no("an encrypted block could not be cut");
      // A body that is not JSON is checked as it is.
      if ((body === undefined ? [reply] : texts(body)).some((t) => BLOCK.test(t))) {
        no("an unreadable block of 100 or more characters would be left in the reply");
      }
      const before = JSON.stringify(record.rawReply);
      if (reply !== record.rawReply) {
        if (!text.includes(before)) no("the reply is not written as this command expects");
        text = text.split(before).join(JSON.stringify(reply));
      }
    }
    if (API_KEY.test(text) || keys.some((k) => text.includes(k))) no("a key would be left in it");
    return [file, text];
  });
  if (!files.length) throw new Error("--dir holds nothing to publish");
  mkdirSync(args.out, { recursive: true });
  for (const [file, text] of files) writeFileSync(join(args.out, file), text, { flag: "wx" });
  log(`wrote ${files.length} files to ${args.out}`);
}

// ---- command line ----

async function main() {
  const option = { type: "string" };
  const { values: args, positionals } = parseArgs({
    allowPositionals: true,
    options: { dir: option, models: option, "practice-key-file": option, "test-fingerprint": option, "max-usd": option,
      "per-world": option, matches: option, hours: option, timeout: option, "retry-wait": option, answers: option,
      scores: option, "without-rules": option, "blind-only": { type: "boolean" }, out: option },
  });
  const command = { tries, estimate, join: joinRun, publish }[positionals[0]];
  if (!command) throw new Error("use tries, estimate, join or publish");
  await command(args);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await main();
  } catch (err) {
    console.error(err.message);
    process.exitCode = [2, 3, 4].includes(err.code) ? err.code : 2;
  }
}
