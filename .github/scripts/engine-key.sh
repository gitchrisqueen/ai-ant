#!/usr/bin/env bash
# The cache key of build/ant.wasm for the checkout in folder $1: paths, modes and contents of every input of
# the build. The Markdown files in core/ are not one. ci.yml and measure.yml both ask here, so that a module
# main saved is found again.
# Exact key only. Needs RUNNER_OS and AI_ANT_IMAGE.
# An entry that GitHub dropped, for example after a quiet week, costs one build and nothing else.
set -euo pipefail
inputs=$(git -C "${1:-.}" ls-files -s -- core dev Dockerfile .github/actions/toolchain ':(exclude)core/*.md' | sha256sum | cut -d' ' -f1)
echo "engine-$RUNNER_OS-$AI_ANT_IMAGE-$inputs"
