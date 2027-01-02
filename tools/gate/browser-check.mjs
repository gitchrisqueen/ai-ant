// Opens the home page and the simulation in an installed Chrome, over the DevTools protocol.
// Usage: node tools/gate/browser-check.mjs <base URL> --expect-commit SHA | --expect-version V
//        node tools/gate/browser-check.mjs --serve build/site --expect-commit SHA
// --serve serves that folder under /ai-ant/ on 127.0.0.1 first. CHROME names another Chrome.
// CHROME_FLAGS adds flags, for a machine where Chrome's sandbox cannot start.
// The home page says it is ready with data-ready on <html>. The whole check has one deadline.
// A page must end on the address that was asked for, apart from query and hash: a redirect is a problem.
// With `live` (a deployed site, not the command line) the query counts too, and the build stamps in the pages
// must match: a stamp, version or commit of another build is reported as OTHER_BUILD.
import { spawn } from "node:child_process";
import { createReadStream, mkdtempSync, rmSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, join, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";

const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css",
  ".json": "application/json", ".wasm": "application/wasm", ".txt": "text/plain", ".svg": "image/svg+xml",
  ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".mp4": "video/mp4", ".webm": "video/webm",
};
export const OTHER_BUILD = "other build: ";
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

// Runs before the page's own scripts: counts engine modules instantiated and calls of their step function.
const WATCH = `(() => {
  const seen = (window.__WASM_SEEN__ = { instances: 0, steps: 0 });
  const watch = (instance) => {
    seen.instances++;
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

// The commits in the home page's links to its own source, and the version and commit the simulation shows.
const HOME_STAMP = `[...new Set([...document.querySelectorAll('a[href*="github.com/gitchrisqueen/ai-ant/blob/"]')].map((a) => a.href.split("/blob/")[1].split("/")[0]))]`;
const BADGE = `(() => {
  const badge = document.getElementById("app-version");
  return { version: badge?.textContent.trim() ?? "", commit: badge?.title.replace(/^commit /, "") ?? "" };
})()`;

// The part of the colony canvas inside its border, padding and the viewport, or null if it is not rendered there.
const CANVAS_AREA = `(() => {
  const canvas = document.getElementById("colony-canvas");
  if (!canvas?.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true })) return null;
  const box = canvas.getBoundingClientRect();
  const css = getComputedStyle(canvas);
  // Border and padding are in CSS pixels, the box is on screen: a transform can scale it.
  const scale = { Left: box.width / canvas.offsetWidth, Top: box.height / canvas.offsetHeight };
  scale.Right = scale.Left;
  scale.Bottom = scale.Top;
  // Two pixels more, so that no blended edge is in the picture.
  const edge = (side) => 2 + scale[side] * (parseFloat(css["border" + side + "Width"]) + parseFloat(css["padding" + side]));
  const x = Math.max(box.left + edge("Left"), 0);
  const y = Math.max(box.top + edge("Top"), 0);
  const width = Math.min(box.right - edge("Right"), innerWidth) - x;
  const height = Math.min(box.bottom - edge("Bottom"), innerHeight) - y;
  return width >= 1 && height >= 1 ? { x: x + scrollX, y: y + scrollY, width, height, scale: 1 } : null;
})()`;

// Whether a base64 PNG has more than one colour. It runs in the page, which can decode it.
const VARIED = `async (data) => {
  const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
  const image = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
  const pen = new OffscreenCanvas(image.width, image.height).getContext("2d");
  pen.drawImage(image, 0, 0);
  const pixels = new Uint32Array(pen.getImageData(0, 0, image.width, image.height).data.buffer);
  return pixels.some((pixel) => pixel !== pixels[0]);
}`;

/** Serves `folder` under /ai-ant/, as GitHub Pages does, so that a path from the root fails. */
export async function serve(folder) {
  const root = resolve(folder);
  const server = createServer((request, response) => {
    try {
      const path = decodeURIComponent(new URL(request.url, "http://x").pathname);
      if (!path.startsWith("/ai-ant/")) throw new Error("outside");
      let file = resolve(root, `.${path.slice("/ai-ant".length)}`);
      if (file !== root && !file.startsWith(root + sep)) throw new Error("outside");
      if (statSync(file).isDirectory()) file = join(file, "index.html");
      const size = statSync(file).size;
      response.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream", "content-length": size });
      createReadStream(file).pipe(response);
    } catch {
      response.writeHead(404).end("not found");
    }
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  return { url: `http://127.0.0.1:${server.address().port}/ai-ant/`, close: () => (server.closeAllConnections(), server.close()) };
}

