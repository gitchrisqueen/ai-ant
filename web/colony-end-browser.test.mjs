// The end of a colony in an installed Chrome, over the DevTools protocol, as tools/gate/browser-check.mjs does.
// Needs the built site (./dev site) and Chrome; without either it is skipped, and says so.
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

// Runs before the page's own scripts: counts frames asked for and calls of the engine's step function.
const WATCH = `(() => {
  const seen = (window.__SEEN__ = { frames: 0, steps: 0 });
  const ask = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (fn) => (seen.frames++, ask(fn));
  const watch = (instance) => {
    const real = instance.exports;
    if (typeof real.ant_step === "function") {
      const value = { ...real, ant_step: (...args) => (seen.steps++, real.ant_step(...args)) };
      Object.defineProperty(instance, "exports", { value });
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

async function browser(t) {
  const profile = mkdtempSync(join(tmpdir(), "ai-ant-end-"));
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
  return { send, errors };
}

const name = "after the last colony dies, no tick runs and no frame is asked for until a new one";
test(name, { skip, timeout: 90_000 }, async (t) => {
  const server = await serve(SITE);
  t.after(() => server.close());
  const { send, errors } = await browser(t);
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
    for (const end = Date.now() + 20_000; Date.now() < end; await wait(50)) {
      if (await evaluate(expression)) return;
    }
    assert.fail(`never true: ${expression}`);
  };
  const seen = () => evaluate("({ ...window.__SEEN__ })");
  const text = () => evaluate('document.getElementById("colony-end-text").textContent');
  const click = { button: "left", clickCount: 1 };
  const mouse = async (type, at) => send("Input.dispatchMouseEvent", { type, ...at, ...click }, sessionId);

  // A query keeps the page from its fast start.
  await send("Page.navigate", { url: `${server.url}simulation/?check` }, sessionId);
  await until("Boolean(window.__AI_ANT__) && window.__SEEN__.steps > 0");

  // "Remove ants" with the widest brush, on a new world so that the queen has not laid yet: her first egg
  // takes 15 ticks, half a second (200 food at the start, 3000 an egg, core/world.blood).
  await evaluate(`(() => {
    document.querySelector('[data-tool="remove-ants"]').click();
    const brush = document.getElementById("slider-brush");
    brush.value = brush.max;
    brush.dispatchEvent(new Event("input", { bubbles: true }));
    document.getElementById("btn-restart").click();
  })()`);
  // Read again for each press: the notice above the field moves it down.
  const nest = (colony) => evaluate(`(() => {
    const canvas = document.getElementById("colony-canvas");
    canvas.scrollIntoView({ block: "center" });
    const box = canvas.getBoundingClientRect();
    const view = window.__AI_ANT__.getView(); // the kind of a nest, below, is 3 (core/world.blood)
    const { things } = window.__AI_ANT__.snapshot();
    const size = things.length / window.__AI_ANT__.getInfo().thingCount;
    for (let o = 0; o < things.length; o += size) {
      if (things[o] !== 3 || things[o + 4] !== ${colony}) continue;
      return {
        x: box.left + ((things[o + 1] - view.x) / view.w) * box.width,
        y: box.top + ((things[o + 2] - view.y) / view.h) * box.height,
      };
    }
  })()`);
  const removeAnts = async (colony) => {
    const at = await nest(colony);
    assert.ok(at, `a nest of colony ${colony}`);
    await mouse("mousePressed", at);
    await mouse("mouseReleased", at);
  };

  await removeAnts(0);
  await until('document.getElementById("colony-end-text").textContent !== ""');
  assert.match(await text(), /^Colony A has died out\. .* Colony B goes on\.$/);
  const going = await seen();
  await wait(500);
  assert.ok((await seen()).steps > going.steps, "Colony B goes on");

  // The last colony: a new world with one colony.
  await evaluate('document.getElementById("btn-col-1").click()');
  // The press on the field takes the focus. Give it to Pause, which is switched off at the end.
  await evaluate(`(() => {
    const pause = document.getElementById("btn-pause");
    document.activeElement.blur();
    document.getElementById("colony-canvas").addEventListener("focus", () => pause.focus(), { once: true });
  })()`);
  await removeAnts(0);
  await until('document.getElementById("colony-end-text").textContent.startsWith("The colony has died out.")');
  await wait(500);
  const stopped = await seen();
  await wait(1500);
  assert.deepEqual(await seen(), stopped, "no tick and no frame after the end");
  const focused = await evaluate("document.activeElement.id");
  assert.equal(focused, "btn-colony-end", "the focus goes from Pause to the button");
  t.diagnostic(`at the end: ${JSON.stringify(stopped)}; 1.5 s later: ${JSON.stringify(await seen())}`);

  // A view change draws once.
  await evaluate('document.getElementById("btn-zoom-in").click()');
  await wait(500);
  const zoomed = await seen();
  assert.equal(zoomed.steps, stopped.steps);
  assert.ok(zoomed.frames > stopped.frames && zoomed.frames - stopped.frames <= 2, "a zoom draws once");
  await wait(500);
  assert.deepEqual(await seen(), zoomed);

  await evaluate('document.getElementById("btn-colony-end").click()');
  await wait(1000);
  const again = await seen();
  assert.ok(again.steps > zoomed.steps + 5, "ticks run again");
  assert.ok(again.frames > zoomed.frames + 5, "frames run again");
  t.diagnostic(`after a zoom: ${JSON.stringify(zoomed)}; 1 s after the button: ${JSON.stringify(again)}`);
  assert.equal(await text(), "");
  assert.deepEqual(errors, []);
});
