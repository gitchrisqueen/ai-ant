#!/usr/bin/env node
// Makes every picture and recording on the home page from a built simulation page.
// Run it again on a machine with a graphics card to replace the software-drawn captures.
//
//   ./dev site && nice -n 15 node web/home/capture.mjs
//   node web/home/capture.mjs --page path/to/ai-ant.html --only stills,video,social
//
// Needs Playwright with Chrome or Chromium, and ffmpeg for the recording. Neither is needed to build
// the site: the results are committed in web/home/media/.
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
const PREVIEW = out ? join(MEDIA, "social-preview.png") : join(ROOT, "docs", "images", "social-preview.png");
const SECONDS = Number(arg("seconds", "6"));
const source = arg("page", join(ROOT, "build", "ai-ant.html"));
const only = arg("only", "stills,video,social").split(",");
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

function save(name, bytes) {
  writeFileSync(join(MEDIA, name), bytes);
  report.push(`${name}  ${bytes.length} bytes`);
}

// Puts screenshots of equal width one under the other.
async function stack(pngs) {
  const data = await encoder.evaluate(async (sources) => {
    const images = await Promise.all(
      sources.map(async (src) => {
        const img = new Image();
        img.src = src;
        await img.decode();
        return img;
      }),
    );
    const canvas = document.createElement("canvas");
    const edge = 20;
    canvas.width = Math.max(...images.map((i) => i.naturalWidth)) + 2 * edge;
    canvas.height = images.reduce((sum, i) => sum + i.naturalHeight + edge, edge);
    const ctx = canvas.getContext("2d");
    // The margin takes the colour of the first picture's corner, which is the panel behind the rows.
    ctx.drawImage(images[0], 0, 0, 1, 1, 0, 0, canvas.width, canvas.height);
    let y = edge;
    for (const img of images) {
      ctx.drawImage(img, edge, y);
      y += img.naturalHeight + edge;
    }
    return canvas.toDataURL("image/png");
  }, pngs.map((png) => `data:image/png;base64,${png.toString("base64")}`));
  return Buffer.from(data.split(",")[1], "base64");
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

const info = (page) => page.evaluate(() => window.__AI_ANT__.getInfo());
const untilTick = (page, tick) =>
  page.waitForFunction((n) => window.__AI_ANT__.getInfo().tick >= n, tick, { timeout: 600_000, polling: 250 });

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
  await page.mouse.wheel(0, -100 * Math.log(factor));
  await page.keyboard.up("Control");
  await page.mouse.move(2, 2);
  await page.addStyleTag({ content: "#overview, #field-cursor { display: none !important; }" });
  await page.clock.runFor(500);
}

// Where the first picture and the recording look: colony B's nest and its trails.
const heroView = (page) => zoom(page, 0.75, 0.56, 2.1);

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

  await heroView(page);
  const hero = await shot(page, "#colony-canvas");
  // The first picture stays under 60 kB: less quality, never fewer pixels.
  let large;
  for (const quality of [0.72, 0.64, 0.56, 0.48]) {
    large = await encode(hero, { width: 1280, quality });
    if (large.length < 60_000) break;
  }
  save(`hero-${theme}.webp`, large);
  save(`hero-${theme}-860.webp`, await encode(hero, { width: 860, quality: 0.72 }));

  // Closer still, for the zoom example.
  await page.click("#btn-zoom-reset");
  await zoom(page, 0.73, 0.66, 4.5);
  save(`close-${theme}.webp`, await encode(await shot(page, "#colony-canvas"), { width: 800, quality: 0.72 }));

  // Each colony's name and brain, in a window narrow enough for the text to stay readable on a phone.
  await page.setViewportSize({ width: 340, height: 1000 });
  await page.clock.runFor(500);
  const rows = [];
  for (const colony of ["#select-brain-0", "#select-brain-1"]) {
    rows.push(await page.locator(".colony-head", { has: page.locator(colony) }).screenshot());
  }
  save(`compare-${theme}.webp`, await encode(await stack(rows), { quality: 0.86 }));

  // The two entries and the button, without the JSON boxes between them.
  await page.click('[data-mode="arena"]');
  await page.locator("#arena-controls").waitFor({ state: "visible" });
  await page.setViewportSize({ width: 420, height: 1000 });
  await page.addStyleTag({ content: "#arena-controls textarea, #arena-controls .arena-grid p { display: none; }" });
  await page.clock.runFor(500);
  save(`arena-${theme}.webp`, await encode(await shot(page, "#arena-controls"), { shape: 4 / 3, quality: 0.82 }));
  await context.close();
}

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
    if (only.includes("video")) await video(theme);
  }
  if (only.includes("social")) await social();
} finally {
  await browser.close();
  console.log(report.join("\n"));
  console.log(`frames are in ${work}`);
}