async function launch(deadline) {
  const profile = mkdtempSync(join(tmpdir(), "ai-ant-chrome-"));
  const extra = (process.env.CHROME_FLAGS ?? "").split(" ").filter(Boolean);
  const child = spawn(
    process.env.CHROME || "google-chrome",
    ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "--enable-unsafe-swiftshader", ...extra, "about:blank"],
    // Its own process group, so that its helper processes die with it.
    { stdio: ["ignore", "ignore", "pipe"], detached: true },
  );
  const exited = new Promise((done) => child.once("close", done));
  const kill = () => {
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch {
      // Already gone, or it never started.
    }
  };
  const pending = new Map();
  let expired = "";
  const overall = setTimeout(() => {
    expired = `the browser check did not finish within ${deadline / 1000} s`;
    kill();
    for (const { failed } of pending.values()) failed(new Error(expired));
  }, deadline);
  const interrupted = () => (kill(), process.exit(130));
  process.once("SIGINT", interrupted).once("SIGTERM", interrupted);
  const stop = async () => {
    clearTimeout(overall);
    process.off("SIGINT", interrupted).off("SIGTERM", interrupted);
    kill();
    // A helper that left the group can hold the pipe open, and then "close" never comes. So close our end first.
    child.stderr?.destroy();
    let timer;
    await Promise.race([exited, new Promise((done) => (timer = setTimeout(done, 1000)))]);
    clearTimeout(timer);
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  };
  let socket;
  try {
    const address = await new Promise((found, failed) => {
      let log = "";
      const timer = setTimeout(() => failed(new Error(`Chrome did not start:\n${log}`)), 30_000);
      const fail = (why) => (clearTimeout(timer), failed(new Error(why)));
      child.once("error", (err) => fail(`Chrome did not start: ${err.message}`));
      child.once("exit", () => fail(`Chrome stopped:\n${log}`));
      child.stderr.on("data", (data) => {
        log += data;
        const match = log.match(/DevTools listening on (ws:\S+)/);
        if (match) {
          clearTimeout(timer);
          found(match[1]);
        }
      });
    });
    socket = new WebSocket(address);
    await new Promise((open, failed) => {
      socket.onopen = open;
      socket.onerror = () => failed(new Error("cannot reach Chrome"));
    });
  } catch (err) {
    await stop();
    throw expired ? new Error(expired) : err;
  }
  let last = 0;
  const listeners = [];
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (!message.id) return listeners.forEach((listen) => listen(message));
    const { done, failed } = pending.get(message.id) ?? {};
    pending.delete(message.id);
    if (message.error) failed?.(new Error(message.error.message));
    else done?.(message.result);
  };
  return {
    listeners,
    expired: () => expired,
    send(method, params = {}, sessionId) {
      if (expired) return Promise.reject(new Error(expired));
      const id = ++last;
      socket.send(JSON.stringify({ id, method, params, sessionId }));
      return new Promise((done, failed) => {
        const timer = setTimeout(() => failed(new Error(`${method} got no answer`)), 60_000);
        pending.set(id, {
          done: (value) => (clearTimeout(timer), done(value)),
          failed: (err) => (clearTimeout(timer), failed(err)),
        });
      });
    },
    async close() {
      socket.close();
      await stop();
    },
  };
}

