// Version rules on top of the preset's own. When a commit matches several, the highest wins.
// While the version is 0.x a breaking change bumps the minor number, so it cannot reach 1.0.0 by itself.
module.exports = (latestTag) => [
  { breaking: true, release: latestTag.startsWith("v0.") ? "minor" : "major" },
  { type: "revert", release: "patch" },
];
