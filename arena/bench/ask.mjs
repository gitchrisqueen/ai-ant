#!/usr/bin/env node
// Asks each model once for a colony setup, keeps every raw reply, and scores the setups (issue 104).
//   node arena/bench/ask.mjs run --models <file.json> --answers <n> --dir <folder> --max-usd <dollars> [--dry-run]
//     [--max-output 8000] [--timeout 600] [--retry-wait 5] [--replace-failed]
//     [--effort low]
//   node arena/bench/ask.mjs score --dir <folder> [--key <hex> | --key-file <file>] [--matches build/bench]
//     [--shard 0/1] [--hours 4.5] [--out <file>] [--per-world 12] [--tries] [--without-rules] [--meal 1]
//     [--fixed <search result>]                            (score needs ./dev wasm first)
// The three more tries of the main run, join and publish: arena/bench/tries.mjs.
// How to run it, what it costs and what it stores: arena/bench/README.md.
// Exit codes: 2, an error; 3 and 4 (score), as compare.mjs; 4 (run), the next call could pass --max-usd.
//
// THE SETUP IN A REPLY is the whole text of choices[0].message.content, without the white space at both ends.
// Nothing is cut out of it: a reply with a code fence or a word around the object is refused.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { join, relative, resolve, sep, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { loadEngine } from "../../scenarios/host.mjs";
import { WORLDS } from "../../web/arena-worlds.js";
import { readEntry } from "../scoring/rules.mjs";
import { score } from "../scoring/trial.mjs";
import { store } from "../strategies-pass.mjs";
import {
  MAX_SEEDS_PER_WORLD, PUBLIC_PRACTICE_KEY, SEEDS_PER_WORLD, USED_SEEDS, fingerprint, readKeyFile, seedsFromKey,
} from "./worlds.mjs";

export const TEXT_FILE = "web/strategy-rules.txt";
const TEXT_URL = new URL(`../../${TEXT_FILE}`, import.meta.url);
const MEAL = 1; // key 25, as in compare.mjs; the two commands can share one --matches folder

// The most input tokens of a call: one for each byte of the text (a token holds at least one byte), plus this much
// for what a service puts around a message.
export const INPUT_MARGIN = 1000;
export const RETRIES = 2; // only when no answer came back
export const MAX_FAILED = 5; // answers of one model without a reply; one more and the model is out
// How long a model may think. Without it, the service decides.
export const EFFORTS = ["low", "medium", "high"];
const DIFFER = 10; // percent of the best answer (docs/research/benchmark-plan.md, stage 2)

const MODEL_FIELDS = ["name", "id", "url", "keyEnv", "priceInPerMillion", "priceOutPerMillion", "limitField"];
const LIMIT_FIELDS = ["max_tokens", "max_completion_tokens"];
export const ANSWER_FILE = /^(.+)-(\d{3})\.json$/;
export const TRY_FILE = /^(.+)-(\d{3})-try([234])\.json$/;
const SENT_FILE = /\.try\d+\.sent\.json$/;

const sha256 = (data) => createHash("sha256").update(data).digest("hex");
const usd = (x) => `$${x.toFixed(4)}`;
const slug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
export const pad = (n) => String(n).padStart(3, "0");
export const json = (value) => `${JSON.stringify(value, null, 1)}\n`;
export const readJson = (file) => JSON.parse(readFileSync(file, "utf8"));
const writeNew = (file, value) => writeFileSync(file, json(value), { flag: "wx" });
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

export class Stop extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

// ---- the model list ----

