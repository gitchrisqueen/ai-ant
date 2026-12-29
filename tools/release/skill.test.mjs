// The release skill is followed by hand, so its commands are checked and its run block is executed.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const skill = readFileSync(new URL("../../.claude/skills/release/SKILL.md", import.meta.url), "utf8");
const blocks = [...skill.matchAll(/^( *)```bash\n([\s\S]*?)^\1```$/gm)].map((m) => m[2].replace(new RegExp(`^${m[1]}`, "gm"), ""));
// zsh is checked too where it is installed.
const shells = ["bash", "zsh"].filter((shell) => spawnSync(shell, ["-c", "true"]).status === 0);

test("every command block parses, without the trailing comments an interactive zsh would pass on", () => {
  assert.ok(blocks.length > 5);
  for (const block of blocks) {
    for (const shell of shells) assert.equal(spawnSync(shell, ["-n", "-c", block]).status, 0, `${shell}: ${block}`);
    assert.doesNotMatch(block.replace(/'[^']*'|"[^"]*"/g, ""), /(^|\s)#/, block);
  }
});

const section = skill.slice(skill.indexOf("## Start a release run and watch it"), skill.indexOf("## Release by hand"));
const runBlock = section.match(/```bash\n(title=[\s\S]*?)```/)[1].replace("sleep 10", "true");

// Old gh prints no address. The list then holds an older run and the new one.
const fakeGh = (printsAddress, listed) => `#!/bin/sh
case "$1 $2" in
  "workflow run") ${printsAddress ? "echo https://github.com/o/r/actions/runs/777" : "echo started"} ;;
  "run watch") echo "watched $3" ;;
  "run list") case "$*" in *"--limit 1 "*) echo 5 ;; *) echo "${listed}" ;; esac ;;
esac
`;

function follow(shell, gh) {
  const dir = mkdtempSync(join(tmpdir(), "skill-"));
  writeFileSync(join(dir, "gh"), gh);
  chmodSync(join(dir, "gh"), 0o755);
  return spawnSync(shell, ["-c", `tag=v0.1.0\n${runBlock}`], { encoding: "utf8", env: { PATH: `${dir}:${process.env.PATH}`, HOME: dir } });
}

test("the run block watches the run it started, with and without an address from gh", () => {
  for (const shell of shells) {
    assert.match(follow(shell, fakeGh(true, "")).stdout, /watched 777/, shell);
    assert.match(follow(shell, fakeGh(false, "888")).stdout, /watched 888/, shell);
    const none = follow(shell, fakeGh(false, ""));
    assert.doesNotMatch(none.stdout, /watched/, shell);
    assert.notEqual(none.status, 0, shell);
  }
});
