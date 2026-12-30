#!/usr/bin/env node
// Takes the launch pictures from the built page, in a visible Chrome on a real graphics card.
// The same seed and tick give the same world. No packages: Node 22 or newer and Google Chrome.
//
//   node bench/capture.mjs [--html build/ai-ant.html] [--out build/captures]
//                          [--seed 1155] [--tick 2700] [--scale 2]
//
// Writes field-light/dark.png and trail-light/dark.png (the field alone, 1440 x 900), and
// page-light/dark.png (the whole page in a 1440 x 900 window). Each is `scale` times that in pixels.
// CHROME=/path/to/chrome picks the browser. --headless and --allow-software are for checking the
// script where there is no screen or graphics card; pictures taken that way are not for publishing.

import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const WIDTH = 1440;
const HEIGHT = 900;
const CLOSE_ZOOM = 5;
const ANT_STRIDE = 8;
const THING_STRIDE = 5;

// The field fills the window, with nothing of the page over or round it
const FIELD_ONLY = `
  html, body { overflow: hidden !important; }
  .stage-frame { position: fixed !important; inset: 0 !important; z-index: 2147483647 !important;
    width: 100vw !important; height: 100vh !important; max-height: none !important;
    aspect-ratio: auto !important; border: 0 !important; }
  #overview, #field-cursor { display: none !important; }
`;

/**
 * The busiest spot on a trail: the ant outside, away from the nests, with the most ants close by.
 * Ties go to the first, so the same world gives the same spot.
 */
export function busiestSpot(ants, things) {
  const nests = [];
  for (let o = 0; o < things.length; o += THING_STRIDE) {
    if (things[o] === 3) nests.push([things[o + 1], things[o + 2]]);
  }
  const outside = [];
  for (let o = 0; o < ants.length; o += ANT_STRIDE) {
    const [x, y, , state] = ants.slice(o, o + 4);
    if (state !== 2 && nests.every(([nx, ny]) => Math.hypot(x - nx, y - ny) > 70)) outside.push([x, y]);
  }
  let best = { x: 512, y: 320, near: -1 };
  for (const [x, y] of outside) {
    const near = outside.filter(([a, b]) => Math.abs(a - x) < 60 && Math.abs(b - y) < 38).length;
    if (near > best.near) best = { x, y, near };
  }
  return { x: best.x, y: best.y };
}

function findChrome() {
  const places = [
    process.env.CHROME,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    `${process.env.HOME}/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`,
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
  ];
  const found = places.find((p) => p && existsSync(p));
  if (!found) throw new Error("Google Chrome not found. Set CHROME=/path/to/chrome.");
  return found;
}

const wait = (ms) => new Promise((done) => setTimeout(done, ms));

export async function launch({ headless, allowSoftware }) {
  const profile = mkdtempSync(join(tmpdir(), "ai-ant-capture-"));
  const extraFlags = (process.env.CHROME_FLAGS || "").split(/\s+/).filter(Boolean);
  const flags = [
    `--user-data-dir=${profile}`,
    "--remote-debugging-port=0",
    "--no-first-run",
    "--no-default-browser-check",
    "--use-mock-keychain",
    "--password-store=basic",
    "--disable-background-timer-throttling",
    "--disable-backgrounding-occluded-windows",
    "--disable-renderer-backgrounding",
    `--window-size=${WIDTH},${HEIGHT + 90}`,
    ...(headless ? ["--headless=new"] : []),
    ...(allowSoftware ? ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] : []),
    ...extraFlags,
    "about:blank",
  ];
  const chrome = spawn(findChrome(), flags, { stdio: "ignore" });
  const gone = new Promise((done) => chrome.on("exit", done));
  const close = async () => {
    chrome.kill();
    await Promise.race([gone, wait(5000)]);
    await wait(1000); // Chrome's helpers finish writing after the browser itself has gone
    try {
      rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    } catch {
      // Chrome's helpers can still be writing. It is a temporary folder, and no reason to fail
    }
  };

  try {
    const portFile = join(profile, "DevToolsActivePort");
    let port = "";
    for (let i = 0; i < 150 && !port; i++) {
      await wait(200);
      if (existsSync(portFile)) port = readFileSync(portFile, "utf8").split("\n")[0];
    }
    if (!port) throw new Error("Chrome did not start its debugging port.");
    let target;
    for (let i = 0; i < 50 && !target; i++) {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      target = list.find((t) => t.type === "page");
      if (!target) await wait(200);
    }
    const socket = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((done, fail) => {
      socket.onopen = done;
      socket.onerror = () => fail(new Error("Could not connect to Chrome."));
    });

    let id = 0;
    const pending = new Map();
    const errors = [];
    socket.onmessage = (event) => {
      const message = JSON.parse(event.data);
      if (message.id) {
        const call = pending.get(message.id);
        pending.delete(message.id);
        if (message.error) call.fail(new Error(message.error.message));
        else call.done(message.result);
      } else if (message.method === "Runtime.exceptionThrown") {
        errors.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text);
      } else if (message.method === "Runtime.consoleAPICalled" && message.params.type === "error") {
        errors.push(message.params.args.map((a) => a.value ?? a.description).join(" "));
      }
    };
    const send = (method, params = {}) =>
      new Promise((done, fail) => {
        pending.set(++id, { done, fail });
        socket.send(JSON.stringify({ id, method, params }));
      });
    const evaluate = async (expression) => {
      const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    };
    return { send, evaluate, errors, close: async () => (socket.close(), close()) };
  } catch (err) {
    await close();
    throw err;
  }
}

