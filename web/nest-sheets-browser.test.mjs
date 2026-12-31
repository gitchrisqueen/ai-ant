// The nest picture after the canvases that are not on screen are emptied, as a browser may do: soil and ants must
// come back. Runs the built site (./dev site) in an installed Chrome;
// without either it is skipped, and says so. CHROME names another Chrome. CHROME_FLAGS adds flags.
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

// Runs before the page's own scripts. Keeps every canvas the page makes, and can empty those not on screen.
const WATCH = `(() => {
  const make = document.createElement.bind(document);
  const made = [];
  document.createElement = (tag, options) => {
    const node = make(tag, options);
    if (tag === "canvas") made.push(node);
    return node;
  };
  const wide = (w, h) => made.filter((c) => c.width === w && c.height === h);
  const solid = (c, x, y) => c.getContext("2d").getImageData(x, y, 1, 1).data[3] > 0;
  window.__SHEETS__ = {
    soil: () => wide(1536, 672).filter((c) => solid(c, 9, 9)).length,
    ants: () => wide(864, 96).filter((c) => solid(c, 48, 48)).length,
    seeThrough: () => wide(360, 40).filter((c) => !solid(c, 20, 20)).length,
    empty() {
      for (const c of made) {
        if (c.isConnected) continue;
        const ctx = c.getContext("2d");
        if (!ctx) continue; // a WebGL one
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, c.width, c.height);
        ctx.restore();
      }
    },
  };
})()`;

// The share of the lowest tenth of the slab, at its left, that is lighter than a tunnel.
const SOIL = `(() => {
  const canvas = document.querySelector("#nest-panel canvas");
  const w = Math.floor(canvas.width / 5), h = Math.floor(canvas.height / 10);
  const { data } = canvas.getContext("2d").getImageData(8, canvas.height - h - 8, w, h);
  let n = 0;
  for (let i = 0; i < data.length; i += 4) if (data[i] > 60) n++;
  return n / (w * h);
})()`;

async function page(t, url) {
  const profile = mkdtempSync(join(tmpdir(), "ai-ant-sheets-"));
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

const name = "the soil and the ants come back after the browser empties the pictures kept off screen";
test(name, { skip, timeout: 90_000 }, async (t) => {
  const server = await serve(SITE);
  t.after(() => server.close());
  // A query keeps the page from its fast start.
  const { evaluate, until, errors } = await page(t, `${server.url}simulation/?check`);
  await until("window.__SHEETS__.soil() > 0 && window.__SHEETS__.ants() > 0");
  await until(`${SOIL} > 0.95`);
  assert.equal(await evaluate("window.__SHEETS__.seeThrough()"), 0, "the pixel looked at in a small picture is solid");

  await evaluate("window.__SHEETS__.empty()");
  assert.equal(await evaluate("window.__SHEETS__.soil() + window.__SHEETS__.ants()"), 0, "all are empty");
  await until("window.__SHEETS__.soil() > 0 && window.__SHEETS__.ants() > 0");
  await until(`${SOIL} > 0.95`);

  // In 3D the queen's room beside the slab still shows an ant.
  await evaluate('[...document.querySelectorAll("#nest-panel button")].find((b) => b.textContent === "3D").click()');
  await wait(500);
  await evaluate("window.__SHEETS__.empty()");
  await until("window.__SHEETS__.ants() > 0");
  assert.deepEqual(errors, []);
});
