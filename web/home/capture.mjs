#!/usr/bin/env node
// Makes every picture and recording on the home page from a built simulation page.
// Run it again on a machine with a graphics card to replace the software-drawn captures.
//
//   ./dev site && nice -n 15 node web/home/capture.mjs
//   node web/home/capture.mjs --page path/to/ai-ant.html --only stills,arena,nest,trouble,video,social
//
// Needs Playwright with Chrome or Chromium, and ffmpeg for the recording. Neither is needed to build
// the site: the results are committed in web/home/media/, and the README's in docs/images/.
// --out DIR writes everything to DIR instead, to try the script without replacing the committed files.
// --seconds N sets the length of the recording (6).
// PLAYWRIGHT names the Playwright package if Node cannot find it. CHROME_CHANNEL="" uses its Chromium.
// HEADED=1 opens a visible window, if the first line of the report says it was drawn by SwiftShader.

import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..", "..");
const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const out = arg("out", "");
const MEDIA = out ? resolve(out) : join(HERE, "media");
const IMAGES = out ? MEDIA : join(ROOT, "docs", "images");
const PREVIEW = join(IMAGES, "social-preview.png");
const SECONDS = Number(arg("seconds", "6"));
const source = arg("page", join(ROOT, "build", "ai-ant.html"));
const only = arg("only", "stills,arena,nest,trouble,video,social").split(",");
// ?draw=webgl asks for the sprite renderer even where the graphics are drawn in software.
const url = `${/^https?:|^file:/.test(source) ? source : pathToFileURL(resolve(source)).href}?draw=webgl`;

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || "playwright");
const channel = process.env.CHROME_CHANNEL ?? "chrome";
const browser = await chromium.launch({
  ...(channel ? { channel } : {}),
  headless: !process.env.HEADED,
  // Use the graphics card where there is one; fall back to drawing in software where there is none.
  args: ["--enable-gpu", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
});
mkdirSync(MEDIA, { recursive: true });
const work = mkdtempSync(join(tmpdir(), "ai-ant-capture-"));
const report = [];

function save(name, bytes, folder = MEDIA) {
  writeFileSync(join(folder, name), bytes);
  report.push(`${name}  ${bytes.length} bytes`);
}

// Chrome re-encodes its own screenshot, so no image library is needed. With `shape` (width over
// height) the picture is centred on a background of its own corner colour, never cropped.
const encoder = await browser.newPage();
async function encode(png, { width, shape, type = "image/webp", quality = 0.8 } = {}) {
  const data = await encoder.evaluate(
    async ([src, w, s, t, q]) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const canvas = document.createElement("canvas");
      const scale = w ? w / img.naturalWidth : 1;
      const [iw, ih] = [Math.round(img.naturalWidth * scale), Math.round(img.naturalHeight * scale)];
      canvas.width = s ? Math.max(iw, Math.round(ih * s)) : iw;
      canvas.height = s ? Math.max(ih, Math.round(iw / s)) : ih;
      const ctx = canvas.getContext("2d");
      ctx.imageSmoothingQuality = "high";
      if (s) {
        ctx.drawImage(img, 0, 0, 1, 1, 0, 0, canvas.width, canvas.height);
      }
      ctx.drawImage(img, (canvas.width - iw) / 2, (canvas.height - ih) / 2, iw, ih);
      return canvas.toDataURL(t, q);
    },
    [`data:image/png;base64,${png.toString("base64")}`, width, shape, type, quality],
  );
  return Buffer.from(data.split(",")[1], "base64");
}

// Two pictures of one height side by side, with a clear gap of `gap` pixels.
async function beside(pngs, { width, gap = 20, quality = 0.8 }) {
  const data = await encoder.evaluate(
    async ([sources, w, space, q]) => {
      const pictures = await Promise.all(sources.map(async (src) => {
        const img = new Image();
        img.src = src;
        await img.decode();
        return img;
      }));
      const scale = (w - space * (pictures.length - 1)) / pictures.reduce((n, img) => n + img.naturalWidth, 0);
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = Math.round(Math.min(...pictures.map((img) => img.naturalHeight)) * scale);
      const ctx = canvas.getContext("2d");
      ctx.imageSmoothingQuality = "high";
      let x = 0;
      for (const img of pictures) {
        const [w, h] = [img.naturalWidth * scale, img.naturalHeight * scale].map(Math.round);
        ctx.drawImage(img, Math.round(x), 0, w, h);
        x += img.naturalWidth * scale + space;
      }
      return canvas.toDataURL("image/webp", q);
    },
    [pngs.map((png) => `data:image/png;base64,${png.toString("base64")}`), width, gap, quality],
  );
  return Buffer.from(data.split(",")[1], "base64");
}

