// Tests the manual Drawing: Full / Light setting (storage, UI, renderer, context restore, and identical state hash).
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { DRAWING_QUALITY, DRAWING_STORAGE_KEY, readDrawingQuality, writeDrawingQuality } from "./renderer.js";
import { parseCliArgs } from "../tools/draw-bench.mjs";
import { serve } from "../tools/gate/browser-check.mjs";
import { launch } from "../bench/capture.mjs";

const SITE = fileURLToPath(new URL("../build/site", import.meta.url));
const CHROME = process.env.CHROME || "google-chrome";
const skip = !existsSync(join(SITE, "simulation", "index.html"))
  ? "no built site: run ./dev site"
  : spawnSync(CHROME, ["--version"]).status !== 0 && "no Chrome";
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

test("DRAWING_QUALITY presets and storage helpers handle defaults, persistence and throwing storage", () => {
  assert.equal(DRAWING_QUALITY.full.maxDpr, 2);
  assert.equal(DRAWING_QUALITY.full.shadows, true);
  assert.equal(DRAWING_QUALITY.full.shine, true);
  assert.equal(DRAWING_QUALITY.full.closeSheet, true);
  assert.equal(DRAWING_QUALITY.full.halfScent, false);

  assert.equal(DRAWING_QUALITY.light.maxDpr, 1);
  assert.equal(DRAWING_QUALITY.light.shadows, false);
  assert.equal(DRAWING_QUALITY.light.shine, false);
  assert.equal(DRAWING_QUALITY.light.closeSheet, false);
  assert.equal(DRAWING_QUALITY.light.halfScent, true);

  const mem = new Map();
  const store = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  assert.equal(readDrawingQuality(store), "full");
  writeDrawingQuality(store, "light");
  assert.equal(mem.get(DRAWING_STORAGE_KEY), "light");
  assert.equal(readDrawingQuality(store), "light");
  mem.set(DRAWING_STORAGE_KEY, "nonsense");
  assert.equal(readDrawingQuality(store), "full");

  const broken = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } };
  assert.equal(readDrawingQuality(broken), "full");
  assert.doesNotThrow(() => writeDrawingQuality(broken, "light"));

  assert.equal(parseCliArgs(["--quality", "light"], {}, "linux").quality, "light");
  assert.throws(() => parseCliArgs(["--quality", "medium"], {}, "linux"), /Invalid --quality/);
});

test("real page: Drawing Full/Light persists, changes canvas DPR, survives context loss, and gives the same state hash", { skip, timeout: 90000 }, async () => {
  const site = await serve(SITE);
  const browser = await launch({ headless: true, allowSoftware: true });
  try {
    const { send, evaluate, errors } = browser;
    await send("Runtime.enable");
    await send("Page.enable");
    await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 2, mobile: false });

    const openPage = async (url) => {
      await send("Page.navigate", { url });
      for (let i = 0; !(await evaluate("!!window.__AI_ANT__?.hashAt && window.__AI_ANT__.getInfo().antCount > 0")); i++) {
        if (i > 200) throw new Error(`page did not start: ${errors.join(" | ")}`);
        await wait(150);
      }
      await evaluate("window.__AI_ANT__.ready().then(() => true)");
      await evaluate("new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())))");
    };

    const pageUrl = `${site.url}simulation/?draw=webgl`;
    await openPage(pageUrl);

    // 1. Check default Full, help line, aria-describedby, and dpr 2
    const init = await evaluate(`(() => {
      const sel = document.getElementById("select-drawing");
      const help = document.getElementById(sel.getAttribute("aria-describedby"));
      const c = document.getElementById("colony-canvas");
      return {
        value: sel.value,
        options: [...sel.options].map((o) => o.value),
        helpText: help?.textContent.trim(),
        w: c.width,
        cssW: c.getBoundingClientRect().width,
        info: window.__AI_ANT__.getInfo(),
      };
    })()`);
    assert.equal(init.value, "full");
    assert.deepEqual(init.options, ["full", "light"]);
    assert.equal(init.helpText, "Light draws less detail. Try it if the page feels slow. The ants behave the same.");
    assert.equal(init.info.drawingQuality, "full");
    assert.ok(Math.abs(init.w - Math.round(init.cssW * 2)) <= 2);

    // 2. Same seed + same visitor input (add food on canvas) -> state hash at tick 300 under Full
    const runWithInputs = async () => evaluate(`(() => {
      document.getElementById("btn-pause").click(); // pause before inputs so timing is exact
      document.getElementById("input-seed").value = "1155";
      document.getElementById("btn-restart").click();
      document.querySelector('[data-tool="food"]').click();
      const c = document.getElementById("colony-canvas");
      const r = c.getBoundingClientRect();
      const ev = { bubbles: true, clientX: r.left + r.width * 0.4, clientY: r.top + r.height * 0.5, button: 0, pointerId: 1 };
      c.dispatchEvent(new PointerEvent("pointerdown", ev));
      c.dispatchEvent(new PointerEvent("pointerup", ev));
      return window.__AI_ANT__.hashAt(300);
    })()`);
    const fullHash = await runWithInputs();
    assert.equal(fullHash.tick, 300);

    // 3. Switch to Light, check DPR 1 and persistence across reload
    await evaluate(`(() => {
      const sel = document.getElementById("select-drawing");
      sel.value = "light";
      sel.dispatchEvent(new Event("change", { bubbles: true }));
    })()`);
    await evaluate("new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())))");
    const light = await evaluate(`(() => {
      const c = document.getElementById("colony-canvas");
      return { w: c.width, cssW: c.getBoundingClientRect().width, info: window.__AI_ANT__.getInfo(), label: document.getElementById("metric-renderer").textContent };
    })()`);
    assert.equal(light.info.drawingQuality, "light");
    assert.match(light.label, /Light/);
    assert.ok(Math.abs(light.w - Math.round(light.cssW)) <= 2);

    // Reload: Light is remembered from localStorage
    await openPage(pageUrl);
    const reloaded = await evaluate(`(() => {
      const c = document.getElementById("colony-canvas");
      return { value: document.getElementById("select-drawing").value, w: c.width, cssW: c.getBoundingClientRect().width, info: window.__AI_ANT__.getInfo() };
    })()`);
    assert.equal(reloaded.value, "light");
    assert.equal(reloaded.info.drawingQuality, "light");
    assert.ok(Math.abs(reloaded.w - Math.round(reloaded.cssW)) <= 2);

    // 4. Context loss and restore while Light is chosen keeps choice, menu and drawing in agreement
    await evaluate(`(() => {
      const gl = document.getElementById("colony-canvas").getContext("webgl2");
      window.__LOSE__ = gl.getExtension("WEBGL_lose_context");
      window.__LOSE__.loseContext();
    })()`);
    await wait(150);
    await evaluate("window.__LOSE__.restoreContext()");
    await wait(250);
    await evaluate("new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())))");
    const restored = await evaluate(`(() => {
      const c = document.getElementById("colony-canvas");
      return { value: document.getElementById("select-drawing").value, w: c.width, cssW: c.getBoundingClientRect().width, label: document.getElementById("metric-renderer").textContent };
    })()`);
    assert.equal(restored.value, "light");
    assert.match(restored.label, /WebGL2.*Light/);
    assert.ok(Math.abs(restored.w - Math.round(restored.cssW)) <= 2);

    // 5. Same seed + same visitor input under Light -> exact same hash at tick 300
    const lightHash = await runWithInputs();
    assert.deepEqual(lightHash, fullHash);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await site.close();
  }
});