async function main() {
  const root = resolve(fileURLToPath(import.meta.url), "..", "..");
  const { values } = parseArgs({
    options: {
      html: { type: "string", default: join(root, "build", "ai-ant.html") },
      out: { type: "string", default: join(root, "build", "captures") },
      seed: { type: "string", default: "1155" },
      tick: { type: "string", default: "2700" },
      scale: { type: "string", default: "2" },
      headless: { type: "boolean", default: false },
      "allow-software": { type: "boolean", default: false },
    },
  });
  const [seed, tick, scale] = [values.seed, values.tick, values.scale].map(Number);
  const html = resolve(values.html);
  const out = resolve(values.out);
  const allowSoftware = values["allow-software"];
  if (typeof WebSocket === "undefined") throw new Error(`Node 22 or newer is needed, this is ${process.version}.`);
  if (!existsSync(html)) throw new Error(`${html} is missing. Build it with ./dev site, or pass --html.`);
  mkdirSync(out, { recursive: true });

  const browser = await launch({ headless: values.headless, allowSoftware });
  const { send, evaluate, errors } = browser;
  try {
    await send("Runtime.enable");
    await send("Page.enable");
    const size = { width: WIDTH, height: HEIGHT, deviceScaleFactor: scale, mobile: false };
    await send("Emulation.setDeviceMetricsOverride", size);
    await send("Emulation.setScrollbarsHidden", { hidden: true });
    const motion = { name: "prefers-reduced-motion", value: "no-preference" };
    await send("Emulation.setEmulatedMedia", { features: [motion] });
    await send("Page.navigate", { url: pathToFileURL(html).href + (allowSoftware ? "?draw=webgl" : "") });
    const started = "!!window.__AI_ANT__?.freezeAt && window.__AI_ANT__.getInfo().antCount > 0";
    for (let i = 0; !(await evaluate(started)); i++) {
      if (i > 300) throw new Error(`The page did not start. ${errors.join(" | ")}`);
      await wait(200);
    }
    await evaluate("window.__AI_ANT__.ready().then(() => true)");

    const info = await evaluate("window.__AI_ANT__.getInfo()");
    console.log(`drawing with ${info.backend}: ${info.rendererInfo}`);
    if (info.isStandin) throw new Error("This page runs the JavaScript stand-in. Build it again with ./dev site.");
    if ((info.backend !== "webgl2" || info.isSoftware) && !allowSoftware) {
      throw new Error("No graphics card is drawing. These would not be the launch pictures.");
    }
    const reached = await evaluate(`window.__AI_ANT__.freezeAt(${seed}, ${tick})`);
    console.log(`seed ${seed}, tick ${reached}`);

    // Two drawn frames after a change, then a moment for the compositor
    const settle = () =>
      evaluate("new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 400))))");
    const shoot = async (name) => {
      await settle();
      const { data } = await send("Page.captureScreenshot", { format: "png" });
      writeFileSync(join(out, `${name}.png`), Buffer.from(data, "base64"));
      console.log(`wrote ${join(out, `${name}.png`)}`);
    };
    const theme = (name) => evaluate(`window.__AI_ANT__.setTheme(${JSON.stringify(name)})`);

    // The whole page first, as a visitor sees it. The frame rate is hidden: the colony is stopped.
    await evaluate("document.getElementById('metric-fps').style.visibility = 'hidden'");
    for (const t of ["light", "dark"]) {
      await theme(t);
      await shoot(`page-${t}`);
    }

    const css = JSON.stringify(FIELD_ONLY);
    await evaluate(`document.head.append(Object.assign(document.createElement("style"), { textContent: ${css} }))`);
    const { ants, things } = await evaluate("window.__AI_ANT__.snapshot()");
    const spot = busiestSpot(ants, things);
    for (const t of ["light", "dark"]) {
      await theme(t);
      await evaluate("window.__AI_ANT__.look(512, 320, 1)");
      await shoot(`field-${t}`);
      await evaluate(`window.__AI_ANT__.look(${spot.x}, ${spot.y}, ${CLOSE_ZOOM})`);
      await shoot(`trail-${t}`);
    }
    if (errors.length) throw new Error(`The page reported errors: ${errors.join(" | ")}`);
    console.log("done, no page errors");
  } finally {
    await browser.close();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
