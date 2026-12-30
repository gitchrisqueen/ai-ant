// ./play must answer the same way whether Node or Python 3 serves it.
import test from "node:test";
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, mkdirSync, writeFileSync, copyFileSync, symlinkSync, chmodSync, rmSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const which = (name) => execFileSync("sh", ["-c", `command -v ${name}`], { encoding: "utf8" }).trim();
// pyenv and the like put a shell wrapper on PATH, which cannot start on the short PATH below.
const realProgram = (name) =>
  name === "python3"
    ? execFileSync(name, ["-c", "import sys; print(sys.executable)"], { encoding: "utf8" }).trim()
    : which(name);

function site() {
  const dir = mkdtempSync(join(tmpdir(), "ai-ant-play-"));
  copyFileSync(join(ROOT, "play"), join(dir, "play"));
  chmodSync(join(dir, "play"), 0o755);
  mkdirSync(join(dir, "build/site/sub"), { recursive: true });
  writeFileSync(join(dir, "build/site/index.html"), "home");
  writeFileSync(join(dir, "build/site/sub/a.js"), "a");
  mkdirSync(join(dir, "build/site/simulation"));
  writeFileSync(join(dir, "build/site/simulation/index.html"), "sim");
  writeFileSync(join(dir, "secret.txt"), "secret");
  symlinkSync(join(dir, "secret.txt"), join(dir, "build/site/leak.txt"));
  symlinkSync(dir, join(dir, "build/site/out"));
  symlinkSync("sub/a.js", join(dir, "build/site/inside.js"));
  return dir;
}

function ask(port, path, method = "GET", headers = {}) {
  return new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port, path, method, headers }, (res) => {
      let body = "";
      res.on("data", (chunk) => (body += chunk));
      res.on("end", () => {
        const where = res.headers.location ?? res.headers["content-range"] ?? "";
        resolve(`${res.statusCode} ${res.headers["content-type"]} ${where} ${body.trim()}`);
      });
    });
    req.on("error", reject);
    req.end();
  });
}

const CASES = [
  ["/", 200], ["/sub/a.js?v=1", 200], ["/inside.js", 200], ["/sub", 404], ["/sub/", 404], ["/nope", 404],
  ["/leak.txt", 403], ["/out/secret.txt", 403], ["/..%2f..%2fsecret.txt", 403], ["/%2e%2e/%2e%2e/secret.txt", 403],
  ["/%00", 400], ["/%zz", 400], ["/%zz%ff", 400], ["/", 405, "POST"], ["/", 200, "HEAD"],
  ["/simulation", 301], ["/simulation/", 200], ["/simulation/?draw=webgl", 200], ["/sub/a.js", 206, "GET", { Range: "bytes=0-0" }],
];

// Ctrl+C must end ./play. One that does not is killed, so that the test ends too.
async function stop(child) {
  if (child.exitCode !== null) return;
  const left = once(child, "exit");
  const late = setTimeout(() => child.kill("SIGKILL"), 5000);
  child.kill("SIGINT");
  const [, signal] = await left;
  clearTimeout(late);
  assert.notEqual(signal, "SIGKILL", "./play still ran 5 s after Ctrl+C");
}

async function answers(tools) {
  const dir = site();
  const bin = join(dir, "bin");
  mkdirSync(bin);
  for (const tool of ["bash", "uname", "dirname", ...tools]) symlinkSync(realProgram(tool), join(bin, tool));
  const child = spawn(join(dir, "play"), { env: { PATH: bin, AI_ANT_NO_OPEN: "1" } });
  try {
    let printed = "";
    const port = await new Promise((resolve, reject) => {
      child.stdout.on("data", (d) => {
        printed += d;
        // "./play" opens the simulation and also says where the home page is.
        const m = printed.match(/http:\/\/127\.0\.0\.1:(\d+)\/simulation\/[\s\S]*home page is at/);
        if (m) resolve(Number(m[1]));
      });
      child.on("exit", (code) => reject(new Error(`play exited ${code}`)));
    });
    const out = [];
    for (const [path, , method, headers] of CASES) out.push(await ask(port, path, method, headers));
    return out;
  } finally {
    await stop(child);
    rmSync(dir, { recursive: true, force: true });
  }
}

test("Node and Python serve only the site, list no directory, agree, and stop on Ctrl+C", { timeout: 60000 }, async () => {
  const node = await answers(["node"]);
  const python = await answers(["python3"]);
  CASES.forEach(([path, status, method = "GET"], i) => {
    assert.equal(Number(node[i].slice(0, 3)), status, `node ${method} ${path}: ${node[i]}`);
    assert.equal(python[i], node[i], `python differs on ${method} ${path}`);
    assert.doesNotMatch(node[i], /secret$/);
  });
});