/** Opens one page in its own tab. Every error and failed request goes into `problems`. */
async function open(chrome, url, problems) {
  const { targetId } = await chrome.send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await chrome.send("Target.attachToTarget", { targetId, flatten: true });
  const requests = new Map();
  let loaded = false;
  chrome.listeners.push(({ method, params, sessionId: from }) => {
    if (from !== sessionId) return;
    const report = (text) => problems.push(`${url}: ${text}`);
    if (method === "Page.loadEventFired") loaded = true;
    else if (method === "Runtime.exceptionThrown") {
      const { exception, text } = params.exceptionDetails;
      report(`uncaught: ${(exception?.description ?? text).split("\n")[0]}`);
    } else if (method === "Runtime.consoleAPICalled" && (params.type === "error" || params.type === "assert")) {
      report(`console error: ${params.args.map((a) => a.value ?? a.description).join(" ")}`);
    } else if (method === "Log.entryAdded" && params.entry.level === "error") {
      report(`console error: ${params.entry.text} ${params.entry.url ?? ""}`);
    } else if (method === "Network.requestWillBeSent") requests.set(params.requestId, params.request.url);
    else if (method === "Network.responseReceived" && params.response.status >= 400) {
      report(`request failed: ${params.response.status} ${params.response.url}`);
    } else if (method === "Network.loadingFailed" && !params.canceled) {
      report(`request failed: ${params.errorText} ${requests.get(params.requestId)}`);
    }
  });
  for (const domain of ["Page", "Runtime", "Log", "Network"]) await chrome.send(`${domain}.enable`, {}, sessionId);
  await chrome.send("Page.addScriptToEvaluateOnNewDocument", { source: WATCH }, sessionId);
  const evaluate = async (expression) => {
    const { result, exceptionDetails } = await chrome.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId);
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description?.split("\n")[0] ?? exceptionDetails.text);
    return result.value;
  };
  const until = async (test, ms = 30_000) => {
    for (const end = Date.now() + ms; Date.now() < end; await wait(100)) {
      if (chrome.expired()) throw new Error(chrome.expired());
      if (await test()) return true;
    }
    return false;
  };
  const { errorText } = await chrome.send("Page.navigate", { url }, sessionId);
  if (errorText) problems.push(`${url}: ${errorText}`);
  else if (!(await until(() => loaded))) problems.push(`${url}: the page did not finish loading`);
  const capture = async (clip) => (await chrome.send("Page.captureScreenshot", { format: "png", clip }, sessionId)).data;
  const stayed = async (live) => {
    const asked = new URL(url);
    const ended = await evaluate(live ? 'location.href.split("#")[0]' : "location.origin + location.pathname");
    if (ended !== (live ? asked.href : asked.origin + asked.pathname)) problems.push(`${url}: ended on another address, ${ended}`);
  };
  return { evaluate, until, capture, stayed, close: () => chrome.send("Target.closeTarget", { targetId }) };
}

async function simulation(page, url, expect, problems) {
  const report = (text) => problems.push(`${url}: ${text}`);
  if (expect.live) {
    const shown = await page.evaluate(BADGE);
    // A part that is there and differs is another build. A part that is missing is a fault of the page.
    if ((shown.version && shown.version !== expect.version) || (shown.commit && shown.commit !== expect.commit)) {
      report(`${OTHER_BUILD}the page shows version ${shown.version || "(none)"}, commit ${shown.commit || "(none)"}`);
    } else if (!shown.version || !shown.commit) report("the page shows no build stamp");
  }
  if (!(await page.until(() => page.evaluate("Boolean(window.__AI_ANT__)")))) return report("the simulation never started");
  const info = () => page.evaluate("window.__AI_ANT__.getInfo()");
  const { isStandin, tick: first } = await info();
  if (isStandin !== false) report("it runs the JavaScript stand-in, not the WebAssembly engine");
  const seen = () => page.evaluate("window.__WASM_SEEN__");

  const built = await page.evaluate('fetch("./version.json", { cache: "no-store", redirect: "error" }).then((r) => r.json())');
  if (expect.version && built.version !== expect.version) report(`${OTHER_BUILD}version is ${built.version}, expected ${expect.version}`);
  if (expect.commit && built.commit !== expect.commit) {
    report(`${OTHER_BUILD}built from commit ${built.commit || "(none)"}, expected ${expect.commit}`);
  }

  const rises = (from) => page.until(async () => (await info()).tick > from, 15_000);
  const before = (await seen()).steps;
  if (!(await rises(first))) return report("the tick count does not rise");
  const stepping = async () => {
    const { instances, steps } = await seen();
    return instances > 0 && steps > before;
  };
  if (!(await page.until(stepping, 5000))) report("no WebAssembly engine was seen stepping in the browser");
  let fault;
  const visible = async () => {
    const area = await page.evaluate(CANVAS_AREA);
    if (!area) fault = "the colony canvas is not visible";
    else if (!(await page.evaluate(`(${VARIED})(${JSON.stringify(await page.capture(area))})`))) fault = "the colony canvas is one flat colour";
    else return true;
    return false;
  };
  if (!(await page.until(visible, 10_000))) report(fault);
  const press = () => page.evaluate('document.getElementById("btn-pause").click()');
  await press();
  await wait(300);
  const paused = (await info()).tick;
  await wait(1000);
  if ((await info()).tick !== paused) report("Pause did not stop the clock");
  await press();
  if (!(await rises(paused))) report("Resume did not start the clock again");
  await arena(page, report);
}

