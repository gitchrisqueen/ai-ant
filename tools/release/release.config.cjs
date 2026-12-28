// Tag and GitHub Release only: no commit, no release pull request, no push to main.
const { execFileSync } = require("node:child_process");

const latest = execFileSync("git", ["tag", "--list", "v*", "--merged", "HEAD", "--sort=-v:refname"], {
  encoding: "utf8",
}).split("\n")[0];

// While the version is 0.x a breaking change bumps the minor number, so it cannot reach 1.0.0 by itself.
const releaseRules = latest.startsWith("v0.") ? [{ breaking: true, release: "minor" }] : [];
const preset = "conventionalcommits";

const plugins = [
  ["@semantic-release/commit-analyzer", { preset, releaseRules }],
  ["@semantic-release/release-notes-generator", { preset }],
];

// dry-run.sh has no GitHub to talk to.
if (!process.env.RELEASE_LOCAL) {
  plugins.push([
    "@semantic-release/github",
    // No comments or labels on issues and pull requests: the job has no permission for them.
    { successCommentCondition: false, failCommentCondition: false, releasedLabels: false },
  ]);
}

module.exports = { branches: ["main"], tagFormat: "v${version}", plugins };