/** The models of a list file. No message repeats a value: somebody may have put a key in the wrong field. */
export function readModels(source) {
  let list;
  try {
    list = JSON.parse(source);
  } catch {
    throw new Error("the model list is not JSON");
  }
  if (!Array.isArray(list) || !list.length) throw new Error("the model list is a JSON array with at least one model");
  const names = new Set();
  return list.map((m, i) => {
    const no = (what) => {
      throw new Error(`model ${i + 1}: ${what}`);
    };
    if (!m || typeof m !== "object" || Array.isArray(m)) no("is not an object");
    if (Object.keys(m).some((k) => !MODEL_FIELDS.includes(k))) no(`the fields are ${MODEL_FIELDS.join(", ")}`);
    if (typeof m.name !== "string" || !slug(m.name)) no("name is a text with a letter or a digit");
    if (names.has(slug(m.name))) no("two models have the same name");
    names.add(slug(m.name));
    if (typeof m.id !== "string" || !m.id) no("id is the exact model ID");
    let url;
    try {
      url = new URL(m.url);
    } catch {
      no("url is not an address");
    }
    const local = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
    if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) no("url must use https");
    if (url.username || url.password || url.search) no("url holds no user, password or query");
    if (typeof m.keyEnv !== "string" || !/^[A-Z][A-Z0-9_]{0,63}$/.test(m.keyEnv)) {
      no("keyEnv is the NAME of an environment variable, in capital letters");
    }
    for (const k of ["priceInPerMillion", "priceOutPerMillion"]) {
      if (typeof m[k] !== "number" || !Number.isFinite(m[k]) || m[k] < 0) no(`${k} is a number, 0 or more`);
    }
    if (m.limitField !== undefined && !LIMIT_FIELDS.includes(m.limitField)) {
      no(`limitField is ${LIMIT_FIELDS.join(" or ")}`);
    }
    return { ...m, limitField: m.limitField ?? "max_tokens", slug: slug(m.name) };
  });
}

const costOf = (model, tokensIn, tokensOut) =>
  (tokensIn * model.priceInPerMillion + tokensOut * model.priceOutPerMillion) / 1e6;

/** The most one call can cost. */
export const maxCallCost = (model, textBytes, maxOutput) => costOf(model, textBytes + INPUT_MARGIN, maxOutput);

// ---- what a folder holds ----

/** Dollars of every call of this folder. A call without an end record counts as the most it could cost. */
export function spentIn(dir) {
  if (!existsSync(dir)) return 0;
  return readdirSync(dir).filter((f) => SENT_FILE.test(f)).reduce((sum, f) => {
    const end = join(dir, f.replace(/sent\.json$/, "end.json"));
    let cost;
    try {
      cost = readJson(end).costUsd;
    } catch {
      cost = undefined;
    }
    cost ??= readJson(join(dir, f)).maxCostUsd;
    if (!(cost >= 0)) throw new Error(`${f}: no cost; the spending of this folder is unknown`);
    return sum + cost;
  }, 0);
}

/** One folder holds answers to one text, with one output limit and one effort, and one model per name. */
export function checkFolder(dir, models, textSha, maxOutput, effort) {
  if (!existsSync(dir)) return;
  for (const file of readdirSync(dir).filter((f) => SENT_FILE.test(f))) {
    const sent = readJson(join(dir, file));
    const model = models.find((m) => m.slug === sent.slug);
    if (sent.textSha256 !== textSha) throw new Error(`${dir} holds calls with another text; use another --dir`);
    if (sent.request.maxOutput !== maxOutput) throw new Error(`${dir} holds calls with another --max-output`);
    if (sent.request.effort !== effort) throw new Error(`${dir} holds calls with another --effort`);
    if (model && (sent.modelAsked !== model.id || sent.request.url !== model.url)) {
      throw new Error(`${dir} holds another model ID or address under the name ${model.name}`);
    }
  }
}

/** Why this model gets no more calls (main-run-plan.md, "What is left out"), or null. Only its files decide. */
export function whyOut(dir, model) {
  if (!existsSync(dir)) return null;
  const mine = new RegExp(`^${model.slug}-\\d{3}(-try[234])?\\.json$`);
  const records = readdirSync(dir).filter((f) => mine.test(f)).map((f) => readJson(join(dir, f)));
  if (records.some((r) => r.overLimit)) return "it reported more tokens than the limit";
  const failed = records.filter((r) => r.status === "no-answer").length;
  return failed > MAX_FAILED ? `${failed} of its answers got no reply` : null;
}

/** Runs `work` while no other command writes to this folder. */
export async function locked(dir, work) {
  mkdirSync(dir, { recursive: true });
  const lock = join(dir, "lock");
  try {
    writeFileSync(lock, `${process.pid}\n`, { flag: "wx" });
  } catch (err) {
    if (err.code !== "EEXIST") throw err;
    throw new Error(`another run uses ${dir}. If none does, delete ${lock}`);
  }
  try {
    return await work();
  } finally {
    unlinkSync(lock);
  }
}

/** The key of a model, from the environment. */
export function keyOf(model, env) {
  const key = (env[model.keyEnv] ?? "").trim();
  if (!/^[\x21-\x7e]{8,}$/.test(key)) throw new Error(`set ${model.keyEnv} to the key of ${model.name}`);
  return key;
}

