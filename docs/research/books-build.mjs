#!/usr/bin/env node
// Builds build/books.wasm: the engine in core/ with the extra reads of books.blood, for measurements only.
//   node docs/research/books-build.mjs
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const copy = `${root}build/books-core`;
rmSync(copy, { recursive: true, force: true });
mkdirSync(copy, { recursive: true });
cpSync(`${root}core`, copy, { recursive: true, filter: (path) => !path.endsWith("_tests.blood") });
cpSync(`${root}docs/research/books.blood`, `${copy}/books.blood`);
const user = `${process.getuid()}:${process.getgid()}`;
execFileSync("docker", ["run", "--rm", "--platform", "linux/amd64", "--cpus", process.env.AI_ANT_CPUS || "2",
  "--memory", "4g", "--user", user, "-v", `${root}:/work`, "-w", "/work/build/books-core",
  process.env.AI_ANT_IMAGE || "ai-ant-blood:0.0.25", "blood", "build", "antcore.main", "--emit", "cdylib",
  "--target", "wasm32-unknown-unknown", "-o", "/work/build/books.wasm"], { stdio: "inherit" });