const info = (page) => page.evaluate(() => window.__AI_ANT__.getInfo());
// The page's clock is stepped by hand, so the light and the dark pictures show nearly the same
// moment of one run.
async function untilTick(page, tick) {
  while ((await info(page)).tick < tick) await page.clock.runFor(20);
}

async function open(theme, density = 1.25) {
  const context = await browser.newContext({
    viewport: { width: 1640, height: 1000 },
    deviceScaleFactor: density,
    colorScheme: theme,
  });
  const page = await context.newPage();
  await page.clock.install();
  await page.goto(url);
  await page.waitForFunction(() => window.__AI_ANT__, null, { timeout: 120_000 });
  const { backend, isStandin, rendererInfo } = await info(page);
  if (theme === "light") report.push(`drawn by: ${rendererInfo}`);
  if (isStandin) throw new Error("This page runs the stand-in, not the engine. Build it with ./dev site.");
  if (backend !== "webgl2") throw new Error(`Expected the WebGL2 renderer, got ${backend}.`);
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);
  await page.click("#btn-restart");
  return { context, page };
}

// A point of the field, as fractions of its width and height.
async function at(page, fx, fy) {
  const box = await page.locator("#colony-canvas").boundingBox();
  return [box.x + fx * box.width, box.y + fy * box.height];
}

// The run every still comes from: seed 1155, two colonies, a wall and some food added by hand.
async function stage(page) {
  await page.click('[data-speed="16"]');
  await untilTick(page, 900);
  // The side panel's buttons: the phone's quick bar has the same tools, hidden at this size.
  await page.click('.tool-btn[data-tool="food"]');
  await page.mouse.click(...(await at(page, 0.6, 0.2)));
  await page.click('.tool-btn[data-tool="wall"]');
  await page.mouse.move(...(await at(page, 0.43, 0.74)));
  await page.mouse.down();
  await page.mouse.move(...(await at(page, 0.5, 0.56)), { steps: 12 });
  await page.mouse.up();
  await page.click('.tool-btn[data-tool="inspect"]');
  await untilTick(page, 2400);
  await page.click("#btn-pause");
  await page.mouse.move(2, 2);
  await page.clock.runFor(500);
}

// Zooms the page's own camera so that (px, py), fractions of the whole field, lands in the middle.
// The visitor gets the same camera with the wheel or a pinch.
async function zoom(page, px, py, factor) {
  const fixed = (p) => (p - 0.5 / factor) / (1 - 1 / factor);
  await page.mouse.move(...(await at(page, fixed(px), fixed(py))));
  await page.keyboard.down("Control");
  // The page takes at most 120 pixels from one turn of the wheel, and Chrome adds up the turns of one
  // frame. So each turn waits until the page shows the zoom of the one before. Chrome also divides a turn
  // by the density of the screen.
  const density = await page.evaluate(() => devicePixelRatio);
  const turns = Math.ceil(Math.log(factor));
  const shown = () => page.locator("#zoom-level").textContent();
  for (let i = 0; i < turns; i++) {
    const before = await shown();
    await page.mouse.wheel(0, (-100 * density * Math.log(factor)) / turns);
    for (let tries = 0; (await shown()) === before; tries++) {
      if (tries > 50) throw new Error("The wheel did not zoom.");
      await page.clock.runFor(20);
    }
  }
  await page.keyboard.up("Control");
  if (Math.abs(parseFloat(await shown()) - factor) > 0.1) throw new Error(`Zoom is ${await shown()}, not ${factor}.`);
  await page.mouse.move(2, 2);
  await page.addStyleTag({ content: "#overview, #field-cursor { display: none !important; }" });
  await page.clock.runFor(500);
}

// Where the closest picture looks: ants with seeds beside colony A's nest.
const CLOSE = [0.262, 0.508];

// Where the first picture and the recording look: colony B's nest and its trails.
const heroView = (page) => zoom(page, 0.76, 0.5, 2.1);

// A box with a little of the page round it. The page shows its three small pictures in a 6:5 box, and encode()
// fills what is missing with the colour of the corner.
const around = ({ x, y, width, height }) => ({ x: x - 4, y: y - 4, width: width + 8, height: height + 8 });

const shot = (page, selector) => page.locator(selector).screenshot({ animations: "disabled" });