// ---- one call ----

/** The checker's word on the content of a reply. */
export function judge(content) {
  const setup = content.trim();
  let checked = { ok: false, errors: ["empty reply"] };
  try {
    if (setup) checked = readEntry(setup);
  } catch {
    checked = { ok: false, errors: ["the checker cannot read it"] };
  }
  return {
    accepted: checked.ok,
    message: checked.ok ? "accepted" : checked.errors.join("; "),
    fenced: setup.startsWith("```"),
  };
}

/** Sends one request. `answered` is false when a retry is allowed: nothing came back. */
async function send(model, key, body, seconds) {
  const started = Date.now();
  // Removes the key, should a service repeat it.
  const clean = (text) => text.split(key).join("[key removed]");
  const done = (out) => ({ durationMs: Date.now() - started, ...out });
  let response, bytes;
  try {
    response = await fetch(model.url, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify(body),
      redirect: "error",
      signal: AbortSignal.timeout(seconds * 1000),
    });
    bytes = Buffer.from(await response.arrayBuffer());
  } catch (err) {
    // The message of an error can quote a header. Only its name and code are kept.
    const code = err?.cause?.code ?? err?.name;
    return done({ answered: false, status: "network-error", error: /^\w{1,40}$/.test(code) ? code : "unknown" });
  }
  const raw = bytes.toString("utf8");
  const reply = { http: response.status, rawReply: clean(raw), keyRemoved: raw.includes(key) };
  if (!Buffer.from(raw, "utf8").equals(bytes) && !reply.keyRemoved) reply.rawReplyBase64 = bytes.toString("base64");
  if (response.status === 408 || response.status === 429 || response.status >= 500) {
    return done({ answered: false, status: "http-error", ...reply });
  }
  if (!response.ok) return done({ answered: false, refused: true, status: "refused-request", ...reply });
  if (!raw.trim()) return done({ answered: false, status: "empty-body", ...reply });
  return done({ answered: true, status: "reply", ...reply });
}

/** Model, text and tokens of a reply body. Anything that is not there is null. */
export function readReply(raw) {
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    body = null;
  }
  const count = (n) => (Number.isInteger(n) && n >= 0 ? n : null);
  const choice = body?.choices?.[0], usage = body?.usage;
  const tokensIn = count(usage?.prompt_tokens);
  let tokensOut = count(usage?.completion_tokens);
  const total = count(usage?.total_tokens);
  // Some services leave thinking tokens out of completion_tokens but put them in the total.
  if (tokensIn !== null && tokensOut !== null && total !== null) tokensOut = Math.max(tokensOut, total - tokensIn);
  return {
    modelReported: typeof body?.model === "string" ? body.model : null,
    content: typeof choice?.message?.content === "string" ? choice.message.content : "",
    finishReason: typeof choice?.finish_reason === "string" ? choice.finish_reason : null,
    tokensIn,
    tokensOut,
    // What the service says it billed, in dollars. Not every service does.
    billedUsd: Number.isFinite(usage?.cost) && usage.cost >= 0 ? usage.cost : null,
  };
}

/**
 * Gets one answer, writes its files and returns its record. `turn` is what a later try changes: the file name, the
 * conversation, and `more(content, verdict)` for the fields that the record gets besides the usual ones.
 */
