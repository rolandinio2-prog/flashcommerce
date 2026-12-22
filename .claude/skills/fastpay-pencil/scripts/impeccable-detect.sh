#!/usr/bin/env sh
# Runs the Impeccable detector (style anti-patterns) on the UI files this branch changed.
# Use: sh .claude/skills/fastpay-pencil/scripts/impeccable-detect.sh [base]   (base defaults to origin/main)
# Exit 0: nothing found. Exit 2: findings (observations, not a rejection). Other: the detector did not run.
# No telemetry. The engine is downloaded once from the Impeccable GitHub release, checked against
# .claude/skills/impeccable/scripts/engine-checksums.txt and cached in ~/.impeccable (outside the repo).
set -u
base="${1:-origin/main}"
root=$(git rev-parse --show-toplevel) || exit 1
cd "$root" || exit 1
export IMPECCABLE_OFFLINE=1 IMPECCABLE_TELEMETRY=0 DO_NOT_TRACK=1

files=$( { git diff --name-only --diff-filter=d "$base"...HEAD; git diff --name-only --diff-filter=d; git ls-files --others --exclude-standard; } \
  | grep -E '^apps/(customer|driver)/.*\.(css|tsx|jsx|html)$' | sort -u)
if [ -z "$files" ]; then
  echo "impeccable-detect: no UI files changed against $base."
  exit 0
fi
IFS='
'
# shellcheck disable=SC2086 # one path per line
exec sh .claude/skills/impeccable/scripts/impeccable detect --json --no-config $files