// The Arena loads its own files when its tab opens, so a release can break it unseen. Opens it, waits until its
// controls are shown and the run button works, then goes back. Not for a version without the tab or that button.
// The run button can sit in a closed fold, so the controls are asked if they are shown, not the button.
const ARENA_TAB = 'document.querySelector("button[data-mode=arena]")';
const ARENA_READY = `(() => {
  const run = document.getElementById("btn-arena-run");
  return Boolean(run && !run.disabled && document.getElementById("arena-controls").checkVisibility());
})()`;
async function arena(page, report) {
  if (!(await page.evaluate(`Boolean(${ARENA_TAB} && document.getElementById("btn-arena-run"))`))) return;
  await page.evaluate(`${ARENA_TAB}.click()`);
  // Its module, setups and standings come over the network: a slow line needs time, a missing file does not get better.
  if (!(await page.until(() => page.evaluate(ARENA_READY), 20_000))) {
    const said = await page.evaluate('document.getElementById("arena-status")?.textContent.trim() ?? ""');
    report(`the Arena did not open: its controls were not shown within 20 s${said ? ` (the page says: ${said})` : ""}`);
  }
  await page.evaluate('document.getElementById("btn-back-living-arena")?.click()');
}

/**
 * Returns the list of problems. An empty list is a pass. It throws when the browser did not start.
 * `expect.readyMark: false` is for a home page published without data-ready: it is given a few seconds instead.
 */
export async function check(base, expect, deadline = 120_000) {
  if (!expect.version && !expect.commit) throw new Error("name the expected version or commit");
  const root = base.endsWith("/") ? base : `${base}/`;
  const problems = [];
  const chrome = await launch(deadline);
  let url = root;
  try {
    const home = await open(chrome, url, problems);
    if (expect.readyMark === false) await wait(5000);
    else if (!(await home.until(() => home.evaluate("Boolean(document.documentElement.dataset.ready)")))) {
      problems.push(`${url}: the home page never said it was ready`);
    }
    if (expect.live) {
      const commits = await home.evaluate(HOME_STAMP);
      if (!commits.length) problems.push(`${url}: the page shows no build stamp`);
      else if (commits.join() !== expect.commit) problems.push(`${url}: ${OTHER_BUILD}the page links commit ${commits.join(", ")}`);
    }
    await home.stayed(expect.live);
    await home.close();
    url = new URL("simulation/", root).href;
    const page = await open(chrome, url, problems);
    await simulation(page, url, expect, problems);
    await wait(500);
    await page.stayed(expect.live);
  } catch (err) {
    problems.push(`${url}: ${chrome.expired() || err.message}`);
  } finally {
    await chrome.close();
  }
  return problems;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const take = (name) => (args.includes(name) ? args.splice(args.indexOf(name), 2)[1] : undefined);
  const folder = take("--serve");
  const expect = { version: take("--expect-version"), commit: take("--expect-commit") };
  if ((!folder && !args[0]) || (!expect.version && !expect.commit)) {
    console.error("usage: browser-check.mjs <base URL> | --serve build/site, with --expect-commit SHA or --expect-version V");
    process.exit(2);
  }
  const server = folder ? await serve(folder) : null;
  try {
    const problems = await check(server?.url ?? args[0], expect);
    for (const problem of problems) console.log(`::error::${problem.replace(/[\r\n]+/g, " ")}`);
    console.log(problems.length ? `browser check: ${problems.length} problem(s)` : "browser check passed");
    process.exitCode = problems.length ? 1 : 0;
  } finally {
    server?.close();
  }
}