export async function answer(model, index, o, turn = {}) {
  const name = turn.name ?? `${model.slug}-${pad(index)}`;
  const messages = turn.messages ?? [{ role: "user", content: o.text }];
  // The whole conversation is paid for, not the text alone.
  const bytes = messages.reduce((sum, m) => sum + Buffer.byteLength(m.content), 0);
  const body = {
    model: model.id,
    messages,
    [model.limitField]: o.maxOutput,
    stream: false,
    ...(o.effort && { reasoning: { effort: o.effort } }),
  };
  const request = { url: model.url, maxOutput: o.maxOutput, limitField: model.limitField, stream: false,
    timeoutSeconds: o.seconds, ...(o.effort && { effort: o.effort }) };
  const price = { inPerMillion: model.priceInPerMillion, outPerMillion: model.priceOutPerMillion };
  const max = maxCallCost(model, bytes, o.maxOutput);
  const attempts = [];
  // Calls of earlier runs for this answer count too, so there are never more than 1 + RETRIES.
  for (let n = 1; existsSync(join(o.dir, `${name}.try${n}.sent.json`)); n++) {
    const end = join(o.dir, `${name}.try${n}.end.json`);
    attempts.push(existsSync(end) ? readJson(end) : { try: n, status: "interrupted", costUsd: max });
  }
  const tried = () => attempts.filter((a) => a.status !== "refused-request").length;
  const taken = (attempt) => {
    const seen = readReply(attempt.rawReply);
    return { attempt, seen, known: seen.tokensIn !== null && seen.tokensOut !== null, date: attempt.dateUtc };
  };
  // A run that stopped after a reply came, before the answer file: that reply is the answer. Nothing is asked again.
  const kept = attempts.find((a) => a.status === "reply");
  let last = kept ? taken(kept) : null;

  while (!last && tried() <= RETRIES) {
    const spent = spentIn(o.dir);
    if (spent + max > o.maxUsd) {
      throw new Stop(4, `stopped: ${usd(spent)} counted as spent, the next call can cost ${usd(max)}, `
        + `--max-usd is ${usd(o.maxUsd)}`);
    }
    if (tried()) await wait(o.retryWait * 1000);
    const n = attempts.length + 1;
    const date = new Date().toISOString();
    writeNew(join(o.dir, `${name}.try${n}.sent.json`), {
      slug: model.slug, answer: index, try: n, dateUtc: date, modelAsked: model.id, textSha256: o.textSha, request,
      price, maxCostUsd: max,
    });
    const sent = await send(model, o.keys[model.keyEnv], body, o.seconds);
    const seen = sent.status === "reply" ? readReply(sent.rawReply) : {};
    const known = seen.tokensIn != null && seen.tokensOut != null;
    // A refused request is not billed. Anything else without a token count may have cost the most.
    // A service can charge more than the price in the model list: the higher of the two counts.
    const costUsd = sent.refused ? 0
      : Math.max(known ? costOf(model, seen.tokensIn, seen.tokensOut) : max, seen.billedUsd ?? 0);
    const { answered, refused, ...rest } = sent;
    const attempt = { try: n, dateUtc: date, costUsd, ...rest };
    writeNew(join(o.dir, `${name}.try${n}.end.json`), attempt);
    attempts.push(attempt);
    if (refused) {
      throw new Stop(2, `${model.name}: the service refused the request with HTTP ${sent.http}. `
        + `Its reply is in ${name}.try${n}.end.json. Nothing more was sent.`);
    }
    if (answered) last = taken(attempt);
    else o.log(`${name} try ${n}: ${sent.status}${sent.http ? ` ${sent.http}` : ""}`);
  }

  const { attempt, seen, known, date } = last ?? { seen: {} };
  const verdict = last ? judge(seen.content) : null;
  const record = {
    name: model.name,
    answer: index,
    status: !last ? "no-answer" : seen.content.trim() ? "reply" : "empty-reply",
    modelAsked: model.id,
    modelReported: seen.modelReported ?? null,
    modelMismatch: last ? seen.modelReported !== model.id : false,
    dateUtc: date ?? new Date().toISOString(),
    request,
    textFile: TEXT_FILE,
    textSha256: o.textSha,
    tokensIn: seen.tokensIn ?? null,
    tokensOut: seen.tokensOut ?? null,
    price,
    costUsd: attempts.reduce((sum, a) => sum + a.costUsd, 0),
    costIsUpperBound: !known || attempts.length > 1,
    durationMs: attempt?.durationMs ?? null,
    finishReason: seen.finishReason ?? null,
    accepted: verdict?.accepted ?? false,
    checkerMessage: verdict?.message ?? "no answer came back",
    fenced: verdict?.fenced ?? false,
    keyRemoved: attempt?.keyRemoved ?? false,
    // Without an answer this is what the last try got, if anything.
    rawReply: (attempt ?? attempts.at(-1))?.rawReply ?? null,
    rawReplyBase64: (attempt ?? attempts.at(-1))?.rawReplyBase64,
    attempts: attempts.map(({ rawReply, rawReplyBase64, ...rest }) => rest),
  };
  Object.assign(record, turn.more?.(record.status === "reply" ? seen.content : "", verdict));
  const overLimit = known && (seen.tokensIn > bytes + INPUT_MARGIN || seen.tokensOut > o.maxOutput);
  if (overLimit) record.overLimit = true;
  writeNew(join(o.dir, `${name}.json`), record);
  o.log(`${name}: ${record.status}, ${record.accepted ? "accepted" : "refused"}, ${usd(record.costUsd)}`
    + `${record.modelMismatch ? ", WRONG MODEL ID reported" : ""}`);
  return record;
}