async function stills(theme) {
  // Twice the pixels, so the pictures are sharp on a screen that shows two for one.
  const { context, page } = await open(theme, 2);
  await stage(page);
  report.push(`${theme} stills at tick ${(await info(page)).tick}`);

  const field = await shot(page, "#colony-canvas");
  save(`field-${theme}-2080.webp`, await encode(field, { width: 2080, quality: 0.6 }));
  save(`field-${theme}.webp`, await encode(field, { width: 1280, quality: 0.72 }));
  save(`field-${theme}-640.webp`, await encode(field, { width: 640, quality: 0.72 }));
  save(`colony-${theme}.webp`, await encode(field, { width: 1600, quality: 0.72 }), IMAGES);

  await heroView(page);
  const hero = await shot(page, "#colony-canvas");
  // The first picture stays under 60 kB: less quality, never fewer pixels.
  let large;
  for (const quality of [0.72, 0.64, 0.56, 0.48]) {
    large = await encode(hero, { width: 1480, quality });
    if (large.length < 60_000) break;
  }
  save(`hero-${theme}.webp`, large);
  save(`hero-${theme}-860.webp`, await encode(hero, { width: 860, quality: 0.72 }));

  // As close as the page goes, at colony A's nest: single ants, where the first picture shows colony B's trails.
  await page.click("#btn-zoom-reset");
  await zoom(page, ...CLOSE, 8);
  const close = await shot(page, "#colony-canvas");
  save(`close-${theme}.webp`, await encode(close, { width: 800, quality: 0.72 }));
  save(`colony-close-${theme}.webp`, await encode(close, { width: 1600, quality: 0.72 }), IMAGES);

  // Both colonies' cards, whole, in a window narrow enough for the text to stay readable on a phone.
  await page.click("#btn-settings");
  await page.setViewportSize({ width: 372, height: 1000 });
  await page.clock.runFor(500);
  const cards = page.locator(".colony-block");
  await cards.first().scrollIntoViewIfNeeded();
  const [a, b] = [await cards.nth(0).boundingBox(), await cards.nth(1).boundingBox()];
  const clip = around({ x: a.x, y: a.y, width: a.width, height: b.y + b.height - a.y });
  report.push(`compare: both cards with their edge ${clip.width}x${clip.height}`);
  const both = await page.screenshot({ clip, animations: "disabled" });
  save(`compare-${theme}.webp`, await encode(both, { shape: 6 / 5, quality: 0.86 }));
  await context.close();
}

// A match of the Arena's two example setups, one minute and twenty seconds in: the scores and the field.
async function arena(theme) {
  const { context, page } = await open(theme, 2);
  await page.click('[data-mode="arena"]');
  await page.locator("#arena-controls").waitFor({ state: "visible" });
  await page.click("#btn-arena-watch");
  await page.waitForFunction(() => document.body.classList.contains("is-watching"), null, { polling: 100 });
  await page.click('[data-speed="16"]');
  await untilTick(page, 2400);
  await page.click("#btn-pause");
  // A narrow window: on the page this picture is about 330 pixels wide
  await page.setViewportSize({ width: 440, height: 1000 });
  await page.clock.runFor(500);
  await page.locator("#watch-bar").scrollIntoViewIfNeeded();
  const bar = await page.locator("#watch-bar").boundingBox();
  const field = await page.locator("#colony-canvas").boundingBox();
  const clip = around({ x: bar.x, y: bar.y, width: bar.width, height: field.y + field.height - bar.y });
  report.push(`${theme} arena at tick ${(await info(page)).tick}: ${clip.width}x${clip.height}`);
  const match = await page.screenshot({ clip, animations: "disabled" });
  save(`arena-${theme}.webp`, await encode(match, { shape: 6 / 5, quality: 0.8 }));
  await context.close();
}

