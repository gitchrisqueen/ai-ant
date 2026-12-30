// The food in the nest in an installed Chrome: its seeds, the line when there is no room, and what a recording
// holds. Needs the built site (./dev site) and Chrome; without either it is skipped, and says so.
// CHROME names another Chrome. CHROME_FLAGS adds flags.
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

// Runs before the page's own scripts. Keeps the text of a saved recording, and on request reports that no food
// is delivered (stats 10), as in a nest with no room.
const WATCH = `(() => {
  const keep = URL.createObjectURL.bind(URL);
  URL.createObjectURL = (blob) => (blob.type === "application/json" && blob.text().then((t) => (window.__SAVED__ = t)), keep(blob));
  HTMLAnchorElement.prototype.click = function () {};
  const watch = (instance) => {
    const real = instance.exports;
    if (typeof real.ant_read_stats === "function") {
      const ant_read_stats = (handle, colony, ptr, len) => {
        const n = real.ant_read_stats(handle, colony, ptr, len);
        if (window.__FULL__ && n) new Float32Array(real.memory.buffer, ptr, len)[10] = 0;
        return n;
      };
      Object.defineProperty(instance, "exports", { value: { ...real, ant_read_stats } });
    }
    return instance;
  };
  WebAssembly.Instance = class extends WebAssembly.Instance {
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

// Pixels of a seed's own yellow in the picture of the nest.
const SEEDS = `(() => {
  const canvas = document.querySelector("#nest-panel canvas");
  const { data } = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
  let n = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (Math.abs(data[i] - 220) < 9 && Math.abs(data[i + 1] - 192) < 9 && Math.abs(data[i + 2] - 76) < 12) n++;
  }
  return n;
})()`;

async function page(t, url) {
  const profile = mkdtempSync(join(tmpdir(), "ai-ant-food-"));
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
    for (const end = Date.now() + 25_000; Date.now() < end; await wait(100)) {
      if (await evaluate(expression)) return;
    }
    assert.fail(`never true: ${expression}`);
  };
  await send("Page.navigate", { url }, sessionId);
  await until("Boolean(window.__AI_ANT__) && window.__AI_ANT__.getInfo().tick > 0");
  return { evaluate, until, errors };
}

const name = "the nest shows its food, says once that there is no room, and a recording holds the keys";
test(name, { skip, timeout: 90_000 }, async (t) => {
  const server = await serve(SITE);
  t.after(() => server.close());
  // A query keeps the page from its fast start.
  const { evaluate, until, errors } = await page(t, `${server.url}simulation/?check`);
  const said = () => evaluate('document.querySelector(".nest-hungry").textContent');
  const saved = async () => {
    await evaluate('window.__SAVED__ = null; document.getElementById("btn-save-run").click()');
    await until("Boolean(window.__SAVED__)");
    return JSON.parse(await evaluate("window.__SAVED__")).start.keys;
  };

  await until(`${SEEDS} > 20`);
  assert.equal(await said(), "", "a new nest has room");
  const keys = await saved();
  assert.deepEqual([keys[21], keys[31], keys[32]], [1, 1, 1]);

  await evaluate('window.__FULL__ = true; document.querySelector(\'[data-speed="16"]\').click()');
  await until('document.querySelector(".nest-hungry").textContent !== ""');
  const line = await evaluate('(({ textContent, role }) => [textContent, role])(document.querySelector(".nest-hungry"))');
  assert.deepEqual(line, ["No room for food. The ants must dig.", "status"]);

  // Without digging: no seeds, no line, and none of the keys.
  const off = '[...document.querySelectorAll("#nest-panel button")].find((b) => b.textContent === "Restart without digging")';
  await evaluate(`window.__FULL__ = false; ${off}.click()`);
  await until(`${SEEDS} === 0`);
  assert.equal(await said(), "");
  const plain = await saved();
  assert.deepEqual([plain[21], plain[31], plain[32]], [undefined, undefined, undefined]);
  assert.deepEqual(errors, []);
});