// ---- run ----

export const positive = (text, name) => {
  const n = Number(text);
  if (!(n > 0) || !Number.isFinite(n)) throw new Error(`${name} is a number above 0`);
  return n;
};
export const whole = (text, name, lo, hi) => {
  const n = Number(text);
  if (!Number.isInteger(n) || n < lo || n > hi) throw new Error(`${name} is a whole number from ${lo} to ${hi}`);
  return n;
};

export async function run(args, env = process.env, log = console.log) {
  for (const name of ["models", "answers", "dir", "max-usd"]) {
    if (args[name] === undefined) throw new Error(`run needs --${name}`);
  }
  const models = readModels(readFileSync(args.models, "utf8"));
  const count = whole(args.answers, "--answers", 1, 999);
  const maxUsd = positive(args["max-usd"], "--max-usd");
  const maxOutput = whole(args["max-output"] ?? 8000, "--max-output", 1, 200_000);
  const { effort } = args;
  if (effort !== undefined && !EFFORTS.includes(effort)) throw new Error(`--effort is ${EFFORTS.join(", ")}`);
  const seconds = positive(args.timeout ?? 600, "--timeout");
  const retryWait = Number(args["retry-wait"] ?? 5);
  if (!(retryWait >= 0)) throw new Error("--retry-wait is 0 or more seconds");
  const bytes = readFileSync(TEXT_URL);
  const o = { dir: args.dir, maxUsd, maxOutput, effort, seconds, retryWait, log, keys: {},
    text: bytes.toString("utf8"), textBytes: bytes.length, textSha: sha256(bytes) };
  checkFolder(o.dir, models, o.textSha, maxOutput, effort);
  const replace = Boolean(args["replace-failed"]);

  const missing = (m) => Array.from({ length: count }, (_, i) => i + 1)
    .filter((i) => !existsSync(join(o.dir, `${m.slug}-${pad(i)}.json`))).length;
  const spent = spentIn(o.dir);
  log(`text ${TEXT_FILE}: ${o.textBytes} bytes, SHA-256 ${o.textSha}`);
  log(`input at most ${o.textBytes + INPUT_MARGIN} tokens (bytes + ${INPUT_MARGIN}), output at most ${maxOutput}`
    + `${effort ? `, effort ${effort}` : ""}`);
  let once = 0;
  for (const m of models) {
    const n = missing(m), max = maxCallCost(m, o.textBytes, maxOutput);
    once += n * max;
    log(`${m.name} (${m.id}): ${n} of ${count} answers to get, at most ${usd(max)} a call, ${usd(n * max)} in all`);
  }
  log(`highest possible cost: ${usd(once)} with one call each, ${usd(once * (1 + RETRIES))} with every retry`);
  log(`counted as spent in this folder: ${usd(spent)}. --max-usd ${usd(maxUsd)} covers both together`);
  if (args["dry-run"]) {
    log("dry run: nothing was sent and nothing was written");
    return;
  }

  const file = (m, i) => join(o.dir, `${m.slug}-${pad(i)}.json`);
  // With --replace-failed an answer without a reply is not one of the --answers: the next free number is asked too.
  const replied = (m) => !existsSync(o.dir) ? 0 : readdirSync(o.dir)
    .filter((f) => ANSWER_FILE.exec(f)?.[1] === m.slug && readJson(join(o.dir, f)).status !== "no-answer").length;
  const wants = (m) => !whyOut(o.dir, m) && (replace ? replied(m) < count : missing(m) > 0);
  for (const m of models) {
    const why = whyOut(o.dir, m);
    if (why) log(`${m.name} is out: ${why}. Nothing is sent to it`);
    if (wants(m)) o.keys[m.keyEnv] = keyOf(m, env);
  }
  const gone = [];
  await locked(o.dir, async () => {
    // One answer of each model, then the next: a stop for money leaves the models about even.
    for (let i = 1; i <= (replace ? 999 : count) && models.some(wants); i++) {
      for (const m of models) {
        if (!wants(m) || existsSync(file(m, i))) continue;
        await answer(m, i, o);
        const why = whyOut(o.dir, m);
        if (why) gone.push(`${m.name} is out: ${why}. Nothing more was sent to it.`);
      }
    }
  });
  log(`done. Counted as spent in this folder: ${usd(spentIn(o.dir))}`);
  if (gone.length) throw new Stop(2, gone.join("\n"));
}

