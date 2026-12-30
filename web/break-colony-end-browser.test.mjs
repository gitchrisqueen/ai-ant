// Break the colony and the end of a colony, together, in an installed Chrome. A death is put on: the engine's
// stats of one instance read as no ant and no brood, as a colony that starved would. Needs the built site
// (./dev site) and Chrome; without either it is skipped, and says so. CHROME names another Chrome.
import test from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { serve } from "../tools/gate/browser-check.mjs";

const SITE = fileURLToPath(new URL("../build/site", import.meta.url));
const CHROME = process.env.CHROME || "google-chrome";
const skip = !existsSync(join(SITE, "simulation", "index.html"))
  ? "no built site: run ./dev site"
  : spawnSync(CHROME, ["--version"]).status !== 0 && "no Chrome";
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

// Runs before the page's own scripts. __KILL__ is "living" or "copy": the first instance that steps is the
// living world, the last one made is the copy. __SEEN__ counts frames and engine steps.
const WATCH = `(() => {
  const made = [];
  const seen = (window.__SEEN__ = { frames: 0, steps: 0 });
  let living = null;
  const ask = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (fn) => (seen.frames++, ask(fn));
  const Instance = WebAssembly.Instance;
  const watch = (instance) => {
    const real = instance.exports;
    if (typeof real.ant_step !== "function") return instance;
    made.push(instance);
    const dead = () => (window.__KILL__ === "living" && instance === living) || (window.__KILL__ === "copy" && instance === made.at(-1));
    const value = {
      ...real,
      ant_step: (...args) => (living ??= instance, seen.steps++, real.ant_step(...args)),
      ant_read_stats: (handle, colony, ptr, len) => {
        const count = real.ant_read_stats(handle, colony, ptr, len);
        if (dead()) new Float32Array(real.memory.buffer, ptr + 4, 4).fill(0);
        return count;
      },
    };
    Object.defineProperty(instance, "exports", { value });
    return instance;
  };
  WebAssembly.Instance = class extends Instance {
    constructor(...args) {
      super(...args);
      watch(this);
    }
  };
  for (const name of ["instantiate", "instantiateStreaming"]) {
    const real = WebAssembly[name];
    WebAssembly[name] = async (...args) => {
      const result = await real(...args);
      watch(result.instance ?? result);
      return result;
    };
  }
})()`;

async function page(t, url) {
  const profile = mkdtempSync(join(tmpdir(), "ai-ant-break-end-"));
  const flags = (process.env.CHROME_FLAGS ?? "").split(" ").filter(Boolean);
  const child = spawn(
    CHROME,
    ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run",
      "--enable-unsafe-swiftshader", "--window-size=1280,900", ...flags, "about:blank"],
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
    if (message.method === "Runtime.exceptionThrown") errors.push(message.params.exceptionDetails.text);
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
  await send("Page.addScriptToEvaluateOnNewDocument", { source: WATCH }, sessionId);
  const evaluate = async (expression) => {
    const params = { expression, returnByValue: true };
    const { result, exceptionDetails } = await send("Runtime.evaluate", params, sessionId);
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };
  const until = async (expression) => {
    for (const end = Date.now() + 60_000; Date.now() < end; await wait(50)) {
      if (await evaluate(expression)) return;
    }
    assert.fail(`never true: ${expression}`);
  };
  await send("Page.navigate", { url }, sessionId);
  await until("Boolean(window.__AI_ANT__) && window.__SEEN__.steps > 0");
  return { evaluate, until, errors };
}

const text = (id) => `document.getElementById("${id}").textContent`;
const press = (id) => `document.getElementById("${id}").click()`;
const speed = (times) => `document.querySelector('[data-speed="${times}"]').click()`;
const busy = 'document.getElementById("btn-break").getAttribute("aria-disabled")';

// A comparison under way on seed 1, at 16×
async function comparing(t) {
  const server = await serve(SITE);
  t.after(() => server.close());
  const run = await page(t, `${server.url}simulation/?mode=break-the-colony`);
  const { evaluate, until } = run;
  await evaluate(`(() => {
    const seed = document.getElementById("input-seed");
    seed.value = "1";
    seed.dispatchEvent(new Event("change", { bubbles: true }));
  })()`);
  await evaluate(speed(16));
  await until("window.__AI_ANT__.getInfo().tick >= 1800");
  await evaluate(press("btn-break"));
  await until(`${text("break-result")}.includes("Comparing")`);
  return run;
}

test("the colony dies during a comparison: a result, a free button, and nothing runs after", { skip, timeout: 120_000 }, async (t) => {
  const { evaluate, until, errors } = await comparing(t);
  // Dies between two steps of one frame: the frame has to see it itself
  await evaluate('window.__KILL__ = "living"');
  await until(`${text("colony-end-text")}.includes("died out")`);
  assert.match(await evaluate(text("break-result")), /Your ants died out, so the comparison ended early\. Since the cut they had brought home \d+ food and the untouched copy \d+\.$/);
  assert.equal(await evaluate(busy), "false");
  await wait(500);
  const stopped = await evaluate("({ ...window.__SEEN__ })");
  await wait(1000);
  assert.deepEqual(await evaluate("({ ...window.__SEEN__ })"), stopped, "no step and no frame after the end");
  // The button does not start a comparison that could never run
  await evaluate(press("btn-break"));
  assert.equal(await evaluate(text("break-result")), "The colony has died out. Nothing was removed.");
  assert.equal(await evaluate(busy), "false");
  assert.deepEqual(errors, []);
});

test("the copy dies during a comparison: the result says so", { skip, timeout: 180_000 }, async (t) => {
  const { evaluate, until, errors } = await comparing(t);
  await evaluate('window.__KILL__ = "copy"');
  await until(`${text("break-result")}.includes("untouched copy")`);
  const said = await evaluate(text("break-result"));
  assert.match(said, /The untouched copy died out before the end/);
  assert.doesNotMatch(said, /brought home more/);
  assert.equal(await evaluate(busy), "false");
  assert.deepEqual(errors, []);
});

test("no step follows the one after which the colony reads dead", { skip, timeout: 120_000 }, async (t) => {
  const { evaluate, until, errors } = await comparing(t);
  // Put on from inside a step, so that the death falls in the middle of a frame at 16×
  await evaluate(`(() => {
    const seen = window.__SEEN__;
    const at = seen.steps + 3;
    let steps = seen.steps;
    Object.defineProperty(seen, "steps", { configurable: true, enumerable: true, get: () => steps, set: (n) => {
      steps = n;
      if (n === at) window.__KILL__ = "living";
    } });
    window.__AT__ = at;
  })()`);
  await until(`${text("colony-end-text")}.includes("died out")`);
  await wait(500);
  // That step was the living world's; the copy's step of the same tick is still taken
  const after = await evaluate("window.__SEEN__.steps - window.__AT__");
  assert.ok(after <= 1, `${after} steps after the death`);
  assert.deepEqual(errors, []);
});
