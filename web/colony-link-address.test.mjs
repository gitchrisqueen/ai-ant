// A colony link in an installed Chrome: the address lets go of it when the visitor starts a new colony, and a
// link to a dead colony says so only when its replay is over. Needs the built site (./dev site) and Chrome;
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

async function page(t, url) {
  const profile = mkdtempSync(join(tmpdir(), "ai-ant-link-"));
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
  const evaluate = async (expression) => {
    const params = { expression, returnByValue: true };
    const { result, exceptionDetails } = await send("Runtime.evaluate", params, sessionId);
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };
  const until = async (expression) => {
    for (const end = Date.now() + 30_000; Date.now() < end; await wait(50)) {
      if (await evaluate(expression)) return;
    }
    assert.fail(`never true: ${expression}`);
  };
  // Through an empty page, so that the same address is loaded again and not only its fragment changed
  const open = async (to) => {
    await send("Page.navigate", { url: "about:blank" }, sessionId);
    await until('location.href === "about:blank"');
    await send("Page.navigate", { url: to }, sessionId);
    await until("Boolean(window.__AI_ANT__)");
  };
  const mouse = (type, at) => send("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount: 1 }, sessionId);
  await open(url);
  return { evaluate, until, open, mouse, errors };
}

const press = (id) => `document.getElementById("${id}").click()`;
const said = 'document.getElementById("colony-end-text").textContent';
const replaying = 'document.getElementById("run-status").textContent.startsWith("Replaying")';

const name = "a link to a dead colony says so after its replay, and a new colony takes it out of the address";
test(name, { skip, timeout: 120_000 }, async (t) => {
  const server = await serve(SITE);
  t.after(() => server.close());
  // A query keeps the page from its fast start.
  const home = `${server.url}simulation/?check`;
  const { evaluate, until, open, mouse, errors } = await page(t, home);

  // One colony, every ant removed with the widest brush before the queen's first egg, then 150 ticks on
  await evaluate(`(() => {
    ${press("btn-col-1")};
    document.querySelector('[data-tool="remove-ants"]').click();
    const brush = document.getElementById("slider-brush");
    brush.value = brush.max;
    brush.dispatchEvent(new Event("input", { bubbles: true }));
    ${press("btn-restart")};
  })()`);
  const nest = await evaluate(`(() => {
    const canvas = document.getElementById("colony-canvas");
    canvas.scrollIntoView({ block: "center" });
    const box = canvas.getBoundingClientRect();
    const view = window.__AI_ANT__.getView(); // the kind of a nest, below, is 3 (core/world.blood)
    const { things } = window.__AI_ANT__.snapshot();
    const size = things.length / window.__AI_ANT__.getInfo().thingCount;
    for (let o = 0; o < things.length; o += size) {
      if (things[o] !== 3) continue;
      return {
        x: box.left + ((things[o + 1] - view.x) / view.w) * box.width,
        y: box.top + ((things[o + 2] - view.y) / view.h) * box.height,
      };
    }
  })()`);
  await mouse("mousePressed", nest);
  await mouse("mouseReleased", nest);
  await until(`${said}.startsWith("The colony has died out.")`);
  await evaluate("window.__AI_ANT__.hashAt(150)");
  await evaluate(press("btn-copy-link"));
  await until('location.hash.startsWith("#colony=")');
  const link = await evaluate("location.href");

  // Opened again: no notice while the replay runs, the notice when it is over, and the address keeps the link
  const openLink = async () => {
    await open(link);
    await until(replaying);
    assert.equal(await evaluate(said), "", "no notice during the replay");
    await until(`${said}.startsWith("The colony has died out.")`);
    assert.ok((await evaluate("location.href")) === link, "the link is still in the address");
  };

  for (const button of ["btn-colony-end", "btn-restart", "btn-random-seed"]) {
    await openLink();
    await evaluate(press(button));
    assert.equal(await evaluate("location.hash"), "", `${button} takes the link out of the address`);
  }
  // Stop and Close hand the keyboard on: a link altered to run for an hour is still being checked when Stop is pressed
  const focused = "document.activeElement.id";
  const [address, packed] = link.split("#colony=");
  const read = JSON.parse(Buffer.from(packed, "base64url"));
  const long = JSON.stringify({ ...read, commands: [], endTick: 108000 });
  await open(`${address}#colony=${Buffer.from(long).toString("base64url")}`);
  await until('document.getElementById("btn-link-stop").getClientRects().length > 0');
  await evaluate('document.getElementById("btn-link-stop").focus()');
  await evaluate(press("btn-link-stop"));
  assert.match(await evaluate('document.getElementById("link-status").textContent'), /^Stopped\. The shared colony was not opened/);
  assert.equal(await evaluate(focused), "btn-link-close");
  await evaluate(press("btn-link-close"));
  assert.ok(["btn-copy-link", "colony-canvas"].includes(await evaluate(focused)), "Close leaves focus on a control that is shown");
  await evaluate(press("btn-restart"));
  // A reload of that address is a new colony, not the old link
  await open(await evaluate("location.href"));
  await wait(1000);
  assert.equal(await evaluate(replaying), false);
  assert.equal(await evaluate(said), "");
  assert.deepEqual(errors, []);
});