// ---- score ----

/** Best, worst and their gap in percent of the best, as in arena/score-answers.mjs. */
export function spread(values) {
  if (!values.length) return null;
  const best = Math.max(...values), worst = Math.min(...values);
  const percent = best > 0 ? (100 * (best - worst)) / best : 0;
  return { count: values.length, best, worst, percent, atLeast10: percent >= DIFFER };
}

const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** The setup of a reply's content as it plays, or null if the checker refuses it. */
export function entryOf(content) {
  const setup = content.trim();
  if (!setup || !judge(setup).accepted) return null;
  const { genes, settings, start, nest } = readEntry(setup);
  return { genes, settings, start, nest };
}

/** The engine of build/ant.wasm with the saved matches of `dir`. */
export async function scorer(dir, { meal = MEAL, hours = 4.5, shard = [0, 1] } = {}) {
  const wasm = readFileSync(process.env.AI_ANT_WASM || fileURLToPath(new URL("../../build/ant.wasm", import.meta.url)));
  const sha = sha256(wasm);
  const matches = store(dir, await loadEngine(wasm), { engineSha256: sha, meal },
    { deadline: Infinity, seconds: hours * 3600, shard });
  return { sha, matches };
}

/** The scores of each entry at each [worldId, seed] of `places`, as compare.mjs works them out. */
export function scoresOf(matches, entries, places) {
  // The default colony comes first: every score is measured against it, in the same world and seed.
  const results = matches.run([{}, ...entries].flatMap((e) => places.map(([id, seed]) => [[e, null], id, seed])));
  const base = results.slice(0, places.length).map((r) => r.sides[0]);
  if (base.some((b) => !b.food || !b.size)) throw new Error("the default colony brought nothing home");
  return entries.map((_, i) => places.map((__, p) => score(results[(i + 1) * places.length + p].sides[0], base[p])));
}