// One nest after NEST_TICKS, flat and in 3D: what colony A's ants have dug by then.
const NEST_TICKS = 16_200; // 9 simulated minutes
async function nest(theme) {
  const { context, page } = await open(theme, 2);
  // No spider in this run: the picture is about the digging
  await page.evaluate(() => {
    const box = document.getElementById("check-visits");
    box.checked = false;
    box.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await page.evaluate((ticks) => window.__AI_ANT__.freezeAt(1155, ticks), NEST_TICKS);
  // The nest view alone, large, without its zoom buttons
  const size = { width: 1000, height: 640 };
  await page.addStyleTag({ content: `#nest-panel .nest-zoom { display: none !important; }
    #nest-panel .nest-frame { position: fixed; inset: 0 auto auto 0; z-index: 9999; border: 0;
      width: ${size.width}px; height: ${size.height}px; }` });
  const views = [];
  for (const mode of ["Flat", "3D"]) {
    await page.locator("#nest-panel .nest-mode-btn", { hasText: mode }).click();
    await page.clock.runFor(4000);
    // Without the strip on the right, 190 pixels wide, which shows the rooms that are drawn from counts
    const clip = { x: 0, y: 0, width: size.width - 190, height: size.height };
    views.push(await page.screenshot({ clip, animations: "disabled" }));
  }
  report.push(`${theme} nest at tick ${(await info(page)).tick}`);
  save(`nest-flat-${theme}.webp`, await encode(views[0], { width: 1040, quality: 0.66 }));
  save(`nest-3d-${theme}.webp`, await encode(views[1], { width: 1040, quality: 0.66 }));
  save(`nest-${theme}.webp`, await beside(views, { width: 1600, gap: 16, quality: 0.74 }), IMAGES);
  await context.close();
}

// A spider on a trail of colony A, seen close.
async function trouble(theme) {
  const { context, page } = await open(theme, 2);
  await page.click('[data-speed="16"]');
  await untilTick(page, 2400);
  await page.click('.tool-btn[data-tool="spider"]');
  await page.mouse.click(...(await at(page, TROUBLE[0], TROUBLE[1])));
  await page.click('.tool-btn[data-tool="inspect"]');
  await page.click('[data-speed="1"]');
  await untilTick(page, (await info(page)).tick + 80);
  await page.click("#btn-pause");
  await zoom(page, TROUBLE[0], TROUBLE[1], 3.5);
  report.push(`${theme} spider at tick ${(await info(page)).tick}`);
  save(`trouble-${theme}.webp`, await encode(await shot(page, "#colony-canvas"), { width: 1480, quality: 0.6 }));
  await context.close();
}
const TROUBLE = [0.27, 0.35];

// A recording of the page at 1×. The page's clock is stepped by hand, so every frame is the real
// drawing at the right moment however slow this machine draws it.
async function video(theme) {
  const fps = 20;
  const { context, page } = await open(theme);
  await stage(page);
  await heroView(page);
  await page.click('[data-speed="1"]');
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);
  await page.click("#btn-pause");
  await page.mouse.move(2, 2);
  const frames = join(work, theme);
  mkdirSync(frames, { recursive: true });
  for (let i = 0; i < fps * SECONDS; i++) {
    await page.clock.runFor(1000 / fps);
    await page.locator("#colony-canvas").screenshot({ path: join(frames, `${String(i).padStart(4, "0")}.png`) });
  }
  await context.close();

  const quiet = ["-hide_banner", "-loglevel", "error", "-y"];
  const input = [...quiet, "-framerate", String(fps), "-i", join(frames, "%04d.png"), "-an"];
  const scale = ["-vf", "scale=960:600:flags=lanczos,format=yuv420p", "-threads", "2"];
  const codecs = {
    webm: ["-c:v", "libvpx-vp9", "-b:v", "0", "-crf", "42", "-row-mt", "1"],
    mp4: ["-c:v", "libx264", "-preset", "slow", "-crf", "31", "-movflags", "+faststart"],
  };
  for (const [ext, codec] of Object.entries(codecs)) {
    const file = join(MEDIA, `demo-${theme}.${ext}`);
    execFileSync("ffmpeg", [...input, ...scale, ...codec, file], { stdio: "inherit" });
    const bytes = statSync(file).size;
    report.push(`demo-${theme}.${ext}  ${bytes} bytes`);
    if (bytes >= 1_000_000) throw new Error(`${file} is ${bytes} bytes, over 1 MB`);
  }
}

// The pictures shared links show: a real capture with a short title on it.
async function social() {
  const field = readFileSync(join(MEDIA, "field-dark.webp")).toString("base64");
  const html = (w, h) => `<!doctype html><meta charset="utf-8"><style>
    body{margin:0;width:${w}px;height:${h}px;overflow:hidden;background:#151815;color:#e8e4d8;
      font-family:system-ui,sans-serif;position:relative}
    img{position:absolute;right:0;top:0;width:${w}px;height:${h}px;object-fit:cover;object-position:50% 50%}
    div{position:absolute;left:0;right:0;bottom:0;padding:26px 48px 30px;background:rgba(18,21,18,.93);
      border-top:1px solid #404a40;display:flex;align-items:baseline;gap:30px}
    h1{margin:0;font:600 60px Georgia,serif;letter-spacing:.04em}
    p{margin:0;font-size:33px}
  </style><img src="data:image/webp;base64,${field}" alt="">
  <div><h1>AI_ANT</h1><p>Watch ant colonies live in your browser</p></div>`;
  for (const [w, h, file, type, quality] of [
    [1200, 630, join(MEDIA, "share.jpg"), "image/jpeg", 0.84],
    [1280, 640, PREVIEW, "image/png", 1],
  ]) {
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    await page.setContent(html(w, h));
    await page.locator("img").evaluate((img) => img.decode());
    const png = await page.screenshot();
    await page.close();
    const bytes = type === "image/png" ? png : await encode(png, { type, quality });
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, bytes);
    report.push(`${file}  ${bytes.length} bytes`);
  }
}

try {
  for (const theme of ["light", "dark"]) {
    if (only.includes("stills")) await stills(theme);
    if (only.includes("arena")) await arena(theme);
    if (only.includes("nest")) await nest(theme);
    if (only.includes("trouble")) await trouble(theme);
    if (only.includes("video")) await video(theme);
  }
  if (only.includes("social")) await social();
} finally {
  await browser.close();
  console.log(report.join("\n"));
  console.log(`frames are in ${work}`);
}
