// A watched Arena match gives the page a world that can only be read, and with fewer reads than a colony's own.
// A panel that needs a missing one stops the match, so this watches one: in Node, and in an installed Chrome.
// Chrome needs the built site (./dev site); without either that test is skipped, and says so.
// CHROME names another Chrome. CHROME_FLAGS adds flags.
import test from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import * as arena from "../arena/index.js";
import { loadArenaEngine } from "../arena/loader.mjs";
import { createWatch } from "./arena-match.js";
import { createHarvest } from "./harvest.js";
import { serve } from "../tools/gate/browser-check.mjs";

const SITE = fileURLToPath(new URL("../build/site", import.meta.url));
const CHROME = process.env.CHROME || "google-chrome";
const skip = !existsSync(join(SITE, "simulation", "index.html"))
  ? "no built site: run ./dev site"
  : spawnSync(CHROME, ["--version"]).status !== 0 && "no Chrome";
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

test("the panel for two harvests reads the world of a watched match", async () => {
  const { module } = await loadArenaEngine();
  const file = new URL("../arena/entries/default-rules.json", import.meta.url);
  const { entry } = arena.checkEntry(readFileSync(file, "utf8"));
  const { world, cancel } = createWatch(arena, module, entry, entry, { seed: 101, ticks: 60 });
  const node = { textContent: "", classList: { toggle() {} }, addEventListener() {} };
  const panel = createHarvest({ getElementById: () => node }, { swap() {}, restart() {} });
  world.step(30);
  const frame = { colonies: 2, alive: [100, 100], tick: 30, worldEpoch: 1, thingCount: 0, antCount: 0 };
  assert.equal(panel.look(world, frame), null, "one food");
  cancel();
});

async function page(t, url) {
  const profile = mkdtempSync(join(tmpdir(), "ai-ant-watch-"));
  const flags = (process.env.CHROME_FLAGS ?? "").split(" ").filter(Boolean);
  const child = spawn(
    CHROME,
    ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run",
      "--enable-unsafe-swiftshader", "--window-size=1440,900", ...flags, "about:blank"],
    { stdio: ["ignore", "ignore", "pipe"], detached: true },
  );
  const exited = new Promise((done) => child.once("close", done));
  t.after(async () => {
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch {}
    child.stderr.destroy();
    await Promise.race([exited, wait(1000)]);
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });
  const address = await new Promise((found, failed) => {
    let log = "";
    const timer = setTimeout(() => failed(new Error(`Chrome did not start:\n${log}`)), 30_000);
    child.stderr.on("data", (data) => {
      log += data;
      const match = log.match(/DevTools listening on (ws:\S+)/);
      if (match) {
        clearTimeout(timer);
        found(match[1]);
      }
    });
  });
  const socket = new WebSocket(address);
  await new Promise((open, failed) => {
    socket.onopen = open;
    socket.onerror = () => failed(new Error("cannot reach Chrome"));
  });
  t.after(() => socket.close());
  const pending = new Map();
  const errors = [];
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (message.method === "Runtime.exceptionThrown") {
      const { text, exception } = message.params.exceptionDetails;
      errors.push(exception?.description ?? text);
    }
    pending.get(message.id)?.(message);
    pending.delete(message.id);
  };
  let last = 0;
  const send = (method, params = {}, sessionId) => new Promise((done, failed) => {
    const id = ++last;
    const timer = setTimeout(() => failed(new Error(`${method} got no answer`)), 30_000);
    pending.set(id, ({ result, error }) => {
      clearTimeout(timer);
      if (error) failed(new Error(error.message));
      else done(result);
    });
    socket.send(JSON.stringify({ id, method, params, sessionId }));
  });
  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  for (const domain of ["Page", "Runtime"]) await send(`${domain}.enable`, {}, sessionId);
  const evaluate = async (expression) => {
    const params = { expression, returnByValue: true };
    const { result, exceptionDetails } = await send("Runtime.evaluate", params, sessionId);
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };
  const until = async (expression) => {
    for (const end = Date.now() + 25_000; Date.now() < end; await wait(100)) {
      if (await evaluate(expression)) return;
    }
    assert.fail(`never true: ${expression}`);
  };
  await send("Page.navigate", { url }, sessionId);
  await until("Boolean(window.__AI_ANT__) && window.__AI_ANT__.getInfo().tick > 0");
  return { evaluate, until, errors };
}

test("a match in the Arena runs on the field to its end without an error", { skip, timeout: 90_000 }, async (t) => {
  const server = await serve(SITE);
  t.after(() => server.close());
  // A query keeps the page from its fast start.
  const { evaluate, until, errors } = await page(t, `${server.url}simulation/?check`);
  const text = (id) => evaluate(`document.getElementById("${id}").textContent`);
  const press = (id) => evaluate(`document.getElementById("${id}").click()`);
  await evaluate("document.querySelector('[data-mode=\"arena\"]').click()");
  await until('!document.getElementById("arena-controls").classList.contains("hidden")');
  await evaluate('document.getElementById("arena-ticks").value = "600"');
  await press("btn-arena-watch");
  await until('document.body.classList.contains("is-watching")');
  await evaluate("document.querySelector('[data-speed=\"16\"]').click()");
  await until('document.getElementById("watch-status").textContent.startsWith("Finished:")');
  assert.ok(Number(await text("line-0-alive")) > 0, "colony A is counted under the field");

  // The colony that waited goes on
  await press("btn-watch-back");
  await evaluate("document.querySelector('[data-mode=\"living\"]').click()");
  const tick = await evaluate("window.__AI_ANT__.getInfo().tick");
  await until(`window.__AI_ANT__.getInfo().tick > ${tick}`);
  assert.deepEqual(errors, []);
});