export async function scoreAnswers(args, log = console.log) {
  if (args.dir === undefined) throw new Error("score needs --dir");
  if (args.key !== undefined && args["key-file"] !== undefined) throw new Error("give --key or --key-file, not both");
  const key = args.key ?? (args["key-file"] === undefined ? PUBLIC_PRACTICE_KEY : readKeyFile(args["key-file"]));
  const perWorld = whole(args["per-world"] ?? SEEDS_PER_WORLD, "--per-world", 1, MAX_SEEDS_PER_WORLD);
  const ids = args.worlds?.split(",") ?? WORLDS.map((w) => w.id);
  if (ids.some((id) => !WORLDS.some((w) => w.id === id))) throw new Error("--worlds: unknown world");
  const shard = (args.shard ?? "0/1").split("/").map(Number);
  const hours = positive(args.hours ?? 4.5, "--hours");
  const meal = positive(args.meal ?? MEAL, "--meal");
  // Another meal price is another game: its matches and result have their own folder.
  const matchDir = args.matches ?? (meal === MEAL ? "build/bench" : `build/bench-meal-${meal}`);
  const bare = Boolean(args["without-rules"]);
  const out = args.out ?? join(matchDir, bare ? "answers-without-rules.json" : "answers-result.json");
  const inside = relative(resolve(args.dir), resolve(out));
  if (!isAbsolute(inside) && inside !== ".." && !inside.startsWith(`..${sep}`)) {
    throw new Error("--out must be outside --dir: nothing there is overwritten");
  }

  const wanted = (f) => ANSWER_FILE.test(f) || (args.tries && TRY_FILE.test(f));
  const answers = readdirSync(args.dir).filter(wanted).sort().map((file) => {
    const record = readJson(join(args.dir, file));
    let entry = entryOf(record.status === "reply" ? readReply(record.rawReply).content : "");
    if (entry && bare) entry = { ...entry, nest: [] };
    return { file, record, entry };
  });
  if (!answers.length) throw new Error("--dir holds no answer");

  const { sha, matches } = await scorer(matchDir, { meal, hours, shard });
  const all = seedsFromKey(key, USED_SEEDS, perWorld);
  const seeds = Object.fromEntries(ids.map((id) => [id, all[id]]));
  const places = ids.flatMap((id) => seeds[id].map((seed) => [id, seed]));
  const played = answers.filter((a) => a.entry);
  // --fixed: the best fixed setup of a search plays the same worlds, for claim 1.
  let fixed = null;
  if (args.fixed !== undefined) {
    const searched = readJson(args.fixed);
    if (searched.engineSha256 !== sha || searched.meal !== meal) {
      throw new Error("--fixed: that search is for another engine or meal price");
    }
    fixed = entryOf(JSON.stringify(searched.search.fixed.winner.file));
    if (!fixed) throw new Error("--fixed: the checker refuses that setup");
  }
  const values = scoresOf(matches, [...played.map((a) => a.entry), ...(fixed ? [fixed] : [])], places);
  played.forEach((a, i) => (a.values = values[i]));

  // An answer that never came is not an answer of the model. It is listed and left out of the spread.
  const counted = answers.filter((a) => ANSWER_FILE.test(a.file) && a.record.status !== "no-answer");
  const columns = (values) =>
    Object.fromEntries(ids.map((id, w) => [id, values.slice(w * perWorld, (w + 1) * perWorld)]));
  const rows = answers.map((a) => ({
    file: a.file,
    name: a.record.name,
    status: a.record.status,
    accepted: Boolean(a.entry),
    modelMismatch: a.record.modelMismatch,
    score: a.record.status === "no-answer" ? null : a.entry ? mean(a.values) : 0,
    scores: a.values && columns(a.values),
  }));
  // The spread is that of the blind answers, with or without --tries.
  const scored = rows.filter((r) => r.score !== null && ANSWER_FILE.test(r.file));
  const of = (list) => ({
    all: spread(list.map((r) => r.score)),
    accepted: spread(list.filter((r) => r.accepted).map((r) => r.score)),
  });
  const result = {
    engineSha256: sha,
    fingerprint: fingerprint(key),
    practice: key === PUBLIC_PRACTICE_KEY,
    meal,
    withoutRules: bare,
    seeds,
    ...(fixed && { reference: columns(values.at(-1)) }),
    answers: rows,
    spread: of(scored),
    models: Object.fromEntries([...new Set(scored.map((r) => r.name))]
      .map((n) => [n, of(scored.filter((r) => r.name === n))])),
  };
  writeFileSync(out, json(result));

  for (const r of rows) {
    const verdict = r.score === null ? "no answer" : r.accepted ? "" : "refused";
    const note = [verdict, r.modelMismatch ? "wrong model ID" : ""];
    const shown = r.score === null ? "-" : r.score.toFixed(1);
    log(`${r.file.padEnd(32)}${shown.padStart(8)}  ${note.filter(Boolean).join(", ")}`);
  }
  for (const [label, s] of [["all answers", result.spread.all], ["accepted only", result.spread.accepted]]) {
    log(!s ? `${label}: none` : `${label} (${s.count}): best ${s.best.toFixed(1)}, worst ${s.worst.toFixed(1)}, `
      + `they differ by ${s.percent.toFixed(1)}% of the best (${s.atLeast10 ? "at least" : "below"} ${DIFFER}%)`);
  }
  log(`${counted.length} answers counted, ${matches.size()} matches, ${(matches.cpu() / 3600).toFixed(2)} CPU hours`);
  if (result.practice) log("PRACTICE seeds: not a benchmark result");
  log(`wrote ${out}`);
}

// ---- command line ----

async function main() {
  const option = { type: "string" };
  const { values: args, positionals } = parseArgs({
    allowPositionals: true,
    options: { models: option, answers: option, dir: option, "max-usd": option, "max-output": option, effort: option,
      timeout: option, "retry-wait": option, "dry-run": { type: "boolean" }, key: option, "key-file": option,
      matches: option, shard: option, hours: option, out: option, "per-world": option, worlds: option, meal: option,
      fixed: option, "replace-failed": { type: "boolean" }, tries: { type: "boolean" },
      "without-rules": { type: "boolean" } },
  });
  if (positionals[0] === "run") await run(args);
  else if (positionals[0] === "score") await scoreAnswers(args);
  else throw new Error("use run or score");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await main();
  } catch (err) {
    console.error(err.message);
    // `store` of strategies-pass.mjs stops with 3 or 4, as in compare.mjs.
    process.exitCode = [2, 3, 4].includes(err.code) ? err.code : 2;
  }
}
