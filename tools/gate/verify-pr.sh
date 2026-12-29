#!/usr/bin/env bash
# The merge gate. Run it from a clean checkout of main: tools/gate/verify-pr.sh --help
exec node "$(dirname "${BASH_SOURCE[0]}")/verify-pr.mjs" "$@"
