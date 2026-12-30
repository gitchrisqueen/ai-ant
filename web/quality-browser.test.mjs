// Verifies the Settings -> Graphics menu, real canvas DPR changes, and WebGL context loss/restore in Chrome.
// Needs the built site (./dev site) and Chrome; skipped without either.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { serve } from "../tools/gate/browser-check.mjs";
import { launch } from "../bench/capture.mjs";

const SITE = fileURLToPath(new URL("../build/site", import.meta.url));
const CHROME = process.env.CHROME || "google-chrome";
const skip = !existsSync(join(SITE, "simulation", "index.html"))
  ? "no built site: run ./dev site"
  : spawnSync(CHROME, ["--version"]).status !== 0 && "no Chrome";
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

test("menu changes the WebGL renderer and context loss/restore keeps choice, menu and drawing in agreement", { skip, timeout: 60000 }, async () => {
  const site = await serve(SITE);
  const browser = await launch({ headless: true, allowSoftware: true });
  try {
    const { send, evaluate, errors } = browser;
    await send("Runtime.enable");
    await send("Page.enable");
    await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 2, mobile: false });
    await send("Page.navigate", { url: `${site.url}simulation/?draw=webgl` });

    const started = "!!window.__AI_ANT__?.getInfo && window.__AI_ANT__.getInfo().antCount > 0";
    for (let i = 0; !(await evaluate(started)); i++) {
      if (i > 200) throw new Error(`page did not start: ${errors.join(" | ")}`);
      await wait(150);
    }
    await evaluate("window.__AI_ANT__.ready().then(() => true)");
    const settle = () => evaluate("new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())))");
    await settle();

    // Starts at Full (dpr 2) with WebGL2
    const init = await evaluate(`(() => {
      const c = document.getElementById("colony-canvas");
      return { info: window.__AI_ANT__.getInfo(), w: c.width, cssW: c.getBoundingClientRect().width, menu: document.getElementById("select-quality").value, label: document.getElementById("metric-renderer").textContent };
    })()`);
    assert.equal(init.info.backend, "webgl2");
    assert.equal(init.info.qualityMode, "auto");
    assert.equal(init.info.qualityLevel, "full");
    assert.equal(init.menu, "auto");
    assert.ok(Math.abs(init.w - Math.round(init.cssW * 2)) <= 2, `Full uses dpr 2: ${init.w} vs ${init.cssW * 2}`);

    // Menu -> Light halves backing canvas width (dpr <= 1) and updates renderer label
    await evaluate(`(() => {
      const sel = document.getElementById("select-quality");
      sel.value = "light";
      sel.dispatchEvent(new Event("change", { bubbles: true }));
    })()`);
    await settle();
    const light = await evaluate(`(() => {
      const c = document.getElementById("colony-canvas");
      return { info: window.__AI_ANT__.getInfo(), w: c.width, cssW: c.getBoundingClientRect().width, menu: document.getElementById("select-quality").value, label: document.getElementById("metric-renderer").textContent };
    })()`);
    assert.equal(light.info.qualityMode, "light");
    assert.equal(light.info.qualityLevel, "light");
    assert.equal(light.menu, "light");
    assert.match(light.label, /Light/);
    assert.ok(Math.abs(light.w - Math.round(light.cssW)) <= 2, `Light caps dpr at 1: ${light.w} vs ${light.cssW}`);

    // Lose and restore WebGL context while Light is chosen: choice, menu and drawing stay in agreement
    await evaluate(`(() => {
      const c = document.getElementById("colony-canvas");
      const gl = c.getContext("webgl2");
      window.__LOSE__ = gl.getExtension("WEBGL_lose_context");
      window.__LOSE__.loseContext();
    })()`);
    await wait(200);
    const duringLoss = await evaluate(`({
      menu: document.getElementById("select-quality").value,
      label: document.getElementById("metric-renderer").textContent,
      info: window.__AI_ANT__.getInfo(),
    })`);
    assert.equal(duringLoss.menu, "light");
    assert.equal(duringLoss.info.qualityMode, "light");
    assert.match(duringLoss.label, /lost/i);

    await evaluate("window.__LOSE__.restoreContext()");
    await wait(300);
    await settle();
    const restored = await evaluate(`(() => {
      const c = document.getElementById("colony-canvas");
      return { info: window.__AI_ANT__.getInfo(), w: c.width, cssW: c.getBoundingClientRect().width, menu: document.getElementById("select-quality").value, label: document.getElementById("metric-renderer").textContent };
    })()`);
    assert.equal(restored.menu, "light");
    assert.equal(restored.info.qualityMode, "light");
    assert.equal(restored.info.qualityLevel, "light");
    assert.match(restored.label, /WebGL2.*Light/);
    assert.ok(Math.abs(restored.w - Math.round(restored.cssW)) <= 2, `Restored Light keeps dpr 1: ${restored.w} vs ${restored.cssW}`);

    // Menu -> Full returns backing canvas to dpr 2
    await evaluate(`(() => {
      const sel = document.getElementById("select-quality");
      sel.value = "full";
      sel.dispatchEvent(new Event("change", { bubbles: true }));
    })()`);
    await settle();
    const backFull = await evaluate(`(() => {
      const c = document.getElementById("colony-canvas");
      return { info: window.__AI_ANT__.getInfo(), w: c.width, cssW: c.getBoundingClientRect().width, menu: document.getElementById("select-quality").value, label: document.getElementById("metric-renderer").textContent };
    })()`);
    assert.equal(backFull.info.qualityMode, "full");
    assert.equal(backFull.info.qualityLevel, "full");
    assert.match(backFull.label, /Full/);
    assert.ok(Math.abs(backFull.w - Math.round(backFull.cssW * 2)) <= 2, `Full restores dpr 2: ${backFull.w} vs ${backFull.cssW * 2}`);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await site.close();
  }
});
